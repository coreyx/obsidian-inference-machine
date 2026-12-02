import type { App } from 'obsidian';
import { typeName } from '../core/okf';

/**
 * Counts the OKF types the vault's notes already use, for the type fields'
 * suggestions (Q79). Read from Obsidian's metadata cache each time a list
 * opens rather than kept up to date: it's one pass over cached data, and
 * type fields are opened far less often than notes change. Placeholder,
 * empty and list values aren't types, so they're left out (`typeName`).
 */
export function vaultTypeCounts(app: App): Map<string, number> {
	const counts = new Map<string, number>();
	for (const file of app.vault.getMarkdownFiles()) {
		const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
		if (!frontmatter) continue;
		const key = Object.keys(frontmatter).find((k) => k.toLowerCase() === 'type');
		const name = key === undefined ? undefined : typeName(frontmatter[key]);
		if (name !== undefined) counts.set(name, (counts.get(name) ?? 0) + 1);
	}
	return counts;
}
