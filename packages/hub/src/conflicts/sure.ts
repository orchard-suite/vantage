/**
 * How sure an agent is of a conflict's fix (conflicts/records.ts
 * CONFIDENCE), as words and as the steps of its meter. Pure, so the
 * conflict page and the Desk in the browser say the same.
 */
export type Sure = 'sure' | 'leaning' | 'split';

export const SURE_WORDS: Record<Sure, string> = { sure: 'Very sure', leaning: 'Fairly sure', split: 'Unsure' };

/** How many of the meter's three steps light. */
export const SURE_STEPS: Record<Sure, number> = { split: 1, leaning: 2, sure: 3 };
