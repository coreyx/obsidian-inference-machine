import { describe, expect, it } from 'vitest';
import YAML from 'yaml';
import {
	applyOkfFields,
	localDateTime,
	offsetDateTime,
	okfFrontmatter,
	okfResource,
	rankTypes,
	sourceType,
	yamlScalar,
	type OkfFields,
} from '../../src/core/okf';

const stringifyYaml = (value: unknown): string => YAML.stringify(value);

describe('sourceType (Q76, Q86)', () => {
	it('reads text, numbers and a single-item list', () => {
		expect(sourceType({ type: ' Webpage Clipping ' })).toBe('Webpage Clipping');
		expect(sourceType({ Type: 'Guide' })).toBe('Guide');
		expect(sourceType({ type: 7 })).toBe('7');
		expect(sourceType({ type: ['Reference'] })).toBe('Reference');
	});

	it('treats the placeholder, empty values, longer lists and other values as no type', () => {
		for (const type of ['New', 'new', '', '  ', null, [], ['A', 'B'], { a: 1 }, true, ['New']]) {
			expect(sourceType({ type })).toBeUndefined();
		}
		expect(sourceType({})).toBeUndefined();
	});
});

describe('okfResource', () => {
	it('prefers the source\'s resource, then a web source', () => {
		expect(okfResource({ resource: 'https://example.com/a', source: 'https://example.com/b' })).toBe('https://example.com/a');
		expect(okfResource({ source: ' https://example.com/b ' })).toBe('https://example.com/b');
		expect(okfResource({ Source: 'http://example.org/c' })).toBe('http://example.org/c');
	});

	it('leaves it out when the source isn\'t a web address', () => {
		expect(okfResource({ source: '[[Some note]]' })).toBeUndefined();
		expect(okfResource({ source: 'Book, page 12' })).toBeUndefined();
		expect(okfResource({ resource: '  ' })).toBeUndefined();
		expect(okfResource({})).toBeUndefined();
	});
});

describe('timestamps (Q83)', () => {
	/** A date whose local time and offset are fixed, whatever time zone the tests run in. */
	function at(offsetMinutes: number): Date {
		const date = new Date(2026, 10, 30, 9, 15, 7);
		date.getTimezoneOffset = () => -offsetMinutes;
		return date;
	}

	it('writes local time, with and without the offset', () => {
		expect(localDateTime(at(-480))).toBe('2026-11-30T09:15:07');
		expect(offsetDateTime(at(-480))).toBe('2026-11-30T09:15:07-08:00');
		expect(offsetDateTime(at(330))).toBe('2026-11-30T09:15:07+05:30');
		expect(offsetDateTime(at(0))).toBe('2026-11-30T09:15:07+00:00');
	});
});

describe('rankTypes (Q79)', () => {
	const counts = new Map([
		['Webpage Summary', 12],
		['Guide', 3],
		['New', 40],
		['Reference', 3],
	]);

	it('merges the vault\'s types with the suggested ones, most used first, then by name', () => {
		expect(rankTypes(counts, ['Video Summary', 'guide', ' '], '')).toEqual(['Webpage Summary', 'Guide', 'Reference', 'Video Summary']);
	});

	it('filters by what was typed, anywhere in the name, ignoring case', () => {
		expect(rankTypes(counts, ['Video Summary'], 'SUMM')).toEqual(['Webpage Summary', 'Video Summary']);
		expect(rankTypes(counts, [], 'ne')).toEqual([]);
	});
});

describe('applyOkfFields', () => {
	const fields: OkfFields = {
		type: 'Webpage Summary',
		description: 'Explains how example studios speed up modeling.',
		created: '2026-11-30T09:15:00',
		generatedAt: '2026-11-30T09:15:00-08:00',
		resource: 'https://example.com/a',
	};
	const keys = (entries: [string, unknown][]) => entries.map(([key]) => key);

	it('puts type first, then description, created and generated, and resource after source', () => {
		const entries = applyOkfFields({ title: 'T', source: 'https://example.com/a', type: 'Webpage Clipping', tags: ['x'] }, fields);
		expect(keys(entries)).toEqual(['type', 'description', 'created', 'generated', 'title', 'source', 'resource', 'tags']);
		expect(entries[0]).toEqual(['type', 'Webpage Summary']);
		expect(entries[3]).toEqual(['generated', { by: 'tool:inference-machine', at: '2026-11-30T09:15:00-08:00' }]);
	});

	it('keeps created where the template put it, and a carried description\'s place', () => {
		const entries = applyOkfFields(
			{ created: '2026-01-01', title: 'T', source: 'https://example.com/a', published: '2026-11-28', Description: 'Old', image: 'i' },
			fields,
		);
		expect(keys(entries)).toEqual(['type', 'created', 'generated', 'title', 'source', 'resource', 'published', 'description', 'image']);
		expect(entries[1]).toEqual(['created', '2026-11-30T09:15:00']);
		expect(entries[7]).toEqual(['description', fields.description]);
	});

	it('never writes an empty description, and drops a carried one with no new value', () => {
		const { description: _d, ...withoutDescription } = fields;
		expect(keys(applyOkfFields({ description: 'Source text' }, withoutDescription))).toEqual(['type', 'created', 'generated', 'resource']);
		expect(keys(applyOkfFields({}, { ...fields, description: '  ' }))).toEqual(['type', 'created', 'generated', 'resource']);
	});

	it('replaces carried generated and resource keys, and leaves resource out when there is none', () => {
		const { resource: _r, ...withoutResource } = fields;
		const entries = applyOkfFields({ generated: { by: 'other' }, resource: 'https://example.com/old' }, withoutResource);
		expect(keys(entries)).toEqual(['type', 'description', 'created', 'generated']);
	});
});

describe('yamlScalar', () => {
	it('writes plain text plain', () => {
		expect(yamlScalar('Explains how example studios speed up modeling.')).toBe('Explains how example studios speed up modeling.');
		expect(yamlScalar('3D tools for indie games, compared')).toBe('3D tools for indie games, compared');
	});

	it('quotes anything YAML would read differently', () => {
		for (const text of ['Compares: two tools', 'Ends with a colon:', 'Has a # comment', '"Quoted"', '- list', 'yes', '2026-11-30', '12', ' padded', '']) {
			const written = yamlScalar(text);
			expect(written).toBe(JSON.stringify(text));
			expect(YAML.parse(`k: ${written}`)).toEqual({ k: text });
		}
	});
});

describe('okfFrontmatter', () => {
	it('writes the vault example\'s form', () => {
		const entries = applyOkfFields(
			{ title: 'Example Article Title', source: 'https://example.com/a', author: ['[[Example Author]]'], published: '2026-11-28' },
			{
				type: 'Webpage Summary',
				description: 'Explains how example studios use procedural tools to speed up character modeling for indie games.',
				created: '2026-11-30T09:15:00',
				generatedAt: '2026-11-30T09:15:00-08:00',
				resource: 'https://example.com/a',
			},
		);
		const yaml = okfFrontmatter(entries, stringifyYaml);
		expect(yaml).toBe(
			[
				'type: Webpage Summary',
				'description: Explains how example studios use procedural tools to speed up character modeling for indie games.',
				'created: 2026-11-30T09:15:00',
				'generated:',
				'  by: tool:inference-machine',
				'  at: "2026-11-30T09:15:00-08:00"',
				'title: Example Article Title',
				'source: https://example.com/a',
				'resource: https://example.com/a',
				'author:',
				'  - "[[Example Author]]"',
				'published: 2026-11-28',
				'',
			].join('\n'),
		);
		expect(YAML.parse(yaml)).toMatchObject({ generated: { by: 'tool:inference-machine', at: '2026-11-30T09:15:00-08:00' } });
	});

	it('quotes a description YAML would misread', () => {
		expect(okfFrontmatter([['description', 'Compares: A and B']], stringifyYaml)).toBe('description: "Compares: A and B"\n');
	});
});
