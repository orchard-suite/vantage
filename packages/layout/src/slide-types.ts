/**
 * What a slide says and what it is placed as (VAN-3033): the content the
 * deck parser reads, the items a placed slide holds, the frame and parts a
 * style puts on it, and what a slide that does not fit is told.
 */
import type { FontMetrics, FontWeight, WrappedText } from './text/measure.ts';

export const SLIDE_LAYOUTS = ['cover', 'section', 'statement', 'bullets', 'columns', 'view', 'picture', 'stats', 'chart', 'table', 'quote', 'drawn'] as const;
export type SlideLayoutName = (typeof SLIDE_LAYOUTS)[number];

export interface SlideBullet {
  readonly text: string;
  /** 0 for a top bullet, 1 for one under it. */
  readonly level: 0 | 1;
  /** Its number in a numbered list; absent for a bullet. */
  readonly number?: number;
}

export interface SlideColumn {
  readonly heading: string;
  readonly paragraphs: readonly string[];
  readonly bullets: readonly SlideBullet[];
}

export interface SlideFigure {
  /** A view of the document, or a picture file or web address. */
  readonly kind: 'view' | 'picture';
  readonly ref: string;
  readonly alt: string;
}

export interface SlideStat {
  readonly value: string;
  readonly label: string;
}

export interface SlideTable {
  readonly header: readonly string[];
  readonly rows: readonly (readonly string[])[];
}

/** A chart a slide draws (VAN-3035): bars, one slot a label, or a trend, a line a series along the labels. */
export interface SlideChart {
  readonly type: 'bars' | 'trend';
  readonly title?: string;
  readonly labels: readonly string[];
  readonly series: readonly { readonly name: string; readonly values: readonly (number | null)[] }[];
  /** How each number is said: a unit after it, and its places. */
  readonly unit?: string;
  readonly decimals?: number;
}

/** Where a bound block's rows came from and when, said under the body so a reader knows how old the numbers are (VAN-3035). */
export interface SlideSource {
  readonly said: string;
  /** The source did not answer, and these are the last rows it gave. */
  readonly stale: boolean;
}

/** What one slide says, as the parser read it from its `##` section. */
export interface SlideContent {
  readonly id: string;
  readonly title: string;
  /** The line of the slide's heading in the deck's Markdown, counting from 1. */
  readonly line: number;
  readonly layout: SlideLayoutName;
  /** Whether the author named the layout; otherwise it was inferred from what the slide holds. */
  readonly named: boolean;
  readonly paragraphs: readonly string[];
  readonly bullets: readonly SlideBullet[];
  readonly columns: readonly SlideColumn[];
  readonly figure?: SlideFigure;
  readonly stats: readonly SlideStat[];
  readonly chart?: SlideChart;
  readonly table?: SlideTable;
  readonly quote?: string;
  /** A `>` line on a slide with other content: a box under the body. */
  readonly callout?: string;
  readonly notes?: string;
  readonly source?: SlideSource;
}

/** What a piece of text is to an editor such as PowerPoint: the slide's title, a bullet at its level, the number before a numbered one (which an editor draws itself), or the frame; other text has no role. */
export type SlideTextRole = 'title' | 'bullet' | 'sub-bullet' | 'marker' | 'footer';

/** Which tone a piece of text is drawn in: the slide's ink, its muted ink, its accent, or the ink of the band or the callout it sits on. */
export type SlideTone = 'ink' | 'muted' | 'accent' | 'band' | 'callout';

/** A part a style draws behind or beside the words (VANW-2088): the band behind a title, the rule under it, a card, a callout and its bar. */
export type SlidePanelRole = 'band' | 'rule' | 'card' | 'callout' | 'bar';

export type SlideItem =
  | { readonly kind: 'text'; readonly x: number; readonly y: number; readonly text: WrappedText; readonly size: number; readonly weight: FontWeight; readonly tone: SlideTone; readonly anchor: 'start' | 'middle' | 'end'; readonly role?: SlideTextRole; readonly number?: number }
  | { readonly kind: 'figure'; readonly figure: SlideFigure; readonly x: number; readonly y: number; readonly w: number; readonly h: number }
  | { readonly kind: 'rule'; readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly tone: SlideTone }
  | { readonly kind: 'dot'; readonly x: number; readonly y: number; readonly r: number; readonly tone: SlideTone }
  | { readonly kind: 'cell'; readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly head: boolean }
  | { readonly kind: 'logo'; readonly x: number; readonly y: number; readonly w: number; readonly h: number }
  /** A part painted in its role's colors, its corners rounded by `radius`. */
  | { readonly kind: 'panel'; readonly role: SlidePanelRole; readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly radius: number }
  /** The style's cover picture, filling its box and cut to it. */
  | { readonly kind: 'art'; readonly x: number; readonly y: number; readonly w: number; readonly h: number }
  /** A chart's bar, or a legend's swatch, in its series' tone. */
  | { readonly kind: 'bar'; readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly tone: SlideTone }
  /** A trend's line through its points. */
  | { readonly kind: 'line'; readonly points: readonly { readonly x: number; readonly y: number }[]; readonly tone: SlideTone };

/** The frame a style puts on every slide (VAN-3034); the house frame is the deck's title and the slide's number. */
export interface SlideChrome {
  /** The words at the bottom left; empty hides them. */
  readonly footer: string;
  readonly number: boolean;
  /** A line every slide carries, such as a confidentiality notice. */
  readonly line?: string;
  readonly logo?: { readonly w: number; readonly h: number; readonly place: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'; readonly cover: boolean };
  /** The parts the style draws; each absent part is not drawn, and a callout takes the house shape. */
  readonly parts?: SlideParts;
}

/** Where a style's parts go and how big they are; their colors are the theme's (VANW-2088). */
export interface SlideParts {
  readonly band?: true;
  readonly rule?: { readonly w: number; readonly h: number };
  readonly card?: { readonly radius: number };
  readonly callout?: { readonly radius: number };
  readonly cover?: { readonly picture?: { readonly place: 'right' | 'full' } };
}

/** A slide that does not fit its layout: too much text for its room, more of something than the layout holds, or the wrong content for a named layout. */
export interface SlideProblem {
  readonly code: 'slide-overflow' | 'slide-crowded' | 'slide-layout';
  readonly message: string;
  /** About how many words to cut for the text to fit, when the problem is overflow. */
  readonly cut?: number;
}

export interface SlideFrame {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly items: readonly SlideItem[];
  readonly problems: readonly SlideProblem[];
}

/** What a slide is placed with: its number in the deck, the deck's title for the footer, and the drawn size of each figure it embeds. */
export interface SlideContext {
  readonly number: number;
  readonly deckTitle: string;
  /** The drawn width and height of a view or picture, to keep its shape; undefined fills the room. */
  readonly figureSize: (figure: SlideFigure) => { readonly w: number; readonly h: number } | undefined;
  /** The face text is measured in; the house face when absent. */
  readonly fonts?: FontMetrics;
  /** The style's frame; the house frame when absent. */
  readonly chrome?: SlideChrome;
}

/** A part of the slide placed on it. */
export interface Region {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}
