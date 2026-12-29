/** What a person may say of one of Sprout's answers, as the chat asks it and the admin's pages count it (VAN-5021 point 19). */
export const RATED_WHY = ['wrong', 'unfinished', 'long', 'tool', 'other'] as const;
export type RatedWhy = (typeof RATED_WHY)[number];
export const RATED_WORDS: Readonly<Record<RatedWhy, string>> = { wrong: 'Wrong fact', unfinished: 'Did not finish', long: 'Too long', tool: 'Used the wrong tool', other: 'Something else' };
export const RATED_NOTE_MAX = 600;

export interface Rated {
  readonly up: boolean;
  readonly why?: RatedWhy;
  readonly note?: string;
}
/** What the person said of a conversation's answers, by turn. */
export type Ratings = Readonly<Record<string, Rated>>;
