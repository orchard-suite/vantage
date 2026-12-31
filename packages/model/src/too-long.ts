/**
 * The one wording for text refused as too long: it names how long the text
 * was, so whoever wrote it can cut it to fit in one try.
 */

/** "this title is 95 characters; a title is 1 to 80 characters ...": the length, then the rule. */
export function tooLong(noun: string, length: number, rule: string): string {
  return `this ${noun} is ${length} characters; ${rule}`;
}

/** A schema's error for a string past its max, in the same words: `z.string().max(80, tooLongError('title', rule))`. */
export function tooLongError(noun: string, rule: string): { error: (issue: { input?: unknown }) => string } {
  return { error: (issue) => (typeof issue.input === 'string' ? tooLong(noun, issue.input.length, rule) : rule) };
}

/** The longest title an agent or the hub writes to an item: one plain sentence a person reads at a glance (VAN-0010), with room to say it in whole words. */
export const WRITTEN_TITLE_MAX = 100;

/** What a written title is, as a refusal says it. */
export const WRITTEN_TITLE_RULE = `a title is 1 to ${WRITTEN_TITLE_MAX} characters: one plain sentence that says what the first line of the body says; the detail goes in the body (guide#writing-for-a-person)`;

/** The longest caption a file on an item carries: a sentence or two under a small picture. */
export const CAPTION_MAX = 240;

/** The longest run summary and handoff note, a few plain sentences a person reads on the Desk (VAN-0010); a longer account is a file on the item. */
export const RUN_TEXT_MAX = 400;

/** What a run summary and a handoff note are, as a refusal says it. */
export const RUN_TEXT_RULE = `a run summary and a handoff note are at most ${RUN_TEXT_MAX} characters each; in plain words; attach a longer account as a file (guide#writing-for-a-person)`;
