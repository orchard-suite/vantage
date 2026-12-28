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

/** A region of a deck's slide, as fractions of the slide, with the words drawn inside it. */
export interface SlideAnchor {
  readonly kind: 'slide';
  readonly view: string;
  readonly slide: number;
  readonly region: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  readonly words: string;
}

/** A picture on a finished sprint's review (VAN-3211), or a part of it, as fractions: the item and file that hold it, and the screen it is of. */
export interface PictureAnchor {
  readonly kind: 'picture';
  readonly item: string;
  readonly file: string;
  readonly screen: string;
  readonly region?: { readonly x: number; readonly y: number; readonly w: number; readonly h: number } | undefined;
  /** The mismatch it asks to have fixed, by the check's id for it. */
  readonly finding?: string | undefined;
}

/** A finished epic on a sprint's review, or work that is part of none. */
export interface EpicAnchor {
  readonly kind: 'epic';
  readonly key: string;
  readonly title: string;
  /** It is work that is part of no epic. */
  readonly alone?: true | undefined;
}

export type PartAnchor = PassageAnchor | BoxAnchor | LineAnchor | SlideAnchor | PictureAnchor | EpicAnchor;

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
}

export interface PageComment extends CommentDraft {
  readonly id: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** What came of a sent comment: open until Sprout says. */
export const RESULTS = ['open', 'changed', 'answered', 'needs-you'] as const;
export type Result = (typeof RESULTS)[number];

export interface SentComment extends PageComment {
  readonly n: number;
  readonly result: Result;
  readonly answer?: string;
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

/** What a part reads as in a list: the words, or the boxes, or the slide. */
export function anchorLabel(a: PartAnchor): string {
  if (a.kind === 'passage') return a.text;
  if (a.kind === 'box') return a.names.join(', ') || a.ids.join(', ');
  if (a.kind === 'line') return `The line from ${a.from} to ${a.to}${a.label ? `: ${a.label}` : ''}`;
  if (a.kind === 'picture') return a.region ? `${a.screen}, a part of the picture` : a.screen;
  if (a.kind === 'epic') return a.alone ? a.title : `Epic: ${a.title}`;
  return `Slide ${a.slide + 1}${a.words ? `: ${a.words}` : ''}`;
}
