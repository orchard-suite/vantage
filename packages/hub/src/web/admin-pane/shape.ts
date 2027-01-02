/**
 * The Control room's shape (VAN-5048): who has what, what it costs, what
 * fails, and what runs, whole for the month, so the page narrows to a
 * department, a tool, or a person without asking the hub again. Types alone.
 */
import type { Act, Roster } from '../sprout-console/blocks.ts';
import type { PaneReads } from './reads-shape.ts';
import type { Trend } from './trend.ts';

/** Where a tool runs for its people. */
export type RunsIn = 'both' | 'sprout' | 'computer';

export interface PaneTool {
  readonly id: string;
  readonly name: string;
  readonly on: RunsIn;
  /** The app whose logo it wears. */
  readonly app: string;
  /** What it does for whoever holds it, in one plain sentence. */
  readonly about?: string;
  /** The Toolshed gives and takes it. */
  readonly gives?: true;
  /** Nobody holds it: it stands where somebody can be given it, and is no column. */
  readonly nobody?: true;
}

export interface PaneTeam {
  readonly id: string;
  readonly name: string;
}

/** A department, as the organization's tree names it. `parent` is the one it is part of; none at the top, under the organization itself. */
export interface PaneDepartment {
  readonly id: string;
  readonly name: string;
  readonly parent?: string;
}

export interface PaneSpace {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
}

export type SpaceRole = 'owner' | 'edit' | 'read';

/** How much of a month's money went on each thing, by its name. */
export type Cut = Readonly<Record<string, number>>;
export type CutId = 'space' | 'model' | 'job';

export interface PanePerson {
  readonly id: string;
  readonly name: string;
  readonly title?: string;
  /** The department they work in, then each one over it; none where the hub was never told. */
  readonly depts: readonly string[];
  /** The teams they are in. */
  readonly teams: readonly string[];
  /** Their system role, in words. */
  readonly role: string;
  /** What they used, cost, and asked is not the reader's to see (VAN-3094), so those numbers are not here. */
  readonly hidden?: true;
  readonly left?: true;
  /** They left and hold nothing, so only a search finds them. */
  readonly away?: true;
  readonly invited?: true;
  /** Days since they last used AI; null when never, or when the reader may not see each person's use. */
  readonly last: number | null;
  /** Each tool they hold: its uses in the last 30 days, null where nothing counted them, and how many failed. */
  readonly hold: Readonly<Record<string, readonly [number | null, number]>>;
  /** How each tool they used in their chats did, a day at a time; none where the reader may not see it. */
  readonly trend?: Readonly<Record<string, Trend>>;
  /** Tools most of their department holds, and they do not; most of a team of theirs, on a hub that knows no departments. */
  readonly gaps: readonly string[];
  /** Each tool that waits for a second yes for them, and where it is decided: empty where the Toolshed names no place. */
  readonly waits?: Readonly<Record<string, string>>;
  /** Each day of the month: dollars used, dollars the hub was told of, and questions asked. Empty for a month with none. */
  readonly spend: readonly number[];
  readonly rep: readonly number[];
  /** Of what was not reported, the dollars of the days their own computer sent Tally (VAN-5074). */
  readonly seen: readonly number[];
  /** What their computers sent Tally in the month, and what their agents reported here; none where this hub does not read it. */
  readonly sent?: number;
  readonly said?: number;
  readonly asked: readonly number[];
  /** They used Sprout, and not in two weeks. */
  readonly quiet?: true;
  readonly spaces: Readonly<Record<string, SpaceRole>>;
  /** What the hub's own model may cost them a month, null for no limit, and what counts against it now. */
  readonly limit: number | null;
  readonly counted: number;
  readonly cuts: Readonly<Record<CutId, Cut>>;
}

/** Money no person stands for: an app's own key, or a space's job. */
export interface Apart {
  readonly name: string;
  /** How many people it stands for together, where it is theirs and not an app's. */
  readonly people?: number;
  readonly spend: readonly number[];
  readonly rep: readonly number[];
  readonly seen?: readonly number[];
  readonly cuts?: Partial<Readonly<Record<CutId, Cut>>>;
}

/** What a need, a change, or a failure is about, so a scope can keep or drop it. */
export interface About {
  readonly person?: string;
  readonly dept?: string;
  readonly team?: string;
  readonly tool?: string;
  readonly spaces?: readonly string[];
  readonly part?: string;
}

export interface PaneNeed extends About {
  readonly id: string;
  readonly tone: 'bad' | 'warn';
  readonly title: string;
  readonly detail: string;
  /** It waits for a yes. */
  readonly gated?: true;
  /** `open` is a sheet of this page (`person:<id>`); `href` a page of its own. */
  readonly act?: { readonly label: string; readonly open?: string; readonly href?: string };
}

export const PARTS = ['connectors', 'agents', 'keys', 'jobs', 'computers', 'index', 'database', 'door', 'files', 'notices', 'publications', 'records'] as const;
export type PartId = (typeof PARTS)[number];

export interface PanePart {
  readonly id: PartId;
  readonly name: string;
  readonly n: string;
  readonly line: string;
  readonly tone: 'bad' | 'warn' | '';
}

export interface PaneChange extends About {
  readonly id: string;
  readonly when: string;
  readonly who: string;
  readonly what: string;
  readonly undo?: { readonly label: string; readonly method: 'POST' | 'PUT' | 'DELETE'; readonly url: string; readonly puts: string };
}

/** What the hub counts for everybody together, for a reader who may not see each person's use (VAN-3094). */
export interface Everybody {
  readonly asked: readonly number[];
  readonly active: number;
  readonly week: number;
  /** The counts leave out whoever's own numbers the reader may not see: too few of them for a total not to say whose it is. */
  readonly few?: true;
  /** How each tool did in chats, a day at a time. */
  readonly trend: Readonly<Record<string, Trend>>;
}

/** The panels of the page that have more behind them. */
export type Panel = 'money' | 'use' | 'fails' | 'runs' | 'changed';
export interface WholeLink {
  readonly label: string;
  readonly href: string;
  readonly file?: true;
}

export interface PaneModel {
  /** YYYY-MM. */
  readonly month: string;
  readonly monthName: string;
  /** What the reader leads, by name, where the page is only that and not the whole hub (VAN-5048 point 8). */
  readonly team?: string;
  /** Months a person may pick, newest first. */
  readonly months: readonly { readonly key: string; readonly label: string }[];
  /** The month's days up to today, each as people say it: Dec 1. */
  readonly days: readonly string[];
  /** The days a trend covers, up to today, whatever month the page shows. */
  readonly lately: readonly string[];
  /** Each department somebody works in and those over it, as the tree reads, each under the one it is part of. Empty where the hub knows nobody's. */
  readonly departments: readonly PaneDepartment[];
  readonly teams: readonly PaneTeam[];
  readonly tools: readonly PaneTool[];
  readonly spaces: readonly PaneSpace[];
  readonly people: readonly PanePerson[];
  /** Which instructions everybody's agents start with, for a system role alone. */
  readonly reads?: PaneReads;
  /** Names an issue tracker's import left here, which count as nobody: each opens beside the others, to join it to its person. */
  readonly names?: readonly { readonly id: string; readonly name: string }[];
  readonly apart: readonly Apart[];
  /** Set where the hub reads what computers sent Tally, with the day they sent the most past the gateway's own count. */
  readonly computers?: { readonly over?: string };
  /** How many days the month has, while it still runs: what the pace is worked out from. */
  readonly runs?: number;
  readonly needs: readonly PaneNeed[];
  readonly parts: readonly PanePart[];
  readonly changes: readonly PaneChange[];
  /** The bought assistant Sprout stands in for, as an admin wrote it. */
  readonly seats: { readonly name?: string; readonly price?: number; readonly held?: number; readonly form?: Act };
  /** Sends a tip to everyone who went quiet, for a reader who acts on Sprout. */
  readonly tip?: Act;
  /** The whole page behind each panel, for the rooms the reader may open. */
  readonly whole: Readonly<Record<Panel, readonly WholeLink[]>>;
  /** How good the answers are, each a share of 1, and none where nothing was counted. */
  readonly answers: readonly { readonly name: string; readonly share: number }[];
  /** Set when each person's use is not shown: the counts are everybody's together. */
  readonly everybody?: Everybody;
  /** The reader may give and take tools here. */
  readonly gives: boolean;
  /** What could not be read, in words. */
  readonly says: readonly string[];
}

/** One line of a sheet. `mark` is the state its dot shows. */
export interface SheetRow {
  readonly mark: 'use' | 'idle' | 'fail' | 'gap' | 'none' | '';
  readonly name: string;
  readonly line: string;
  readonly tone?: 'bad' | 'warn';
  readonly act?: Act;
  /** A sheet of this page its name opens. */
  readonly open?: string;
}

/** An act of a sheet's head: one of the console's own, a short list of them behind one button, or a look at Vantage as somebody. */
export type SheetAct = Act | { readonly kind: 'menu'; readonly label: string; readonly items: readonly Act[] } | { readonly kind: 'as'; readonly label: string; readonly person: string };

export interface SheetGroup {
  readonly title?: string;
  readonly note?: string;
  readonly rows: readonly SheetRow[];
}

/** What a sheet holds past the page's own model: its acts, and the rows the hub reads only when it opens. */
export interface Sheet {
  readonly says?: string;
  /** What a person owns and made, apart from what the sheet says of them. */
  readonly sum?: string;
  readonly holds?: string;
  readonly acts: readonly SheetAct[];
  readonly groups: readonly SheetGroup[];
  /** How a person comes into each space, and whether they start builders there (VAN-2045). */
  readonly ways?: Readonly<Record<string, string>>;
  /** Each space's own act, for a person's sheet. */
  readonly spaces?: Readonly<Record<string, Act>>;
  readonly days?: { readonly says: string; readonly days: readonly { readonly label: string; readonly value: number }[] };
  readonly roster?: Roster;
}
