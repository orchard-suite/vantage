/** A rating's event and its words, with nothing of the hub's, so the page can read them too. */

/** The ratings, by what each means in words: the first is 1. */
export const STARS = ['Badly', 'Not well', 'It was fine', 'Well', 'Very well'] as const;
export const COMMENT_MAX = 2_000;

/** One person's rating of the answer to one question. */
export interface RatedEvent {
  readonly type: 'rated';
  readonly asked: string;
  readonly stars: number;
  readonly text?: string;
}

/** Ratings in words: how many were asked, how many answered, and what each gave. Never an average, which hides how few there are. */
export function ratingsText(asked: number, stars: readonly number[]): string {
  const gave = [5, 4, 3, 2, 1].flatMap((n) => {
    const k = stars.filter((x) => x === n).length;
    return k ? [`${k} gave ${n}`] : [];
  });
  return `${stars.length} of ${asked} asked for a rating gave one${gave.length ? ` (${gave.join(', ')})` : ''}`;
}
