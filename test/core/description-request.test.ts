import { describe, expect, it, vi } from 'vitest';
import type { ChatResult } from '../../src/core/chat';
import { buildDescriptionRequest, parseDescription, requestDescription } from '../../src/core/description-request';

function answer(text: string, truncated = false): ChatResult {
	return { text, truncated, streamed: false };
}

describe('buildDescriptionRequest', () => {
	it('sends the new note and states the rules', () => {
		const request = buildDescriptionRequest({ title: 'Example - Summary', body: '## Summary\n\nText' });
		expect(request.user).toBe('The note, "Example - Summary":\n\n## Summary\n\nText');
		expect(request.system).toContain('at most 25 words');
		expect(request.system).toContain('"Explains…"');
	});
});

describe('parseDescription', () => {
	it('takes the first line, without a label, a list marker or wrapping quotes', () => {
		expect(parseDescription('Explains how example studios speed up modeling.')).toBe('Explains how example studios speed up modeling.');
		expect(parseDescription('\n\nDescription: "Compares two tools."\nMore text')).toBe('Compares two tools.');
		expect(parseDescription('- “Lists the steps.”')).toBe('Lists the steps.');
		expect(parseDescription('<think>working</think>\n**Description:** Outlines a plan.')).toBe('Outlines a plan.');
	});

	it('leaves out a line that breaks the rules', () => {
		for (const text of [
			'',
			'   ',
			'This note explains modeling.',
			'This article compares tools.',
			'A summary of a talk on modeling.',
			'Summary of the talk.',
			'Explains my approach to modeling.',
			'Compares our tools.',
			'Lists the user\'s tasks.',
			'The note is empty.',
			'Placeholder for a future summary.',
			'## Summary\nThe team ships next week.',
			'Explains '.repeat(26).trim(),
		]) {
			expect(parseDescription(text)).toBeUndefined();
		}
	});

	it('keeps a line of exactly 25 words, and words that only look like the forbidden ones', () => {
		const line = Array.from({ length: 25 }, () => 'word').join(' ');
		expect(parseDescription(line)).toBe(line);
		expect(parseDescription('Explains mythology and blank verse in older poems.')).toBe('Explains mythology and blank verse in older poems.');
	});
});

describe('requestDescription', () => {
	const request = buildDescriptionRequest({ title: 'T', body: 'B' });

	it('returns the description', async () => {
		const complete = vi.fn(async () => answer('Explains the topic.'));
		expect(await requestDescription(complete, request)).toEqual({ description: 'Explains the topic.' });
		expect(complete).toHaveBeenCalledWith(request, { json: false });
	});

	it('explains a missing description instead of failing', async () => {
		expect(await requestDescription(async () => answer('This note explains it.'), request)).toEqual({
			notice: 'The model\'s description didn\'t follow the rules for one, so the note has no description.',
		});
		expect((await requestDescription(async () => answer('<think>long</think>', true), request)).notice).toMatch(/whole output limit/u);
		expect(
			await requestDescription(async () => {
				throw new Error('Timed out.');
			}, request),
		).toEqual({ notice: 'The description request failed, so the note has no description. Timed out.' });
	});
});
