/**
 * My work's lenses (VAN-5044 point 4): the same work laid out by when, by
 * whose move, or by program. Each person keeps one (`mine.lens`).
 */
export const MINE_LENSES = ['when', 'move', 'program'] as const;
export type MineLens = (typeof MINE_LENSES)[number];

/** Each lens's name on the switch. */
export const LENS_WORD: Readonly<Record<MineLens, string>> = { when: 'When', move: 'Whose move', program: 'Program' };
