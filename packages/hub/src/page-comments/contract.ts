/**
 * A person's comments on parts of a page (VAN-5068): the shapes the hub and
 * the app share. A comment points at one part of a page with an anchor: a
 * passage of text, diagram boxes, a diagram's line, or a region of a slide. Drafts are the
 * person's own and wait until Send hands every draft on a page to Sprout as
 * one batch; Sprout then writes each comment's result into the batch. The
 * app imports this file, so it imports nothing.
 */

/** A passage of text: the words, where they sat in the part's rendered text, and a few words around them to find them again. */
export interface PassageAnchor {
  readonly kind: 'passage';
  readonly text: string;
  readonly start: number;
  readonly end: number;
  readonly prefix: string;
  readonly suffix: string;
}

/** Boxes or a group of a diagram's view, by their ids, with the names they showed. */
export interface BoxAnchor {
  readonly kind: 'box';
  readonly view: string;
  readonly ids: readonly string[];
  readonly names: readonly string[];
}

/** A line of a diagram's view: its id, the names of the boxes it joins as they showed, and the words on it. */
export interface LineAnchor {
  readonly kind: 'line';
  readonly view: string;
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly label: string;
}

/** A rectangle, as fractions of what it sits on. */
export interface Region {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** One part of a slide a person picked: its name, as its heading or its words say it, and where it sits. */
export interface SlidePart {
  readonly name: string;
  readonly region: Region;
}

/** The most parts of a slide one comment points at. */
export const PARTS_PER_COMMENT = 24;

/** A place on a deck's slide: the whole of it, the parts picked, or an area with none; the region that holds them all, as fractions of the slide; and the words drawn inside it. */
export interface SlideAnchor {
  readonly kind: 'slide';
  readonly view: string;
  /** Its place in the deck when it was picked, from 0. */
  readonly slide: number;
  /** Its own id, which stays its own when slides are added, moved, or taken out. */
  readonly id?: string | undefined;
  /** The ids of the slides on either side of it then, none at an end: they find a slide whose new title gave it a new id. */
  readonly beside?: { readonly before?: string | undefined; readonly after?: string | undefined } | undefined;
  /** The slide itself, not something on it. */
  readonly whole?: true | undefined;
  readonly region: Region;
  readonly words: string;
  /** The slide's own title. */
  readonly title?: string | undefined;
  readonly parts?: readonly SlidePart[] | undefined;
}

/** A picture on a finished sprint's review (VAN-3211), or a part of it, as fractions: the item and file that hold it, and the screen it is of. */
export interface PictureAnchor {
  readonly kind: 'picture';
  readonly item: string;
  readonly file: string;
  readonly screen: string;
  readonly region?: Region | undefined;
  /** The mismatch it asks to have fixed, by the check's id for it. */
  readonly finding?: string | undefined;
}

/** An epic a sprint finished work of, as its review draws it. */
export interface EpicAnchor {
  readonly kind: 'epic';
  readonly key: string;
  readonly title: string;
  /** Only in comments from before a piece of work had an anchor of its own: it is work that is part of no epic. */
  readonly alone?: true | undefined;
}

/** One piece of work on a sprint's review. */
export interface WorkAnchor {
  readonly kind: 'work';
  readonly key: string;
  readonly title: string;
}

/** The whole sprint a review is of. */
export interface SprintAnchor {
  readonly kind: 'sprint';
  readonly key: string;
  readonly title: string;
}

/** What a comment on a sprint's review points at (VAN-3211). */
export type ReviewAnchor = PictureAnchor | EpicAnchor | WorkAnchor | SprintAnchor;
export type PartAnchor = PassageAnchor | BoxAnchor | LineAnchor | SlideAnchor | ReviewAnchor;

export const onReview = (a: PartAnchor): a is ReviewAnchor => a.kind === 'picture' || a.kind === 'epic' || a.kind === 'work' || a.kind === 'sprint';

/** A picture on a comment, kept in the person's own store by its bytes' hash. */
export interface CommentPicture {
  readonly id: string;
  readonly name: string;
  readonly mimeType: string;
  readonly size: number;
}

/** What a comment says, and where: the page it sits on, its thing's address, and the part. */
export interface CommentDraft {
  readonly page: string;
  readonly title: string;
  readonly address?: string | undefined;
  readonly anchor: PartAnchor;
  readonly body: string;
  readonly pictures: readonly CommentPicture[];
  /** Keep it as a rule of the program's standard: only on a sprint's review. */
  readonly rule?: true | undefined;
}

export interface PageComment extends CommentDraft {
  readonly id: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** What came of a sent comment: open until Sprout says. */
export const RESULTS = ['open', 'changed', 'answered', 'needs-you'] as const;
export type Result = (typeof RESULTS)[number];

/** One piece of work a comment became, or would: its item once filed, and where it stands, in words. */
export interface CommentItem {
  readonly key?: string;
  readonly title: string;
  readonly url?: string;
  readonly state: string;
}

/** The work a comment became, read from its items (VAN-5068): its result is theirs, and nobody writes it. */
export interface CommentWork {
  readonly items: readonly CommentItem[];
  /** Nothing is filed yet: Start files and starts it. */
  readonly offered?: true;
  /** What the comment says of it all: `Queued`, `Building, 2 of 5 shipped`. */
  readonly says: string;
  /** A line under that: what its person is asked, or why it began. */
  readonly note?: string;
  /** Where the person makes the move it waits on. */
  readonly act?: { readonly label: string; readonly href: string };
}

/** One piece of work a comment's answer needs built, kept until its person says Start: its title, what done looks like, the list and agent template it goes to, and what in the same offer it waits on, by place from 1. */
export interface OfferedWork {
  readonly title: string;
  readonly done: readonly string[];
  readonly kind?: string;
  readonly template?: string;
  readonly about?: string;
  readonly after?: readonly number[];
}

export interface SentComment extends PageComment {
  readonly n: number;
  readonly result: Result;
  readonly answer?: string;
  readonly offers?: readonly OfferedWork[];
  readonly work?: CommentWork;
}

/** A page's drafts as they were sent, with what came of each. */
export interface SentBatch {
  readonly id: string;
  readonly page: string;
  readonly title: string;
  readonly note?: string;
  /** The conversation that took it; none for a review's, whose comments each became work. */
  readonly conversationId?: string;
  readonly sentAt: string;
  readonly comments: readonly SentComment[];
}

/** One comment with the page it is on, as another page shows it: the work item it became. */
export interface CommentShown {
  readonly batch: string;
  readonly page: string;
  readonly title: string;
  readonly comment: SentComment;
}

/** One page that holds drafts not sent. */
export interface DraftPage {
  readonly page: string;
  readonly title: string;
  readonly count: number;
  readonly updatedAt: string;
}

/** A page's own layer: the drafts on it, and the batches sent from it lately. */
export interface CommentLayer {
  readonly drafts: readonly PageComment[];
  readonly sent: readonly SentBatch[];
}

export const COMMENTS_API = '/api/v1/me/comments';
export const COMMENT_MAX_LENGTH = 8_000;
export const COMMENTS_PER_BATCH = 50;
export const PICTURES_PER_BATCH = 10;
export const PICTURES_PER_COMMENT = 4;
export const NOTE_MAX_LENGTH = 2_000;
/** A comment's id, made by the app so a save is the same however often it is sent. */
export const COMMENT_ID = /^[A-Za-z0-9_-]{8,64}$/;
/** Where a sent batch is read and its results written: `comments/<batch>`. */
export const COMMENTS_ROOT = 'comments';

/** Several names as one: up to three, then how many more. */
const joined = (names: readonly string[]): string => `${names.slice(0, 3).join(' and ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`;

/** A place on a slide by name: its parts, or an area of it. */
export const slidePartName = (a: SlideAnchor): string => (a.whole ? 'The whole slide' : a.parts?.length ? joined(a.parts.map((x) => x.name)) : 'An area of the slide');

/** Where a comment's slide is among a deck's slides now, from 0; undefined when it was taken out. */
export function slideNow(a: Pick<SlideAnchor, 'slide' | 'id' | 'beside' | 'title'>, slides: readonly { readonly id: string; readonly title: string }[]): number | undefined {
  // A comment that keeps no id finds its slide by title, the nearest when several share it; with none left, by its place.
  if (a.id === undefined) {
    const named = slides.flatMap((s, i) => (a.title && s.title.replace(/\s+/g, ' ').trim().slice(0, 300) === a.title ? [i] : []));
    return named.sort((x, y) => Math.abs(x - a.slide) - Math.abs(y - a.slide))[0] ?? (a.slide < slides.length ? a.slide : undefined);
  }
  const ids = slides.map((s) => s.id);
  const at = ids.indexOf(a.id);
  if (at >= 0) return at;
  // A slide with a new id still stands between the same two; where those two now touch, it is gone.
  const { before, after } = a.beside ?? {};
  const left = before === undefined ? -1 : ids.indexOf(before), right = after === undefined ? ids.length : ids.indexOf(after);
  if (before === undefined || left >= 0) return left + 1 < ids.length && ids[left + 1] !== after ? left + 1 : undefined;
  return right > 0 && ids[right - 1] !== before ? right - 1 : undefined;
}

/** What a part reads as in a list: the words, or the boxes, or the slide. */
export function anchorLabel(a: PartAnchor): string {
  if (a.kind === 'passage') return a.text;
  if (a.kind === 'box') return joined(a.names.length ? a.names : a.ids);
  if (a.kind === 'line') return `${a.from} to ${a.to}`;
  if (a.kind === 'picture') return a.region ? `${a.screen}, a part of the picture` : a.screen;
  if (a.kind === 'epic') return a.alone ? a.title : `Epic: ${a.title}`;
  if (a.kind === 'work') return a.title;
  if (a.kind === 'sprint') return 'The whole sprint';
  return `Slide ${a.slide + 1}: ${slidePartName(a)}`;
}

/** What came of a comment, in a word or two. */
export const RESULT_SAYS: Readonly<Record<Result, string>> = { open: 'With Sprout', changed: 'Done', answered: 'Answered', 'needs-you': 'Needs you' };
export const resultSays = (c: Pick<SentComment, 'result' | 'work'>): string => c.work?.says ?? RESULT_SAYS[c.result];

/** How many of a batch's comments stand where, in the words its header says: `2 done, 1 answered, 1 needs you`. */
export function batchTally(comments: readonly SentComment[]): string {
  const at = (c: SentComment): string => (c.result === 'open' && c.work ? (c.work.says === 'Queued' ? 'queued' : 'building') : { open: 'with Sprout', changed: 'done', answered: 'answered', 'needs-you': 'needs you' }[c.result]);
  const n = new Map<string, number>();
  for (const c of comments) n.set(at(c), (n.get(at(c)) ?? 0) + 1);
  return ['done', 'answered', 'queued', 'building', 'with Sprout', 'needs you'].flatMap((w) => (n.has(w) ? [`${n.get(w)} ${w === 'needs you' && n.get(w)! > 1 ? 'need you' : w}`] : [])).join(', ');
}

/** A comment by its number, as Sprout cites it in a reply: `[2](comments/cb_x#2)`. */
export const COMMENT_LINK = /^comments\/(cb_[A-Za-z0-9_-]+)#(\d+)$/;

/** A message that carries comments, as its first line and its last say it: the thing they are on, how many, and the batch that keeps them. */
export interface CommentsRef {
  readonly batch: string;
  readonly title: string;
  readonly page: string;
  readonly count: number;
}

export const commentsTitle = (n: number, title: string): string => `${n === 1 ? 'A comment' : `${n} comments`} on ${title}`;
const HEAD = /^(A comment|\d+ comments) on \[([^\]]*)\]\((\/[^)\s]*)\)/;
const TAIL = /^Each comment's result is kept at `comments\/(cb_[A-Za-z0-9_-]+)`/gm;

/** The comments a message carries, read from its words; none for a message a person typed. The text is written for Sprout, so the chat draws the comments themselves from their batch. */
export function commentsIn(text: string): CommentsRef | undefined {
  const head = HEAD.exec(text);
  const batch = head ? [...text.matchAll(TAIL)].at(-1)?.[1] : undefined;
  return head && batch ? { batch, title: head[2]!, page: head[3]!, count: Number.parseInt(head[1]!, 10) || 1 } : undefined;
}

/** A message's words as a person reads them: comments by their title, never the text Sprout reads. */
export function personWords(text: string): string {
  const c = commentsIn(text);
  return c ? commentsTitle(c.count, c.title) : text;
}
