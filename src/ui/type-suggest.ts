import { AbstractInputSuggest, type App } from 'obsidian';
import { rankTypes } from '../core/okf';
import { vaultTypeCounts } from '../obsidian/type-index';

/**
 * Suggests OKF types while typing in a type field (Q79): the types the
 * vault's notes already use, most used first, plus the user's suggested
 * types, filtered by what's typed. Any other value can still be typed.
 */
export class TypeSuggest extends AbstractInputSuggest<string> {
	/**
	 * @param suggested The global "Suggested types", read each time so a change in settings shows at once.
	 * @param onPick Called with the chosen type, as if it had been typed.
	 */
	constructor(
		app: App,
		private readonly input: HTMLInputElement,
		private readonly suggested: () => readonly string[],
		private readonly onPick: (type: string) => void,
	) {
		super(app, input);
	}

	protected getSuggestions(query: string): string[] {
		return rankTypes(vaultTypeCounts(this.app), this.suggested(), query).slice(0, 50);
	}

	renderSuggestion(type: string, el: HTMLElement): void {
		el.setText(type);
	}

	selectSuggestion(type: string): void {
		this.input.value = type;
		this.onPick(type);
		this.close();
	}
}
