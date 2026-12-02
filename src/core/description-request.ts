import type { ChatRequest, ChatResult } from './chat';
import { stripReasoning } from './reasoning';

/**
 * The OKF description request (Q80). It runs after the main request, since
 * the description is of the new note, not the source, and asks for one
 * short line. The plugin checks the line against the vault's rules and
 * leaves the key out rather than write a line that breaks them: an absent
 * `description` gets filled later by the vault's describer, while any
 * existing one, even a poor one, is treated as the owner's.
 */

/** The most words a description may have. */
export const MAX_DESCRIPTION_WORDS = 25;

const SYSTEM_PROMPT = [
	'You write the one-line description of an Obsidian note.',
	`Respond with the description only: a single line of at most ${MAX_DESCRIPTION_WORDS} words, with no quotes around it and no label.`,
	'Describe what the note says, starting with what it does, as in "Explains…", "Compares…" or "Lists…".',
	'Never start with "This note", "This page", "This article", "A summary of" or "Summary of".',
	'Don\'t use "my", "our" or "the user\'s".',
	'Don\'t remark that the note is empty, short or a placeholder.',
].join('\n');

/** Builds the description request from the new note's title and body. */
export function buildDescriptionRequest(input: { title: string; body: string }): ChatRequest {
	return { system: SYSTEM_PROMPT, user: `The note, "${input.title}":\n\n${input.body}` };
}

/** Openings the vault's rules forbid: they describe the note instead of its content. */
const FORBIDDEN_OPENING = /^(?:this\s+(?:note|page|article|document|summary|text)\b|(?:a\s+)?summary\s+of\b)/iu;
/** First-person and user references the vault's rules forbid. */
const FORBIDDEN_WORDS = /\b(?:my|our|the\s+user['’]s)\b/iu;
/** Remarks about the content being missing rather than a description of it. */
const PLACEHOLDER_REMARK = /\b(?:is|was|appears|seems)\s+(?:to\s+be\s+)?(?:empty|blank)\b|\bplaceholder\b|\b(?:no|without)\s+(?:actual\s+)?(?:content|text)\b/iu;

/**
 * Reads the description from the model's answer: the first non-empty line,
 * without reasoning, a `Description:` label, list markers or wrapping
 * quotes. Returns undefined when the line breaks a rule, since a trimmed
 * or reworded line would no longer be the model's description.
 */
export function parseDescription(raw: string): string | undefined {
	const line = stripReasoning(raw)
		.split('\n')
		.map((l) => l.trim())
		.find((l) => l !== '');
	if (line === undefined) return undefined;
	let text = line
		.replace(/^(?:[-*•]\s+)/u, '')
		// "Description:", bold or not: **Description:** or **Description**:
		.replace(/^\**\s*description\s*\**\s*:\s*\**\s*/iu, '')
		.trim();
	// Strip one layer of wrapping quotes, straight or curly.
	const quoted = /^(["'“‘`])(.*)(["'”’`])$/u.exec(text);
	if (quoted) text = quoted[2]!.trim();
	if (text === '') return undefined;
	// A heading means the model wrote a note instead of describing one.
	if (/^#{1,6}(?:\s|$)/u.test(text)) return undefined;
	if (text.split(/\s+/u).length > MAX_DESCRIPTION_WORDS) return undefined;
	if (FORBIDDEN_OPENING.test(text) || FORBIDDEN_WORDS.test(text) || PLACEHOLDER_REMARK.test(text)) return undefined;
	return text;
}

/** The outcome of the description request: a description, or a notice saying why there's none. */
export interface DescriptionResult {
	description?: string;
	notice?: string;
}

/**
 * Sends the description request. A failure or an unusable line never fails
 * the run: the note is written without a `description`, and the preview's
 * warnings say why.
 */
export async function requestDescription(
	complete: (request: ChatRequest, options: { json: boolean }) => Promise<ChatResult>,
	request: ChatRequest,
): Promise<DescriptionResult> {
	try {
		const result = await complete(request, { json: false });
		const description = parseDescription(result.text);
		if (description !== undefined) return { description };
		if (result.truncated && stripReasoning(result.text).trim() === '') {
			return { notice: 'The description request used the engine\'s whole output limit before answering, so the note has no description. Raise the engine\'s maximum output tokens, or leave it empty to use the model\'s own limit.' };
		}
		return { notice: 'The model\'s description didn\'t follow the rules for one, so the note has no description.' };
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		return { notice: `The description request failed, so the note has no description. ${reason}` };
	}
}
