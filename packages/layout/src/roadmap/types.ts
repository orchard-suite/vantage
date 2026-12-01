/**
 * What a roadmap view draws (VAN-3036): a kind's items as the hub answers
 * them for one reader, and the marks each look places. The hub fills the
 * data; the layout places marks; the renderer colors them. Nothing here is
 * read from a document, because a roadmap holds no item.
 */
import type { RoadmapLook, StateClass } from '@vantage/model';
import type { Rect } from '../geometry.ts';

/** One part of an item, as the item's card lists it when opened. */
export interface RoadmapPart {
  readonly key: string;
  readonly title: string;
  readonly class: StateClass;
  readonly stateText: string;
  /** Its item page. */
  readonly url?: string;
}

/** How sure a finished item is, and so where its date comes from (VAN-3079): proof a machine read, a ticket the tracker closed, a person's approval, or a person's word. */
export type EndedBy = 'proof' | 'ticket' | 'approved' | 'attested';

export interface RoadmapItem {
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly stateText: string;
  readonly class: StateClass;
  /** The lane it sits in: its horizon, or its class when the kind has no horizon. */
  readonly lane: string;
  /** Its item page. */
  readonly url?: string;
  /** One line under the title: the question it asks, or the first line of its outcome. */
  readonly note?: string;
  readonly parts: { readonly done: number; readonly total: number };
  /** Its parts, first the open ones, for the card opened in place. */
  readonly partList?: readonly RoadmapPart[];
  /** Keys of the open items it waits on that the reader may see. */
  readonly waitsOn: readonly string[];
  /** The day its newest proof landed. */
  readonly proofAt?: string;
  /** The day it began: its first move into work, or the ticket's opening for an imported item. */
  readonly began?: string;
  /** The day it finished, and how sure that is: proven, a closed ticket, approved, or attested (VAN-3079). */
  readonly ended?: string;
  readonly endedBy?: EndedBy;
  /** Done on a person's word, and the proof it names has not certified it yet (VAN-3079). */
  readonly awaitsProof?: boolean;
  /** Its forecast finish: the median and the 85th percentile days. */
  readonly forecast?: { readonly p50: string; readonly p85: string };
  /** The plan a person set, its start and end, drawn apart from what proof and forecast say. */
  readonly planned?: { readonly start?: string; readonly end?: string };
  /** The day it was promised, when it was. */
  readonly promised?: string;
  /** The agent working it now, in words. */
  readonly run?: string;
  /** It waits for a person to answer a question. */
  readonly asking?: boolean;
  /** Who answers for it, in words. */
  readonly owner?: string;
  /** For a kind that reads a due day: the day, and whether it is overdue or due soon. */
  readonly due?: { readonly date: string; readonly overdue: boolean; readonly soon: boolean };
}

export interface RoadmapMilestone {
  readonly key: string;
  readonly title: string;
  readonly date?: string;
  readonly p50?: string;
  readonly p85?: string;
  readonly atRisk: boolean;
  /** The keys of the chain that sets its finish, first to last. */
  readonly path: readonly string[];
  /** Days each item toward it may slip before the milestone does. */
  readonly slack: Readonly<Record<string, number>>;
  /** The open items that work toward it directly. */
  readonly toward: readonly string[];
}

export interface RoadmapData {
  readonly kind: { readonly prefix: string; readonly name: string };
  /** Whether the reader may put its items in order: writes the kind's workspace, or for a lineup steers its scope. */
  readonly author?: boolean;
  /** The scope whose lineup orders it (VAN-3086): a drag places the item in that lineup, not among its kind. */
  readonly lineup?: string;
  /** Whether the lanes are the kind's horizons, which a person moves an item between; else they are its state classes, which only its proof moves. */
  readonly byHorizon?: boolean;
  /** The lanes in order: the horizon's choices, or the state classes. */
  readonly lanes: readonly { readonly id: string; readonly text: string }[];
  /** Every item the reader may see, in the kind's order: lane, then place, then newest. */
  readonly items: readonly RoadmapItem[];
  /** Today in the estate's time zone. */
  readonly today: string;
  readonly milestone?: RoadmapMilestone;
}

/** The reader's choices: the look, and the cards and shelves opened in place. */
export interface RoadmapOptions {
  readonly look: RoadmapLook;
  readonly open?: ReadonlySet<string>;
}

/** A line of text placed at its baseline, cut to fit. */
export interface Label {
  readonly x: number;
  readonly y: number;
  readonly text: string;
  readonly anchor?: 'start' | 'end' | 'middle';
}

/** How a mark is tinted: by class, or by what it warns of. */
export type Tone = StateClass | 'late' | 'asking' | 'quiet';

export type Mark =
  | ({ readonly t: 'lane'; readonly title: Label; readonly count: Label } & Rect)
  | ({ readonly t: 'card'; readonly key: string; readonly tone: Tone; readonly dim: boolean; readonly open: boolean; readonly url?: string; readonly lines: readonly CardLine[]; readonly meter?: Rect & { readonly share: number } } & Rect)
  | ({ readonly t: 'shelf'; readonly id: string; readonly label: Label } & Rect)
  | { readonly t: 'group'; readonly label: Label; readonly y: number; readonly w: number }
  | { readonly t: 'row'; readonly key: string; readonly url?: string; readonly keyLabel: Label; readonly title: Label; readonly strong: boolean; readonly y: number; readonly h: number }
  | ({ readonly t: 'bar'; readonly key: string; readonly tone: Tone; readonly attested: boolean } & Rect)
  /** A forecast: from today to its median, then on to its 85th percentile. Work not yet begun leads in with a hairline, since its start is unknown. */
  | ({ readonly t: 'band'; readonly key: string; readonly tone: Tone; readonly mid: number; readonly lead: boolean } & Rect)
  | ({ readonly t: 'ring'; readonly critical: boolean } & Rect)
  | ({ readonly t: 'plan'; readonly key: string } & Rect)
  | { readonly t: 'tick'; readonly x: number; readonly y1: number; readonly y2: number; readonly label: Label }
  | { readonly t: 'today'; readonly x: number; readonly y1: number; readonly y2: number; readonly label: Label }
  | { readonly t: 'promise'; readonly x: number; readonly y: number; readonly h: number; readonly late: boolean }
  | { readonly t: 'milestone'; readonly x: number; readonly y: number; readonly size: number; readonly atRisk: boolean; readonly label: Label; readonly line?: { readonly y1: number; readonly y2: number } }
  | { readonly t: 'note'; readonly label: Label; readonly tone: Tone | 'muted' }
  /** An arrow as a start point and then cubic curves, three points each. */
  | { readonly t: 'edge'; readonly d: readonly (readonly [number, number])[]; readonly critical: boolean };

/** One line of a card: what it says, where, and how it reads. */
export interface CardLine extends Label {
  readonly role: 'key' | 'state' | 'title' | 'note' | 'meta' | 'forecast' | 'warn' | 'parts-head' | 'part' | 'part-key';
  readonly tone?: Tone;
}

/** A placed roadmap: its marks and the boxes a reader can point at, by item key or shelf id. */
export interface RoadmapLayout {
  readonly look: RoadmapLook;
  readonly width: number;
  readonly height: number;
  readonly marks: readonly Mark[];
  readonly boxes: readonly ({ readonly id: string; readonly name: string } & Rect)[];
}
