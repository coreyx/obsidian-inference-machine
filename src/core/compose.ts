import { alreadyEmbedded, findLeadingImages, type CarriedImage, type LeadingImage } from './leading-images';
import type { NoteSnapshot } from './note';
import { localDateTime, offsetDateTime, okfResource, sourceType, type OkfFields } from './okf';
import { assembleNote, prepareOutput, typeProperties, type ParseYaml, type RenderedProperty, type StringifyYaml } from './output';
import type { RunConfig } from './resolve';
import { buildTags, type DroppedTag } from './tags/pipeline';
import { render } from './template/knap';
import { buildVariables } from './template/variables';

/**
 * Builds the output note from a run's answers (design.md, "A run, end to
 * end"): renders the filename, properties and body wrapper, runs the tag
 * pipeline, and assembles the final text. It's split in two because the
 * source link depends on the output path, which depends on the filename:
 * `composeNote` renders everything, and the result's `assemble` adds the link.
 */

/** Everything a run produced that goes into the note. */
export interface ComposeInput {
	config: RunConfig;
	note: NoteSnapshot;
	/** The run's start time, for `{{date}}` and `{{time}}`. */
	now: Date;
	/** The main AI output as it came back; undefined when the template has no main prompt (21.0.5). */
	mainOutput?: string;
	/** Inline prompt answers, by prompt text. */
	answers: ReadonlyMap<string, string>;
	/** Tags from the AI tagging request. */
	aiTags: string[];
	/** The vault's tags, most used first; empty unless AI tagging asked for them. */
	vaultTags: readonly string[];
	yaml: { parse: ParseYaml; stringify: StringifyYaml };
	/** In a selection run, keeps the whole note in `{{content}}` and `{{body}}` because the template uses `{{selection}}` (Q64). */
	wholeNote?: boolean;
}

/** The rendered note, waiting for its source link. */
export interface ComposedNote {
	/** The rendered filename pattern, before sanitizing and collision numbering. */
	fileName: string;
	/** Problems to show in the preview's warnings, such as a filter that couldn't run. */
	notices: string[];
	/** Tags the pipeline dropped, for the preview's warnings (13.0.5). */
	dropped: DroppedTag[];
	/** The source's leading images, when the run carries them; the caller relinks them for the output path. */
	leadingImages: LeadingImage[];
	/** The rendered body, before images and the source link: what the OKF description describes. */
	body: string;
	/** The template's own non-empty `description` property. With OKF fields on, it's kept and no description is requested. */
	templateDescription?: string;
	/** The final note text, with the carried images at the top and the source link under the references heading. */
	assemble(extras?: AssembleExtras): string;
}

/** What the note gets once its path is known. */
export interface AssembleExtras {
	/** The link back to the source; left out when the link is off. */
	link?: string;
	/** The leading images, relinked for the output path. */
	images?: readonly CarriedImage[];
	/** The OKF description from the description request; ignored when OKF fields are off. */
	description?: string;
}

/** A template property's text value by name, matched case-insensitively; undefined when it's missing or empty. */
function textProperty(properties: readonly { name: string; value: unknown }[], name: string): string | undefined {
	const value = properties.find((p) => p.name.toLowerCase() === name)?.value;
	return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

/**
 * Copies one property value for the new note. A date that a YAML parser read
 * as a `Date` is written back as the date text it was, rather than as a
 * timestamp, the way `{{properties.x}}` and triggers read dates.
 */
function copyValue(value: unknown): unknown {
	if (value instanceof Date) {
		if (Number.isNaN(value.getTime())) return '';
		const iso = value.toISOString();
		return iso.slice(11, 16) === '00:00' ? iso.slice(0, 10) : iso.slice(0, 16);
	}
	if (Array.isArray(value)) return value.map(copyValue);
	if (value !== null && typeof value === 'object') {
		return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copyValue(item)]));
	}
	return value;
}

/**
 * The source note's properties to copy into the new note (Q47): all of them
 * except tags, which the tag pipeline already merges, and the excluded names,
 * matched case-insensitively as Obsidian matches property names. Values are
 * copied, so the new note never shares data with the source's snapshot.
 */
export function copiedProperties(note: NoteSnapshot, excluded: readonly string[]): Record<string, unknown> {
	const skip = new Set(['tags', 'tag', ...excluded.map((name) => name.toLowerCase())]);
	const copied: Record<string, unknown> = {};
	for (const [name, value] of Object.entries(note.properties)) {
		if (!skip.has(name.toLowerCase())) copied[name] = copyValue(value);
	}
	return copied;
}

/** Renders a run's output note. */
export async function composeNote(input: ComposeInput): Promise<ComposedNote> {
	const { config, note } = input;
	const notices = new Set<string>();
	const prepared = input.mainOutput === undefined ? { body: '', properties: {}, tags: [] } : prepareOutput(input.mainOutput, input.yaml.parse);
	const variables = buildVariables(note, {
		templateName: config.template.name,
		now: input.now,
		output: prepared.body,
		...(input.wholeNote === true ? { wholeNote: true } : {}),
	});

	const renderField = async (template: string): Promise<string> => {
		const result = await render(template, variables, input.answers);
		for (const notice of result.notices) notices.add(notice);
		return result.text;
	};

	const fileName = await renderField(config.noteNameFormat);
	const rendered: RenderedProperty[] = [];
	for (const property of config.template.properties ?? []) {
		rendered.push({ name: property.name, type: property.type, value: await renderField(property.value) });
	}
	const body = (await renderField(config.noteContentFormat)).trim();

	const { properties, templateTags } = typeProperties(rendered);
	const tags = buildTags({
		sourceFrontmatter: note.frontmatterTags,
		sourceInline: note.inlineTags,
		template: templateTags,
		// Tags in the output's own frontmatter count as AI tags (8.0.7, Q18).
		ai: [...prepared.tags, ...input.aiTags],
		vaultTags: input.vaultTags,
		settings: config.tagging,
	});

	const templateDescription = textProperty(properties, 'description');
	/** The run's OKF fields, or undefined when they're off or there's no type to write. */
	const okfFields = (description: string | undefined): OkfFields | undefined => {
		if (!config.okf.enabled) return undefined;
		const type = (config.okf.keepSourceType ? sourceType(note.properties) : undefined) ?? config.okf.type;
		if (type === undefined) return undefined;
		const resource = textProperty(properties, 'resource') ?? okfResource(note.properties);
		const kept = templateDescription ?? description;
		return {
			type,
			created: localDateTime(input.now),
			generatedAt: offsetDateTime(input.now),
			...(kept !== undefined ? { description: kept } : {}),
			...(resource !== undefined ? { resource } : {}),
		};
	};

	return {
		fileName,
		body,
		...(templateDescription !== undefined ? { templateDescription } : {}),
		notices: [...notices],
		dropped: tags.dropped,
		// A selection run carries only the images at the start of the selection (Q56).
		leadingImages: config.carryImages ? findLeadingImages(note.selection ?? note.body) : [],
		assemble: ({ link, images = [], description } = {}) => {
			const okf = okfFields(description);
			return assembleNote({
				body,
				// An image the output already shows isn't added again (Q46).
				leadingImages: config.carryImages ? images.filter((image) => !alreadyEmbedded(body, image.targets)).map((image) => image.embed) : [],
				properties,
				aiProperties: prepared.properties,
				sourceProperties: config.carryProperties ? copiedProperties(note, config.excludedProperties) : {},
				tags: tags.tags,
				...(config.references.enabled && link !== undefined ? { references: { heading: config.references.heading, link } } : {}),
				omitEmptyProperties: config.omitEmptyProperties,
				stringifyYaml: input.yaml.stringify,
				...(okf ? { okf } : {}),
			});
		},
	};
}
