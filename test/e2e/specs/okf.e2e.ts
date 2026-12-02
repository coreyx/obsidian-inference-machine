import { $, browser, expect } from '@wdio/globals';
import { isMobileRun, openNote, openPopup, popup, popupButton, readFile, reset, runToPreview, snapshotData, type DataPatch } from '../helpers';

/** A synthetic web clipping, shaped the way Web Clipper writes one. */
const CLIPPING_PATH = 'Clippings/Example Article.md';
const CLIPPING = [
	'---',
	'type: Webpage Clipping',
	'created: 2026-11-29T20:01:00',
	'title: Example Article Title',
	'source: https://example.com/2026/11/example-article',
	'author:',
	'  - "[[Example Author]]"',
	'published: 2026-11-28',
	'description: The clipper\'s description of the article.',
	'status: draft',
	'tags:',
	'  - clippings',
	'---',
	'The article text.',
	'',
].join('\n');
const SUMMARY_PATH = 'Clippings/Example Article - Comprehensive summary.md';
/** What the mock server answers to the description request. */
const DESCRIPTION = 'Explains the plan to ship the beta next week.';

const OKF_ON: DataPatch = { globalSettings: { okfFields: true }, template: { name: 'Comprehensive summary', changes: { okfType: 'Webpage Summary' } } };

const typeInput = () => popup().$('input.im-okf-type');
const typeChoice = () => popup().$('select.im-okf-type-choice');
/** A type in the open suggestion list, by its exact text. */
const suggestionItem = (type: string) => $('.suggestion-container').$(`.suggestion-item=${type}`);

/** Creates a note, with its folder, and waits until Obsidian's metadata cache has read its frontmatter. */
async function createNote(path: string, text: string): Promise<void> {
	await browser.executeObsidian(
		async ({ app }, p, t) => {
			const folder = p.slice(0, p.lastIndexOf('/'));
			if (folder !== '' && !app.vault.getFolderByPath(folder)) await app.vault.createFolder(folder);
			await app.vault.create(p, t);
		},
		path,
		text,
	);
	await browser.waitUntil(() =>
		browser.executeObsidian(({ app }, p) => {
			const file = app.vault.getFileByPath(p);
			return file !== null && app.metadataCache.getFileCache(file)?.frontmatter !== undefined;
		}, path),
	);
}

/** Runs the popup's current setup on the open note, saves, and returns the saved note's text. */
async function runAndSave(path = SUMMARY_PATH): Promise<string> {
	await runToPreview();
	await popupButton('Save').click();
	await popup().waitForExist({ reverse: true });
	await browser.waitUntil(async () => (await readFile(path)) !== null);
	return (await readFile(path))!;
}

/** The names of a note's top-level frontmatter keys, in order. */
function keys(note: string): string[] {
	const frontmatter = note.split('---\n')[1] ?? '';
	return frontmatter
		.split('\n')
		.filter((line) => /^[^\s-][^:]*:/u.test(line))
		.map((line) => line.slice(0, line.indexOf(':')));
}

/** OKF fields on new notes (spec/okf-fields). */
describe('OKF fields', function () {
	let snapshot: string;

	before(async function () {
		if (isMobileRun()) this.skip();
		snapshot = await snapshotData();
	});

	it('writes type, created, generated, resource and description in the vault\'s order', async function () {
		await reset(snapshot, 'cors', OKF_ON);
		await createNote(CLIPPING_PATH, CLIPPING);
		await openNote(CLIPPING_PATH);
		await openPopup();
		await expect(typeInput()).toHaveValue('Webpage Summary');
		const saved = await runAndSave();

		expect(keys(saved)).toEqual(['type', 'created', 'generated', 'title', 'source', 'resource', 'author', 'published', 'description', 'tags']);
		expect(saved).toMatch(/^---\ntype: Webpage Summary\ncreated: (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})\ngenerated:\n {2}by: tool:inference-machine\n {2}at: "\1[+-]\d{2}:\d{2}"\n/u);
		expect(saved).toContain('\nsource: https://example.com/2026/11/example-article\nresource: https://example.com/2026/11/example-article\n');
		expect(saved).toContain(`\ndescription: ${DESCRIPTION}\n`);
		expect(saved).not.toContain('status:');
		expect(saved).not.toContain('Webpage Clipping');
		// The References section, which the vault's tools recognize the plugin's notes by, is unchanged.
		expect(saved).toMatch(/\n# References\n\n- \[\[Example Article\]\]\n$/u);
	});

	it('leaves the output as it was with OKF fields off, globally or for the template', async function () {
		await reset(snapshot);
		await createNote(CLIPPING_PATH, CLIPPING);
		await openNote(CLIPPING_PATH);
		await openPopup();
		await expect(typeInput()).not.toExist();
		const off = await runAndSave();
		expect(off).toContain('\ntype: Webpage Clipping\n');
		expect(off).toContain('\nstatus: draft\n');
		expect(off).not.toMatch(/generated:|resource:/u);

		await reset(snapshot, 'cors', { globalSettings: { okfFields: true }, template: { name: 'Comprehensive summary', changes: { okfFields: false, okfType: 'Webpage Summary' } } });
		await createNote(CLIPPING_PATH, CLIPPING);
		await openNote(CLIPPING_PATH);
		await openPopup();
		await expect(typeInput()).not.toExist();
		expect(await runAndSave()).toBe(off);
	});

	it('offers the source\'s own type for one run, but never the New placeholder (Q76, Q86)', async function () {
		await reset(snapshot, 'cors', OKF_ON);
		await createNote(CLIPPING_PATH, CLIPPING);
		await createNote('Inbox/Draft.md', '---\ntype: New\n---\nDraft text.\n');

		await openNote('Inbox/Draft.md');
		await openPopup();
		await expect(typeInput()).toHaveValue('Webpage Summary');
		await expect(typeChoice()).not.toExist();
		await browser.keys('Escape');
		await popup().waitForExist({ reverse: true });

		await openNote(CLIPPING_PATH);
		await openPopup();
		await expect(typeChoice()).toHaveValue('template');
		await typeChoice().selectByAttribute('value', 'source');
		await expect(typeInput()).not.toExist();
		expect(await runAndSave()).toMatch(/^---\ntype: Webpage Clipping\n/u);

		// The choice isn't remembered: the next popup uses the template's type again.
		await openNote(CLIPPING_PATH);
		await openPopup();
		await expect(typeChoice()).toHaveValue('template');
		await expect(typeInput()).toHaveValue('Webpage Summary');
	});

	it('remembers a typed type for the template, and Use template settings forgets it (Q82)', async function () {
		await reset(snapshot, 'cors', OKF_ON);
		await createNote(CLIPPING_PATH, CLIPPING);
		await openNote(CLIPPING_PATH);
		await openPopup();
		await expect(typeInput()).toHaveValue('Webpage Summary');
		await typeInput().click();
		await browser.keys(['Control', 'a']);
		await browser.keys('Guide');
		await browser.keys('Escape');
		await browser.keys('Escape');
		await popup().waitForExist({ reverse: true });

		// Another note, same template: the typed type comes back.
		await openNote('Alpha.md');
		await openPopup();
		await expect(typeInput()).toHaveValue('Guide');
		await popupButton('Use template settings').click();
		await expect(typeInput()).toHaveValue('Webpage Summary');
		await expect(popupButton('Use template settings')).not.toExist();
	});

	it('keeps Run disabled until there is a type, and suggests the vault\'s types (Q77, Q79)', async function () {
		await reset(snapshot, 'cors', { globalSettings: { okfFields: true, suggestedTypes: ['Video Summary'] } });
		await createNote(CLIPPING_PATH, CLIPPING);
		await openNote('Alpha.md');
		await openPopup();
		await expect(typeInput()).toHaveValue('');
		await expect(popup()).toHaveText(expect.stringContaining('Choose a type: OKF fields are on for this template.'));
		await expect(popupButton('Run')).toBeDisabled();

		await typeInput().click();
		await browser.keys('clip');
		const suggestion = suggestionItem('Webpage Clipping');
		await suggestion.waitForExist();
		await browser.keys(['Control', 'a']);
		await browser.keys('summ');
		await suggestionItem('Video Summary').waitForExist();
		await suggestionItem('Video Summary').click();
		await expect(typeInput()).toHaveValue('Video Summary');
		await expect(popupButton('Run')).toBeEnabled();
		expect(await runAndSave('Alpha - Comprehensive summary.md')).toMatch(/^---\ntype: Video Summary\n/u);
	});
});
