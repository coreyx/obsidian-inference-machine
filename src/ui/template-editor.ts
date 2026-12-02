import { Modal, Setting, type App } from 'obsidian';
import { DEFAULTS } from '../core/defaults';
import { collectTemplatePrompts } from '../core/inline';
import { subfolderSegments } from '../core/location';
import { resolveRunConfig, type RunConfig } from '../core/resolve';
import { PROPERTY_TYPES, type OutputLocation, type PropertyType, type TagFormat, type TaggingSettings, type Template } from '../core/schema';
import { parseTriggers } from '../core/triggers';
import { changedChoiceFields, forgetChoices } from '../core/ui-state';
import type { SettingsStore } from '../obsidian/settings-store';
import { addSubfolderField, SUBFOLDER_LABEL } from './subfolder-field';
import { FolderSuggest } from './suggesters';
import { createTemplateField, type TemplateFieldEditor, type TemplateFieldOptions } from './template-field';
import { TypeSuggest } from './type-suggest';

/** Booleans a template can set or inherit (design decision 3). */
type TriState = boolean | undefined;

/** Adds an Inherit / On / Off dropdown to a setting, naming the inherited value. */
function triState(setting: Setting, value: TriState, inherited: boolean, onChange: (value: TriState) => void): Setting {
	return setting.addDropdown((d) =>
		d
			.addOption('inherit', `Inherit (${inherited ? 'on' : 'off'})`)
			.addOption('on', 'On')
			.addOption('off', 'Off')
			.setValue(value === undefined ? 'inherit' : value ? 'on' : 'off')
			.onChange((v) => onChange(v === 'inherit' ? undefined : v === 'on')),
	);
}

const FORMAT_LABELS: Record<Exclude<TagFormat, { custom: string }>, string> = {
	kebab: 'kebab-case',
	snake: 'snake_case',
	camel: 'camelCase',
	pascal: 'PascalCase',
};

/** How a tag format reads in a dropdown. */
export function formatLabel(format: TagFormat): string {
	return typeof format === 'object' ? 'Custom' : FORMAT_LABELS[format];
}

/** How an inherited output location reads in the "Inherit (…)" option. */
function describeLocation(location: OutputLocation): string {
	if (location.mode === 'folder') return location.path || 'vault root';
	if (location.mode === 'subfolder' && location.path.trim() !== '') return `next to the source, in ${location.path.trim()}`;
	return 'next to the source';
}

/**
 * Edits one template (5.0.1, 5.0.2): its prompts, filename, body wrapper and
 * properties in CodeMirror fields with highlighting and lint marks (6.0.4,
 * 21.0.7), and every overridable setting as an Inherit / value control.
 */
export class TemplateEditorModal extends Modal {
	private draft: Template;
	private fields: TemplateFieldEditor[] = [];
	private error = '';

	constructor(
		app: App,
		private readonly store: SettingsStore,
		template: Template,
		private readonly onSaved: () => void,
	) {
		super(app);
		this.draft = structuredClone(template);
	}

	override onOpen(): void {
		this.modalEl.addClass('inference-machine-modal', 'is-large', 'im-template-editor');
		this.render();
	}

	override onClose(): void {
		this.destroyFields();
		this.contentEl.empty();
	}

	private destroyFields(): void {
		for (const field of this.fields) field.destroy();
		this.fields = [];
	}

	/** What each setting would be if the template left it unset. */
	private inherited(): RunConfig {
		const data = this.store.data;
		return resolveRunConfig({
			popup: {},
			template: { id: this.draft.id, name: this.draft.name },
			globalSettings: data.globalSettings,
			engines: data.engines,
			defaultEngineId: data.defaultEngineId,
		}).config;
	}

	private render(): void {
		this.destroyFields();
		const el = this.contentEl;
		el.empty();
		this.setTitle(`Edit template "${this.draft.name}"`);
		const draft = this.draft;
		const inherited = this.inherited();
		const scroller = el.createDiv({ cls: 'im-editor-scroll' });

		if (draft.origin) {
			scroller.createEl('p', {
				cls: 'setting-item-description',
				text: 'This is a built-in template. While you leave it unedited, plugin updates can improve it. Once you edit it, your version is kept.',
			});
		}

		new Setting(scroller).setName('Name').addText((t) => t.setValue(draft.name).onChange((v) => (draft.name = v)));

		this.field(scroller, 'Main prompt', 'What the model is asked to write. Leave it empty to use only inline prompts. When it doesn\'t use {{content}} or {{body}}, the note\'s filename and contents are added after it.', {
			value: draft.prompt ?? '',
			field: 'prompt',
			placeholder: 'Summarize this note.',
			onChange: (v) => (draft.prompt = v),
		});
		this.field(scroller, 'Prompt context', 'Sent with the inline prompts, so they can answer from the note.', {
			value: draft.context ?? '',
			field: 'context',
			placeholder: DEFAULTS.context.replace('\n\n', ' '),
			compact: true,
			onChange: (v) => setOptional(draft, 'context', v),
		});
		this.field(scroller, 'Filename', 'The new note\'s name. Leave empty to inherit.', {
			value: draft.noteNameFormat ?? '',
			field: 'output',
			placeholder: inherited.noteNameFormat,
			compact: true,
			onChange: (v) => setOptional(draft, 'noteNameFormat', v),
		});
		this.field(scroller, 'Body', 'The new note\'s body. {{output}} places the main output.', {
			value: draft.noteContentFormat ?? '',
			field: 'output',
			placeholder: DEFAULTS.noteContentFormat,
			onChange: (v) => setOptional(draft, 'noteContentFormat', v),
		});

		this.renderTriggers(scroller);
		this.renderProperties(scroller);
		this.renderOutput(scroller, inherited);
		this.renderOkf(scroller, inherited);
		this.renderTagging(scroller, inherited);

		if (this.error) el.createDiv({ cls: 'im-error', text: this.error, attr: { role: 'alert' } });
		new Setting(el)
			.addButton((b) => b.setButtonText('Cancel').onClick(() => this.close()))
			.addButton((b) =>
				b
					.setButtonText('Save')
					.setCta()
					.onClick(() => void this.save()),
			);
	}

	private field(el: HTMLElement, name: string, desc: string, options: Omit<TemplateFieldOptions, 'label'>): void {
		const setting = new Setting(el).setName(name).setDesc(desc);
		setting.settingEl.addClass('im-field-setting');
		const container = el.createDiv({ cls: 'im-field' });
		this.fields.push(createTemplateField(container, { ...options, label: name }));
	}

	/** The template's triggers, one per line, with unreadable lines listed under the field (22.0.6). */
	private renderTriggers(el: HTMLElement): void {
		const draft = this.draft;
		new Setting(el)
			.setName('Triggers')
			.setDesc('Preselect this template in the popup for notes that match any of these, one per line: #tag, folder:meetings, property:type=book, title:/regex/ or content:/regex/. The first matching template in the list wins.')
			.setHeading();
		const field = el.createDiv({ cls: 'im-field' });
		const input = field.createEl('textarea', { cls: 'im-triggers', attr: { rows: '3', 'aria-label': 'Triggers', placeholder: 'One rule per line' } });
		input.value = (draft.triggers ?? []).join('\n');
		const problems = field.createEl('ul', { cls: 'im-diagnostics', attr: { 'aria-live': 'polite' } });
		const update = () => {
			const lines = input.value.split('\n');
			const kept = lines.map((line) => line.trim()).filter((line) => line !== '');
			if (kept.length > 0) draft.triggers = kept;
			else delete draft.triggers;
			problems.empty();
			for (const problem of parseTriggers(lines).problems) problems.createEl('li', { cls: 'is-error', text: `Line ${problem.line}: ${problem.message}` });
		};
		input.addEventListener('input', update);
		update();
	}

	private renderProperties(el: HTMLElement): void {
		const draft = this.draft;
		new Setting(el).setName('Properties').setDesc('Frontmatter for the new note. Values can use variables and inline prompts. A "tags" property adds tags through the tag pipeline.').setHeading();
		const properties = (draft.properties ??= []);
		properties.forEach((property, index) => {
			const row = new Setting(el).addText((t) => t.setPlaceholder('Name').setValue(property.name).onChange((v) => (property.name = v.trim())));
			row.addDropdown((d) => {
				for (const type of PROPERTY_TYPES) d.addOption(type, type);
				d.setValue(property.type).onChange((v) => (property.type = v as PropertyType));
			});
			row.addExtraButton((b) =>
				b
					.setIcon('trash-2')
					.setTooltip('Remove property')
					.onClick(() => {
						properties.splice(index, 1);
						this.render();
					}),
			);
			const container = el.createDiv({ cls: 'im-field' });
			this.fields.push(
				createTemplateField(container, {
					value: property.value,
					field: 'output',
					label: `Value of ${property.name || 'property'}`,
					placeholder: 'Value, such as {{properties.author}} or {{"a one-sentence description"}}',
					compact: true,
					onChange: (v) => (property.value = v),
				}),
			);
		});
		new Setting(el).addButton((b) =>
			b.setButtonText('Add property').onClick(() => {
				properties.push({ name: '', value: '', type: 'text' });
				this.render();
			}),
		);
		new Setting(el)
			.setName('Leave out empty properties')
			.setDesc('Don\'t write a property whose value comes out empty.')
			.then((s) => triState(s, draft.omitEmptyProperties, DEFAULTS.omitEmptyProperties, (v) => setOptional(draft, 'omitEmptyProperties', v)));
	}

	private renderOutput(el: HTMLElement, inherited: RunConfig): void {
		const draft = this.draft;
		const data = this.store.data;
		new Setting(el).setName('Output').setHeading();

		new Setting(el).setName('Engine').addDropdown((d) => {
			const fallback = data.engines.find((e) => e.id === data.defaultEngineId);
			d.addOption('', `Inherit (${fallback?.name ?? 'default engine'})`);
			for (const engine of data.engines) d.addOption(engine.id, engine.name);
			d.setValue(draft.engineId && data.engines.some((e) => e.id === draft.engineId) ? draft.engineId : '');
			d.onChange((id) => setOptional(draft, 'engineId', id));
		});

		const location = new Setting(el).setName('Location');
		location.addDropdown((d) => {
			d.addOption('inherit', `Inherit (${describeLocation(inherited.location)})`)
				.addOption('alongside', 'Next to the source note')
				.addOption('subfolder', SUBFOLDER_LABEL)
				.addOption('folder', 'In a folder');
			d.setValue(draft.location?.mode ?? 'inherit').onChange((mode) => {
				// Switching between the two folder choices keeps the path already typed.
				const path = draft.location && draft.location.mode !== 'alongside' ? draft.location.path : '';
				if (mode === 'inherit') delete draft.location;
				else draft.location = mode === 'folder' || mode === 'subfolder' ? { mode, path } : { mode: 'alongside' };
				this.render();
			});
		});
		if (draft.location?.mode === 'folder') {
			const current = draft.location;
			location.addText((t) => {
				t.setPlaceholder('Folder').setValue(current.path);
				const set = (path: string) => (current.path = path);
				t.onChange(set);
				new FolderSuggest(this.app, t.inputEl, set);
			});
		}
		if (draft.location?.mode === 'subfolder') {
			const current = draft.location;
			addSubfolderField(location, {
				value: current.path,
				describe: (segments) => (segments.length === 0 ? 'Empty: next to the source note.' : `In ${segments.join('/')}/ inside the source note's folder.`),
				// The typed path is kept even when it's refused, so saving can name the problem.
				onChange: (path) => (current.path = path),
			});
		}

		triState(new Setting(el).setName('Skip preview').setDesc('Save the note straight after the run.'), draft.skipPreview, false, (v) => setOptional(draft, 'skipPreview', v));
		triState(new Setting(el).setName('Open the new note'), draft.openAfterCreate, inherited.openAfterCreate, (v) => setOptional(draft, 'openAfterCreate', v));
		const references = (draft.references ??= {});
		triState(new Setting(el).setName('Link back to the source'), references.enabled, inherited.references.enabled, (v) => {
			if (v === undefined) delete references.enabled;
			else references.enabled = v;
		});
		new Setting(el)
			.setName('References heading')
			.setDesc('Leave empty to inherit.')
			.addText((t) =>
				t
					.setPlaceholder(inherited.references.heading)
					.setValue(references.heading ?? '')
					.onChange((v) => {
						if (v.trim() === '') delete references.heading;
						else references.heading = v.trim();
					}),
			);
		triState(
			new Setting(el).setName('Carry leading images').setDesc('Put the images at the front of the source note at the top of the new note.'),
			draft.carryImages,
			inherited.carryImages,
			(v) => setOptional(draft, 'carryImages', v),
		);
		triState(
			new Setting(el).setName('Copy the source\'s frontmatter').setDesc('Copy the source note\'s properties, except the ones the global settings exclude.'),
			draft.carryProperties,
			inherited.carryProperties,
			(v) => setOptional(draft, 'carryProperties', v),
		);
	}

	/** The template's OKF switch and type (spec/okf-fields). The type field shows only while OKF fields apply to the template. */
	private renderOkf(el: HTMLElement, inherited: RunConfig): void {
		const draft = this.draft;
		new Setting(el).setName('OKF fields').setHeading();
		triState(
			new Setting(el).setName('OKF fields').setDesc('Give this template\'s notes a type, a description, the web address they\'re about and who generated them.'),
			draft.okfFields,
			inherited.okf.enabled,
			(v) => {
				setOptional(draft, 'okfFields', v);
				this.render();
			},
		);
		if (!(draft.okfFields ?? inherited.okf.enabled)) return;
		new Setting(el)
			.setName('OKF type')
			.setDesc('The type of this template\'s notes. It replaces a "type" property above. Empty: the default type from the settings.')
			.addText((text) => {
				text.setPlaceholder(inherited.okf.type ?? 'No default type').setValue(draft.okfType ?? '');
				const set = (value: string) => setOptional(draft, 'okfType', value.trim());
				text.onChange(set);
				new TypeSuggest(this.app, text.inputEl, () => this.store.data.globalSettings.suggestedTypes, set);
			});
	}

	private renderTagging(el: HTMLElement, inherited: RunConfig): void {
		const tagging = (this.draft.tagging ??= {});
		const t = inherited.tagging;
		new Setting(el).setName('Tags').setHeading();
		const bool = (name: string, key: keyof Pick<TaggingSettings, 'mergeSourceTags' | 'aiTagging' | 'applyFormatToSource' | 'hierarchicalPrefixes' | 'reuseVaultTags' | 'existingOnly'>, desc?: string) => {
			const setting = new Setting(el).setName(name);
			if (desc) setting.setDesc(desc);
			triState(setting, tagging[key], t[key], (v) => {
				if (v === undefined) delete tagging[key];
				else tagging[key] = v;
			});
		};
		bool('Merge source tags', 'mergeSourceTags');
		bool('AI tagging', 'aiTagging', 'Ask the engine for tags in a separate request.');

		const format = new Setting(el).setName('Tag format');
		format.addDropdown((d) => {
			d.addOption('inherit', `Inherit (${formatLabel(t.format)})`);
			for (const [value, label] of Object.entries(FORMAT_LABELS)) d.addOption(value, label);
			d.addOption('custom', 'Custom');
			const current = tagging.format;
			d.setValue(current === undefined ? 'inherit' : typeof current === 'object' ? 'custom' : current);
			d.onChange((v) => {
				if (v === 'inherit') delete tagging.format;
				else tagging.format = v === 'custom' ? { custom: typeof current === 'object' ? current.custom : '' } : (v as TagFormat);
				this.render();
			});
		});
		if (typeof tagging.format === 'object') {
			const custom = tagging.format;
			format.addText((text) => text.setPlaceholder('Describe the format').setValue(custom.custom).onChange((v) => (custom.custom = v)));
		}
		bool('Apply the format to source tags', 'applyFormatToSource');
		bool('Hierarchical prefixes', 'hierarchicalPrefixes');
		bool('Reuse vault tags first', 'reuseVaultTags');
		bool('Existing tags only', 'existingOnly');

		new Setting(el)
			.setName('Number of AI tags')
			.setDesc('Leave empty to inherit.')
			.addText((text) => countField(text.inputEl, tagging.minTags, t.minTags, (n) => setOptional(tagging, 'minTags', n)))
			.addText((text) => countField(text.inputEl, tagging.maxTags, t.maxTags, (n) => setOptional(tagging, 'maxTags', n)));
		new Setting(el)
			.setName('Preferred tags')
			.setDesc('Tags the AI should favor when they fit, separated by commas.')
			.addText((text) =>
				text.setValue((tagging.preferredTags ?? []).join(', ')).onChange((v) => {
					const list = v
						.split(',')
						.map((tag) => tag.trim().replace(/^#/u, ''))
						.filter((tag) => tag !== '');
					setOptional(tagging, 'preferredTags', list.length > 0 ? list : undefined);
				}),
			);
	}

	private async save(): Promise<void> {
		const draft = this.draft;
		draft.name = draft.name.trim();
		if (draft.name === '') {
			this.error = 'Give the template a name.';
			this.render();
			return;
		}
		if (draft.prompt !== undefined && draft.prompt.trim() === '') delete draft.prompt;
		draft.properties = (draft.properties ?? []).filter((p) => p.name !== '');
		if (draft.properties.length === 0) delete draft.properties;
		if (draft.references && Object.keys(draft.references).length === 0) delete draft.references;
		if (draft.tagging && Object.keys(draft.tagging).length === 0) delete draft.tagging;
		if (draft.location?.mode === 'subfolder') {
			const check = subfolderSegments(draft.location.path);
			if ('error' in check) {
				this.error = check.error;
				this.render();
				return;
			}
			draft.location.path = draft.location.path.trim();
		}

		// 5.0.2: a template needs a main prompt, at least one inline prompt, or both.
		const config = this.inherited();
		const prompts = collectTemplatePrompts({
			noteNameFormat: draft.noteNameFormat ?? config.noteNameFormat,
			propertyValues: (draft.properties ?? []).map((p) => p.value),
			noteContentFormat: draft.noteContentFormat ?? DEFAULTS.noteContentFormat,
		});
		if (!draft.prompt && prompts.length === 0) {
			this.error = 'Add a main prompt, or at least one inline prompt such as {{"a one-sentence description"}}.';
			this.render();
			return;
		}

		await this.store.update((data) => {
			const index = data.templates.findIndex((t) => t.id === draft.id);
			// Q61, Q82: a changed engine, location or OKF type replaces what the popup remembered for it.
			forgetChoices(data.ui, draft.id, changedChoiceFields(data.templates[index], draft));
			if (index === -1) data.templates.push(draft);
			else data.templates[index] = draft;
		});
		this.onSaved();
		this.close();
	}
}

/** Sets an optional field, deleting it when the value means "inherit" (empty text or undefined). */
function setOptional<T extends object, K extends keyof T>(target: T, key: K, value: T[K] | '' | undefined): void {
	if (value === undefined || value === '') delete target[key];
	else target[key] = value;
}

/** A small number input for a tag count, showing the inherited value as its placeholder. */
function countField(input: HTMLInputElement, value: number | undefined, inherited: number, set: (n: number | undefined) => void): void {
	input.type = 'number';
	input.min = '1';
	input.addClass('im-count');
	input.placeholder = String(inherited);
	input.value = value === undefined ? '' : String(value);
	input.addEventListener('input', () => {
		const n = Number(input.value);
		set(input.value.trim() === '' || !Number.isInteger(n) || n < 1 ? undefined : n);
	});
}
