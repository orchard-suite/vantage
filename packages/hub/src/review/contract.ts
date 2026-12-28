/**
 * A finished sprint's review (VAN-3211), as the hub answers it and the app
 * draws it: what shipped, screen by screen, with what does not match what
 * was approved first. The app imports this file, so it imports only shapes.
 */

/** A part of a picture, as fractions of it. */
export interface Region {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** A picture on an item: the item that holds it, the file, and where it is served. */
export interface ReviewPicture {
  readonly item: string;
  readonly file: string;
  readonly src: string;
  /** The screen it is of. */
  readonly screen: string;
}

/** A piece of work, as a line of the page names it. */
export interface ReviewWorkRef {
  readonly key: string;
  readonly title: string;
  readonly url: string;
}

/** One screen the sprint changed: how it looks now, and how it looked before, when a picture shows it. */
export interface ReviewScreen {
  readonly name: string;
  readonly item: ReviewWorkRef;
  readonly before?: ReviewPicture;
  readonly after: ReviewPicture;
}

/** A finished epic, or a piece of work that is part of none, with each screen it changed. */
export interface ReviewEpic extends ReviewWorkRef {
  readonly says?: string;
  /** Where its showcase reads. */
  readonly page?: string;
  /** It is part of no epic. */
  readonly alone?: true;
  readonly screens: readonly ReviewScreen[];
}

/** What a finished screen was held against: the drawing its person approved, or a line of its program's standard. */
export type Against = { readonly drawing: ReviewPicture; readonly region?: Region } | { readonly line: string; readonly ref: string; readonly program: string };

/** One place where a finished screen does not match what was approved. */
export interface ReviewFinding {
  readonly id: string;
  readonly says: string;
  readonly item: ReviewWorkRef;
  readonly shipped: ReviewPicture;
  readonly region?: Region;
  readonly against: Against;
}

/** A screen change no picture shows, with why its builder said there is none. */
export interface ReviewUnseen {
  readonly item: ReviewWorkRef;
  readonly why?: string;
}

/** Something said in an earlier review whose work is done: the words, what they were said on, and how it looks now. */
export interface ReviewSaid {
  readonly id: string;
  readonly words: string;
  readonly on?: { readonly picture: ReviewPicture; readonly region?: Region };
  readonly now?: ReviewPicture;
  readonly by: ReviewWorkRef;
}

/** A comment of this review, and the work it became. */
export interface ReviewMade {
  readonly id: string;
  readonly words: string;
  /** Where it was said: the screen, or the epic. */
  readonly place: string;
  /** The epic it was said of, by key, when it was not of a picture. */
  readonly epic?: string;
  readonly on?: { readonly picture: ReviewPicture; readonly region?: Region };
  readonly item: ReviewWorkRef;
}

export interface ReviewPage {
  /** Its page's own layer of comments (VAN-5068), and the space its files sit in. */
  readonly layer: string;
  /** Set once its owner ended it: how, and when, as a sentence reads it. */
  readonly ended?: { readonly how: 'finished' | 'skipped'; readonly by: string; readonly when: string };
  /** The reader answers for the plan, so they comment, finish, and skip. */
  readonly yours?: true;
  /** Who does, when it is not the reader. */
  readonly owner?: string;
  readonly finished: string;
  readonly shipped: number;
  readonly screens: number;
  /** The hub still holds pictures against what was approved. */
  readonly checking?: true;
  /** Screens it tried and could not hold against anything. */
  readonly unchecked?: number;
  readonly findings: readonly ReviewFinding[];
  readonly said: readonly ReviewSaid[];
  readonly epics: readonly ReviewEpic[];
  readonly unseen: readonly ReviewUnseen[];
  /** The plan a comment's work joins: the owner's next draft; none sends it to the backlog. */
  readonly goes?: string;
  readonly made?: { readonly rows: readonly ReviewMade[]; readonly where: string };
}

/** What the Inbox's card shows of a review: its figures, and a few of its screens. */
export interface ReviewCard {
  readonly plan: string;
  readonly finished: string;
  readonly shipped: number;
  readonly screens: number;
  readonly off: number;
  readonly pictures: readonly { readonly name: string; readonly src: string }[];
}

/** What a person's request got them: each piece of work that shipped for it, with its screens before and after. */
export interface AskedGot {
  /** The day the last of it shipped. */
  readonly shipped: string;
  /** The sprint it shipped in, when it was one. */
  readonly plan?: string;
  readonly got: readonly { readonly by: ReviewWorkRef; readonly says?: string; readonly screens: readonly ReviewScreen[] }[];
}

/** What a finish answers: the work each comment became. */
export interface ReviewSent {
  readonly made: readonly { readonly key: string; readonly href: string }[];
  readonly line: string;
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** A review in a line: 7 pieces of work shipped, and 5 screens changed. 2 of them do not match what was approved. */
export function reviewSays(c: Pick<ReviewCard, 'shipped' | 'screens' | 'off'>): string {
  const shipped = `${plural(c.shipped, 'piece')} of work shipped`;
  const screens = c.screens ? `, and ${plural(c.screens, 'screen')} changed.` : '. No picture shows a changed screen.';
  return `${shipped}${screens}${c.off ? ` ${c.off} of them ${c.off === 1 ? 'does' : 'do'} not match what was approved.` : ''}`;
}

/** The same as a row of the Inbox says it. */
export const reviewLine = (c: Pick<ReviewCard, 'shipped' | 'off'>): string => `${c.shipped} shipped${c.off ? `, ${plural(c.off, 'screen')} ${c.off === 1 ? 'does' : 'do'} not match` : ''}`;
