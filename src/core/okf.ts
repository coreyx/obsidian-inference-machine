import type { StringifyYaml } from './output';

/**
 * Open Knowledge Format fields for new notes (spec/okf-fields). OKF v0.3
 * requires one non-empty `type` on every note, and recommends `description`,
 * `resource` and `generated`. These helpers decide each field's value and
 * place, and write the frontmatter so the two values the vault's tools read
 * literally (`description` and `generated.at`) come out exactly as intended.
 * They're pure, so the rules can be unit-tested without Obsidian.
 */

/** The vault's "not typed yet" type: it counts as no type, and is never written (Q86). */
export const PLACEHOLDER_TYPE = 'New';

/** Who wrote the note, in OKF's `<producer>` actor form. Versionless, to match the vault's existing notes. */
export const GENERATED_BY = 'tool:inference-machine';

/** The OKF values a note gets, worked out before the frontmatter is put in order. */
export interface OkfFields {
	type: string;
	/** Left out when the model gave no usable line: an empty `description` would block the vault's describer. */
	description?: string;
	/** Local date and time, `YYYY-MM-DDTHH:mm:ss`. */
	created: string;
	/** The same moment with its offset, `YYYY-MM-DDTHH:mm:ss±HH:MM`. */
	generatedAt: string;
	/** The web address the note is about, when there is one. */
	resource?: string;
}

/** A frontmatter key and its value, in the order they'll be written. */
export type FrontmatterEntry = [name: string, value: unknown];

/** The value of a property, matching its name case-insensitively as Obsidian does. */
function property(properties: Record<string, unknown>, name: string): unknown {
	const key = Object.keys(properties).find((k) => k.toLowerCase() === name);
	return key === undefined ? undefined : properties[key];
}

/**
 * The source note's real type, or undefined when it has none (Q76, Q86).
 * Text and numbers count; a list with one item counts as that item. An empty
 * value, a longer list, anything else, and the placeholder `New` count as
 * no type, since OKF wants one non-empty piece of text.
 */
export function sourceType(properties: Record<string, unknown>): string | undefined {
	return typeName(property(properties, 'type'));
}

/** Reads one `type` value as a type name, by the rules of `sourceType`. */
export function typeName(value: unknown): string | undefined {
	if (Array.isArray(value)) return value.length === 1 ? typeName(value[0]) : undefined;
	if (typeof value !== 'string' && typeof value !== 'number') return undefined;
	const name = String(value).trim();
	if (name === '' || name.toLowerCase() === PLACEHOLDER_TYPE.toLowerCase()) return undefined;
	return name;
}

/**
 * The web address the note is about: the source's `resource`, else its
 * `source` when that's a web address, as Web Clipper writes it.
 */
export function okfResource(properties: Record<string, unknown>): string | undefined {
	const resource = property(properties, 'resource');
	if (typeof resource === 'string' && resource.trim() !== '') return resource.trim();
	const source = property(properties, 'source');
	if (typeof source === 'string' && /^https?:\/\/\S+$/iu.test(source.trim())) return source.trim();
	return undefined;
}

function pad(n: number): string {
	return String(n).padStart(2, '0');
}

/** `YYYY-MM-DDTHH:mm:ss` in local time, for `created` (Q83). */
export function localDateTime(now: Date): string {
	const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
	return `${date}T${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

/** `YYYY-MM-DDTHH:mm:ss±HH:MM` in local time, for `generated.at`: OKF wants an explicit offset. */
export function offsetDateTime(now: Date): string {
	// getTimezoneOffset is minutes *behind* UTC, so its sign is the opposite of the offset's.
	const offset = -now.getTimezoneOffset();
	const sign = offset < 0 ? '-' : '+';
	const minutes = Math.abs(offset);
	return `${localDateTime(now)}${sign}${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

/**
 * The types to suggest for `query` (Q79): the vault's types and the
 * user's suggested ones, merged without case-insensitive duplicates (the
 * vault's spelling wins), most used first, then by name. The placeholder
 * `New` is never suggested.
 */
export function rankTypes(counts: ReadonlyMap<string, number>, suggested: readonly string[], query: string): string[] {
	const merged = new Map<string, { name: string; count: number }>();
	const add = (raw: string, count: number) => {
		const name = typeName(raw);
		if (name === undefined) return;
		const existing = merged.get(name.toLowerCase());
		if (existing) existing.count += count;
		else merged.set(name.toLowerCase(), { name, count });
	};
	for (const [name, count] of counts) add(name, count);
	for (const name of suggested) add(name, 0);
	const wanted = query.trim().toLowerCase();
	return [...merged.values()]
		.filter(({ name }) => name.toLowerCase().includes(wanted))
		.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
		.map(({ name }) => name);
}

/** Removes every key matching `name` case-insensitively, returning where the first one was. */
function take(entries: FrontmatterEntry[], name: string): number {
	let at = -1;
	for (let i = entries.length - 1; i >= 0; i--) {
		if (entries[i]![0].toLowerCase() === name) {
			entries.splice(i, 1);
			at = i;
		}
	}
	return at;
}

/** The position just after the key `name`, or -1 when it isn't there. */
function after(entries: FrontmatterEntry[], name: string): number {
	const at = entries.findIndex(([key]) => key.toLowerCase() === name);
	return at === -1 ? -1 : at + 1;
}

/**
 * Puts the OKF keys into a note's frontmatter, in the order the vault's
 * migrated notes use: `type` first; `description` in place of an existing
 * `description`, else after `type`; `created` where the template put it,
 * else after `description` or `type`; `generated` right after `created`;
 * `resource` right after `source`, else after `generated`. Other keys keep
 * their order. A `description` is never written empty.
 */
export function applyOkfFields(frontmatter: Record<string, unknown>, fields: OkfFields): FrontmatterEntry[] {
	const entries: FrontmatterEntry[] = Object.entries(frontmatter);
	take(entries, 'type');
	take(entries, 'generated');
	take(entries, 'resource');
	entries.unshift(['type', fields.type]);

	const description = take(entries, 'description');
	if (fields.description !== undefined && fields.description.trim() !== '') {
		entries.splice(description === -1 ? 1 : description, 0, ['description', fields.description]);
	}

	const created = take(entries, 'created');
	const createdAt = created !== -1 ? created : Math.max(after(entries, 'description'), 1);
	entries.splice(createdAt, 0, ['created', fields.created]);
	entries.splice(createdAt + 1, 0, ['generated', { by: GENERATED_BY, at: fields.generatedAt }]);

	if (fields.resource !== undefined) {
		const source = after(entries, 'source');
		entries.splice(source !== -1 ? source : after(entries, 'generated'), 0, ['resource', fields.resource]);
	}
	return entries;
}

/** Words YAML would read as something other than text. */
const YAML_WORDS = /^(?:true|false|yes|no|on|off|y|n|null|~)$/iu;

/**
 * Writes a string as a YAML scalar: plain when YAML reads it back as the
 * same text, otherwise in JSON's double quotes, which YAML reads the same
 * way. Anything doubtful is quoted, since quoting is always safe.
 */
export function yamlScalar(text: string): string {
	const plain =
		text !== '' &&
		text === text.trim() &&
		!/[\n\r]/u.test(text) &&
		/^[\p{L}\p{N}(]/u.test(text) &&
		!text.includes(': ') &&
		!text.endsWith(':') &&
		!text.includes(' #') &&
		!YAML_WORDS.test(text) &&
		// A number, date or time would be read as one.
		!/^[\d.+\-:_ eETZ]*$/u.test(text);
	return plain ? text : JSON.stringify(text);
}

/**
 * Writes OKF frontmatter one key at a time. `description`, `created` and
 * `generated` are written by hand, so their quoting is exact and a long
 * description is never folded; every other key goes through `stringify`
 * (Obsidian's `stringifyYaml`), as it does with OKF fields off.
 */
export function okfFrontmatter(entries: readonly FrontmatterEntry[], stringify: StringifyYaml): string {
	return entries
		.map(([name, value]) => {
			if (name === 'description' && typeof value === 'string') return `description: ${yamlScalar(value)}\n`;
			// The datetime is written plain, as the vault's migrated notes have it.
			if (name === 'created' && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/u.test(value)) return `created: ${value}\n`;
			if (name === 'generated' && value !== null && typeof value === 'object' && 'at' in value) {
				// Quoted, so a YAML reader keeps the timestamp as text with its offset.
				return `generated:\n  by: ${GENERATED_BY}\n  at: ${JSON.stringify(String(value.at))}\n`;
			}
			const yaml = stringify({ [name]: value });
			return yaml.endsWith('\n') ? yaml : `${yaml}\n`;
		})
		.join('');
}
