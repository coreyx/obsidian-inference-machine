import { describe, expect, it } from 'vitest';
import YAML from 'yaml';
import { composeNote } from '../../src/core/compose';
import { defaultGlobalSettings } from '../../src/core/defaults';
import { offsetDateTime } from '../../src/core/okf';
import { resolveRunConfig, type PopupOverrides } from '../../src/core/resolve';
import type { Template } from '../../src/core/schema';
import { snapshot } from '../fixtures/notes';

const now = new Date(2026, 10, 30, 9, 15, 0);
const yaml = { parse: (t: string): unknown => YAML.parse(t), stringify: (v: unknown) => YAML.stringify(v) };
const clipping = snapshot('Clippings/Example.md', 'Article text.', {
	type: 'Webpage Clipping',
	source: 'https://example.com/a',
	description: 'The clipper\'s description.',
});
const summary: Template = { id: 't', name: 'Summary', prompt: 'Summarize.', okfFields: true, okfType: 'Webpage Summary' };

/** Composes a note with OKF fields from the template and popup given, and returns its parsed frontmatter and the composed note. */
async function compose(template: Template, popup: PopupOverrides = {}, description?: string, note = clipping) {
	const { config } = resolveRunConfig({ popup, template, globalSettings: defaultGlobalSettings(), engines: [] });
	const composed = await composeNote({ config, note, now, mainOutput: '## Summary\n\nText', answers: new Map(), aiTags: [], vaultTags: [], yaml });
	const text = composed.assemble(description !== undefined ? { description } : {});
	return { composed, text, frontmatter: YAML.parse(/^---\n([\s\S]*?)\n---/u.exec(text)?.[1] ?? '') as Record<string, unknown> };
}

describe('composeNote: OKF fields', () => {
	it('writes the template\'s type, the run\'s time, the description and the resource', async () => {
		const { frontmatter, composed } = await compose(summary, {}, 'Explains the article.');
		expect(frontmatter).toEqual({
			type: 'Webpage Summary',
			created: '2026-11-30T09:15:00',
			generated: { by: 'tool:inference-machine', at: offsetDateTime(now) },
			source: 'https://example.com/a',
			resource: 'https://example.com/a',
			description: 'Explains the article.',
		});
		expect(composed.body).toBe('## Summary\n\nText');
	});

	it('drops the source\'s description when no new one came back', async () => {
		expect((await compose(summary)).frontmatter).not.toHaveProperty('description');
	});

	it('keeps the source\'s type when the popup asks to (Q76), and the template\'s otherwise', async () => {
		expect((await compose(summary, { keepSourceType: true })).frontmatter.type).toBe('Webpage Clipping');
		const placeholder = snapshot('Inbox/Draft.md', 'x', { type: 'New' });
		expect((await compose(summary, { keepSourceType: true }, undefined, placeholder)).frontmatter.type).toBe('Webpage Summary');
	});

	it('keeps a template\'s own description and resource', async () => {
		const template: Template = {
			...summary,
			properties: [
				{ name: 'description', value: 'Written by the template.', type: 'text' },
				{ name: 'resource', value: 'https://example.org/r', type: 'text' },
			],
		};
		const { frontmatter, composed } = await compose(template, {}, 'From the request.');
		expect(composed.templateDescription).toBe('Written by the template.');
		expect(frontmatter.description).toBe('Written by the template.');
		expect(frontmatter.resource).toBe('https://example.org/r');
	});

	it('writes nothing extra with OKF fields off', async () => {
		const { text, composed } = await compose({ ...summary, okfFields: false }, {}, 'Ignored.');
		expect(text).toBe('---\ntype: Webpage Clipping\nsource: https://example.com/a\ndescription: The clipper\'s description.\n---\n## Summary\n\nText\n');
		expect(composed.templateDescription).toBeUndefined();
	});

	it('writes no OKF fields without a type, which the run controller refuses first', async () => {
		const { text } = await compose({ ...summary, okfType: undefined } as Template);
		expect(text).not.toContain('generated');
	});
});
