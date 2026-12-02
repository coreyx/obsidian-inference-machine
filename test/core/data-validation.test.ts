import { describe, expect, it } from 'vitest';
import {
	checkEngine,
	checkLocation,
	checkTagFormat,
	checkTaggingOverrides,
	checkTemplate,
	fillGlobal,
	fillUiState,
} from '../../src/core/data-validation';
import { DEFAULTS } from '../../src/core/defaults';

describe('checkLocation', () => {
	it('accepts both modes and treats absence as inherit', () => {
		expect(checkLocation({ mode: 'alongside' }, 'x').value).toEqual({ mode: 'alongside' });
		expect(checkLocation({ mode: 'folder', path: 'A/B' }, 'x').value).toEqual({ mode: 'folder', path: 'A/B' });
		expect(checkLocation(undefined, 'x')).toEqual({ value: undefined, problems: [] });
	});

	it('reports a malformed location', () => {
		expect(checkLocation({ mode: 'folder' }, 'T').problems).toEqual(['T: output location isn\'t valid']);
		expect(checkLocation({ mode: 'subfolder' }, 'T').problems).toEqual(['T: output location isn\'t valid']);
	});

	it('accepts a folder inside the source note\'s folder, empty included (Q58, Q59)', () => {
		expect(checkLocation({ mode: 'subfolder', path: 'AI' }, 'x')).toEqual({ value: { mode: 'subfolder', path: 'AI' }, problems: [] });
		expect(checkLocation({ mode: 'subfolder', path: '' }, 'x').value).toEqual({ mode: 'subfolder', path: '' });
	});

	it('drops a folder that leads out of the source note\'s folder', () => {
		expect(checkLocation({ mode: 'subfolder', path: '../x' }, 'T')).toEqual({
			value: undefined,
			problems: ['T: output location leads out of the source note\'s folder'],
		});
	});
});

describe('checkTagFormat', () => {
	it('accepts named and custom formats only', () => {
		expect(checkTagFormat('pascal')).toBe('pascal');
		expect(checkTagFormat({ custom: 'Title Case with spaces' })).toEqual({ custom: 'Title Case with spaces' });
		expect(checkTagFormat({ custom: '  ' })).toBeUndefined();
		expect(checkTagFormat('screaming')).toBeUndefined();
	});
});

describe('checkTaggingOverrides', () => {
	it('keeps valid fields and reports invalid ones', () => {
		const result = checkTaggingOverrides(
			{ aiTagging: true, existingOnly: 'yes', format: 7, minTags: 2, maxTags: 0, preferredTags: ['a', 'b'] },
			'T',
		);
		expect(result.value).toEqual({ aiTagging: true, minTags: 2, preferredTags: ['a', 'b'] });
		expect(result.problems).toEqual([
			'T: tagging "existingOnly" must be true or false',
			'T: tag format isn\'t valid',
			'T: "maxTags" must be a whole number above 0',
		]);
	});

	it('rejects a non-object and a bad preferred-tags list', () => {
		expect(checkTaggingOverrides('on', 'T').problems).toEqual(['T: tagging settings aren\'t an object']);
		expect(checkTaggingOverrides({ preferredTags: [1] }, 'T').problems).toEqual(['T: preferred tags must be a list of text']);
	});
});

describe('checkEngine', () => {
	it('keeps every known field', () => {
		const raw = {
			id: 'e',
			name: 'LM Studio',
			provider: 'openai-compatible',
			model: 'qwen3',
			baseUrl: 'http://localhost:1234/v1',
			secretId: 'lms',
			temperature: 0.2,
			maxOutputTokens: 2048,
			contextWindow: 32768,
			contextWindowSource: 'reported',
			lmStudio: { port: 1234, loadContext: true },
			unknownField: 'dropped',
		};
		const { unknownField: _dropped, ...expected } = raw;
		expect(checkEngine(raw).value).toEqual(expected);
	});

	it('names everything that makes an engine unusable', () => {
		expect(checkEngine({ provider: 'openai' }).problems).toEqual(['An engine has no id', 'An engine has no name', 'An engine has no model']);
		expect(checkEngine('x').problems).toEqual(['An engine entry isn\'t an object']);
	});

	it('drops invalid optional numbers', () => {
		const engine = checkEngine({ id: 'e', name: 'n', provider: 'gemini', model: 'm', maxOutputTokens: -5, contextWindowSource: 'guess' }).value;
		expect(engine).toEqual({ id: 'e', name: 'n', provider: 'gemini', model: 'm' });
	});

	it('keeps the LM Studio link only with a valid port, and the load choice only when on', () => {
		const base = { id: 'e', name: 'n', provider: 'openai-compatible', model: 'm', baseUrl: 'http://localhost:1234/v1' };
		expect(checkEngine({ ...base, lmStudio: { port: 0, loadContext: true } }).value?.lmStudio).toBeUndefined();
		expect(checkEngine({ ...base, lmStudio: { port: 1234, loadContext: 'yes' } }).value?.lmStudio).toEqual({ port: 1234 });
	});
});

describe('checkTemplate', () => {
	const full = {
		id: 't',
		name: 'Literature note',
		prompt: 'p',
		context: 'c',
		noteNameFormat: '{{title}}',
		noteContentFormat: '{{output}}',
		engineId: 'e',
		omitEmptyProperties: true,
		skipPreview: false,
		openAfterCreate: true,
		carryImages: false,
		carryProperties: true,
		location: { mode: 'folder', path: 'Lit' },
		properties: [{ name: 'author', value: '{{properties.author}}', type: 'multitext' }],
		tagging: { format: 'camel' },
		references: { enabled: true, heading: '## Sources' },
		origin: { builtInId: 'literature-note', version: 1, hash: 'abc' },
	};

	it('round-trips a fully specified template', () => {
		expect(checkTemplate(full, { requireId: true })).toEqual({ value: full, problems: [] });
	});

	it('reports each invalid field and keeps the rest', () => {
		const result = checkTemplate(
			{
				id: 't',
				name: 'Bad',
				skipPreview: 'no',
				carryImages: 'yes',
				properties: [{ name: 'x', value: 1, type: 'text' }, { name: 'ok', value: 'v', type: 'text' }],
				references: { heading: 3 },
			},
			{ requireId: true },
		);
		expect(result.value).toEqual({ id: 't', name: 'Bad', properties: [{ name: 'ok', value: 'v', type: 'text' }] });
		expect(result.problems).toEqual([
			'Template "Bad": "skipPreview" must be true or false',
			'Template "Bad": "carryImages" must be true or false',
			'Template "Bad": a property needs a name, a text value and a known type',
			'Template "Bad": references settings aren\'t valid',
		]);
	});

	it('requires a name, and an id only when asked', () => {
		expect(checkTemplate({ id: 't' }, { requireId: true }).problems).toEqual(['A template has no name']);
		expect(checkTemplate({ name: 'Imported' }, { requireId: false }).value).toEqual({ id: '', name: 'Imported' });
		expect(checkTemplate([], { requireId: false }).problems).toEqual(['A template entry isn\'t an object']);
		expect(checkTemplate({ name: 'P', properties: {} }, { requireId: false }).problems).toEqual(['Template "P": properties must be a list']);
	});

	it('reads a template\'s OKF switch and type, with an empty type meaning inherit (Q75, Q78)', () => {
		expect(checkTemplate({ id: 't', name: 'n', okfFields: false, okfType: ' Webpage Summary ' }, { requireId: true }).value).toEqual({
			id: 't',
			name: 'n',
			okfFields: false,
			okfType: 'Webpage Summary',
		});
		expect(checkTemplate({ id: 't', name: 'n', okfType: '' }, { requireId: true }).value).toEqual({ id: 't', name: 'n' });
		expect(checkTemplate({ id: 't', name: 'n', okfFields: 'on', okfType: 3 }, { requireId: true }).problems).toEqual([
			'Template "n": "okfFields" must be true or false',
			'Template "n": "okfType" must be text',
		]);
	});

	it('ignores an incomplete origin rather than trusting it', () => {
		expect(checkTemplate({ id: 't', name: 'n', origin: { builtInId: 'x' } }, { requireId: true }).value?.origin).toBeUndefined();
	});
});

describe('fillGlobal and fillUiState', () => {
	it('fills a missing global config from the defaults', () => {
		const global = fillGlobal(undefined).value;
		expect(global?.references).toEqual(DEFAULTS.references);
		expect(global?.noteNameFormat).toBeUndefined();
		expect(fillGlobal({ noteNameFormat: '{{date}} {{title}}', collision: 'ask' }).value).toMatchObject({
			noteNameFormat: '{{date}} {{title}}',
			collision: 'ask',
		});
	});

	it('carries the source over by default, keeping the rest of an older data file intact', () => {
		const global = fillGlobal({ openAfterCreate: false }).value;
		expect(global).toMatchObject({ openAfterCreate: false, carryImages: true, carryProperties: true, excludedProperties: ['aliases', 'cssclasses'] });
		expect(global?.excludedProperties).not.toBe(DEFAULTS.excludedProperties);
		expect(fillGlobal({ carryImages: false, carryProperties: false, excludedProperties: [] }).value).toMatchObject({
			carryImages: false,
			carryProperties: false,
			excludedProperties: [],
		});
	});

	it('cleans up the list of properties not to copy', () => {
		expect(fillGlobal({ excludedProperties: [' type ', 'aliases'] })).toEqual(expect.objectContaining({ problems: [] }));
		expect(fillGlobal({ excludedProperties: [' type ', 'aliases'] }).value?.excludedProperties).toEqual(['type', 'aliases']);
		const mixed = fillGlobal({ excludedProperties: ['type', 3, '  '] });
		expect(mixed.value?.excludedProperties).toEqual(['type']);
		expect(mixed.problems).toEqual(['Global settings: entries in "Properties not to copy" that aren\'t property names were left out']);
		const wrong = fillGlobal({ excludedProperties: 'aliases' });
		expect(wrong.value?.excludedProperties).toEqual(['aliases', 'cssclasses']);
		expect(wrong.problems).toEqual(['Global settings: "Properties not to copy" isn\'t a list, so the default list is used']);
	});

	it('forgets unusable popup state', () => {
		expect(fillUiState('x')).toEqual({});
		expect(fillUiState({ lastTemplateId: 't' })).toEqual({ lastTemplateId: 't' });
	});

	it('keeps each template\'s remembered engine and location (Q53)', () => {
		const templateChoices = { t1: { engineId: 'e1', location: { mode: 'folder', path: 'Out' } }, t2: { location: { mode: 'subfolder', path: 'AI' } } };
		expect(fillUiState({ lastTemplateId: 't1', templateChoices })).toEqual({ lastTemplateId: 't1', templateChoices });
	});

	it('drops unusable remembered choices, and empty entries', () => {
		const ui = fillUiState({
			templateChoices: {
				t1: { engineId: 7, location: { mode: 'subfolder', path: '../x' } },
				t2: { engineId: 'e2', location: { mode: 'nowhere' } },
				t3: 'x',
			},
		});
		expect(ui).toEqual({ templateChoices: { t2: { engineId: 'e2' } } });
		expect(fillUiState({ templateChoices: [] })).toEqual({});
	});

	it('starts with OKF fields off, no default type and no suggested types (Q75, Q78)', () => {
		const global = fillGlobal(undefined).value;
		expect(global?.okfFields).toBe(false);
		expect(global?.okfType).toBeUndefined();
		expect(global?.suggestedTypes).toEqual([]);
	});

	it('reads the OKF settings, trimming the default type and the suggested types', () => {
		const result = fillGlobal({ okfFields: true, okfType: ' Webpage Summary ', suggestedTypes: [' Guide', 'guide', 'Reference', 3, ' '] });
		expect(result.value).toMatchObject({ okfFields: true, okfType: 'Webpage Summary', suggestedTypes: ['Guide', 'Reference'] });
		expect(result.problems).toEqual(['Global settings: entries in "Suggested types" that aren\'t type names were left out']);
		expect(fillGlobal({ okfFields: 'yes', okfType: '  ' }).value).toMatchObject({ okfFields: false });
		expect(fillGlobal({ okfType: '  ' }).value?.okfType).toBeUndefined();
		const wrong = fillGlobal({ suggestedTypes: 'Guide' });
		expect(wrong.value?.suggestedTypes).toEqual([]);
		expect(wrong.problems).toEqual(['Global settings: "Suggested types" isn\'t a list, so it was emptied']);
	});

	it('keeps a remembered OKF type, trimmed, and forgets an empty one (Q82)', () => {
		expect(fillUiState({ templateChoices: { t1: { okfType: ' Guide ' }, t2: { okfType: ' ' }, t3: { okfType: 4 } } })).toEqual({
			templateChoices: { t1: { okfType: 'Guide' } },
		});
	});

	it('forgets the single location older versions remembered for every template', () => {
		expect(fillUiState({ lastTemplateId: 't', lastLocation: { mode: 'folder', path: 'Out' } })).toEqual({ lastTemplateId: 't' });
	});
});
