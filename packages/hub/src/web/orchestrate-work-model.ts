/**
 * The work Orchestrate's Work and Map draw (VAN-3180, VAN-5044 point 4):
 * one thin row for each open item, and one for each epic that holds some.
 * Both tabs slice the same rows, so a tile and a count never disagree.
 * Pure, so the app reads the same words and types.
 */
import type { OpenGroup } from '@vantage/layout/groups';
import type { Lane } from '../desk/words.ts';
import type { Readiness } from '../tracking/facts.ts';
import type { EpicStart } from '../tracking/start-order.ts';
import type { BulkBar } from './work-bulk.ts';
import type { Head, Shape, Tally, Wide } from './worklist-model.ts';

/** Where the reader's own open work lives: Orchestrate's Work tab. */
export const WORK_LIST = '/orchestrate?tab=work';

/** What the map's color says: where the work stands, how long it sat, what waits, its snags, or when its plan is done. */
export const LENSES = ['state', 'sitting', 'blocked', 'friction', 'done'] as const;
export type Lens = (typeof LENSES)[number];

/** Where a row stands: a group of the five, or set aside on the shelf. */
export type WorkState = OpenGroup | 'aside';

/** The state column an aside item is in reads as set aside, whatever its class. */
export interface TimeLeft {
  /** What a row says: 3h 20m left, or the day a change is likely done. */
  readonly says: string;
  /** What it is for, as words before a time. */
  readonly what: string;
  /** The moment it runs out, or ran out, in milliseconds; none while its clock stands still. */
  readonly due?: number;
  readonly late?: true;
}

export interface WorkRow {
  readonly key: string;
  readonly title: string;
  readonly short?: string;
  /** Its own page. */
  readonly href: string;
  /** The place it falls in, by id; none for an ask no place drawn holds. */
  readonly lane?: string;
  /** Its kind, by address: what states and labels it may take. */
  readonly kind?: string;
  /** The epic it is a part of, by key. */
  readonly epic?: string;
  readonly state: WorkState;
  /** Where it stands by the rule every list reads (VAN-5084): what a State filter picks by. */
  readonly ready?: Readiness;
  /** The reader holds it, and the reader owns it. */
  readonly holds?: true;
  readonly owns?: true;
  /** Who holds it, a person or the agent at work on it, and who owns it, by name. */
  readonly holder?: string;
  readonly owner?: string;
  /** The first feature it names, by key, or the domain alone as `domain:<key>`. */
  readonly site?: string;
  /** The day it is due, and the day it came to the state it is in. */
  readonly dueOn?: string;
  readonly since?: string;
  /** Its story, bug, or task; a request's question, problem, or change. */
  readonly type?: string;
  readonly priority?: string;
  readonly tags?: readonly string[];
  /** Its id in the tracker it came from, and the name of who asked for it. */
  readonly ref?: string;
  readonly asker?: string;
  /** How many people asked for it: a request's own askers, or for work those of the requests it came from (VAN-3155 point 17). */
  readonly asked?: number;
  /** The day it was filed. */
  readonly created?: string;
  /** What someone asked for, not work: the builds that answer it, by key. */
  readonly request?: true;
  readonly built?: readonly string[];
  /** For a request: the asker group it is in, whose move it is, and its nearest target. */
  readonly askers?: string;
  readonly turn?: 'team' | 'asker';
  readonly left?: TimeLeft;
  /** For a request that needs a look: what its type asks and its words did not say. */
  readonly look?: readonly string[];
  /** No builder takes its kind, so it has no Start: a request is answered, and a person does their own task. */
  readonly byHand?: true;
  /** An epic itself, which the query found: it is never in a plan, its work is. */
  readonly epicItself?: true;
  /** It is done or dropped. */
  readonly closed?: true;
  /** The state it goes back to, for work set aside. */
  readonly back?: string;
  /** Someone started it, whether or not anyone is on it now. */
  readonly started?: true;
  /** Who started it and whose move it is, in a line (go-words.ts). */
  readonly go?: string;
  /** What a person reads in place of Ready, Building, or Waiting: Shaping, or where its start stands. */
  readonly says?: string;
  readonly size?: string;
  readonly horizon?: string;
  /** The sprint it is planned in, by key. */
  readonly plan?: string;
  /** The open things it waits on, by key. */
  readonly waits?: readonly string[];
  /** How many open items wait on it. */
  readonly frees?: number;
  /** What it asks of the reader, and its place in their Inbox. */
  readonly ask?: Lane;
  readonly rank?: number;
  /** The day it last changed, and that moment in seconds, so the rows of one day keep their order. */
  readonly moved?: string;
  readonly changed?: number;
  /** Snags on it in the last WORK_SNAG_DAYS. */
  readonly snags?: number;
  /** An ask that is no open item of its own (a ruling, an approval, an epic's question): listed, and never counted as open work. */
  readonly off?: true;
  /** It just came free: what it waited on is done. */
  readonly freed?: true;
  /** Its agent stopped before it finished. */
  readonly stopped?: true;
  readonly due?: 'late' | 'soon';
  /** It sits in review with nobody on it. */
  readonly review?: true;
  /** The reader may not start builders in its space, and may ask: whose yes its start waits for. */
  readonly yes?: string;
  /** The reader only reads its space, so they put it in no plan and set nothing on it. */
  readonly reads?: true;
}

/** What a row is counted, ordered, and filtered by: a page over much open work reads no more of the rows it does not send. */
export type CountedRow = Omit<WorkRow, 'title' | 'href'>;

export interface WorkEpic {
  readonly key: string;
  /** Its short name where it has one. */
  readonly name: string;
  readonly title: string;
  readonly href: string;
  readonly lane: string;
  /** Whole days since something in it last shipped; none when nothing did. */
  readonly age?: number;
  readonly snags?: number;
  /** The reader may not start builders in its space, and may ask: whose yes its start waits for. */
  readonly yes?: string;
  /** The reader only reads its space. */
  readonly reads?: true;
}

/** What some open work adds up to: all a tile of the map, and its card, count. */
export interface WorkSum {
  readonly open: number;
  readonly you: number;
  readonly building: number;
  /** Started, and nobody is on it. */
  readonly rest: number;
  /** Started, and stopped now: nobody is on it, or it waits on the reader's answer. */
  readonly stopped: number;
  readonly waiting: number;
  readonly snags: number;
  /** In a plan, and nobody is building it now: apart from `building`, so the two never count one item twice. */
  readonly planned: number;
  /** How many of it each plan holds, by the plan's key. */
  readonly plans: Readonly<Record<string, number>>;
}

/** One epic's open work in one place, or a place's work in no epic, counted. */
export interface WorkTile {
  readonly epic?: string;
  readonly lane?: string;
  readonly sum: WorkSum;
}

/** A feature the rows name, or a domain where they name it alone, as the catalog says it. */
export interface WorkSite {
  /** Domain › Feature. */
  readonly name: string;
  /** Its page in the catalog. */
  readonly href?: string;
  /** Where the feature stands: planned, preview, released, or retiring. */
  readonly status?: string;
  readonly tone?: '' | 'info' | 'ok' | 'warn';
}

export interface OrchestrateWork {
  readonly rows: readonly WorkRow[];
  /** Over a great deal of open work the page sends only its first rows (orchestrate-rest.ts): what they were narrowed by, how many rows that leaves in all, the map's tiles as counts, and the mark of the work they were read from. */
  readonly rest?: {
    readonly stamp: string;
    readonly view?: string;
    readonly query: string;
    readonly program?: string;
    readonly n: number;
    readonly tiles: readonly WorkTile[];
    /** The list's groups and order the first rows were cut for, each group's head, how all of it stands, and how many each view holds; absent where the list is not drawn. */
    readonly list?: { readonly shape: Pick<Shape, 'group' | 'sort' | 'turned'>; readonly heads: readonly Head[]; readonly tally: Tally; readonly counts: Readonly<Record<string, number>> };
  };
  readonly epics: readonly WorkEpic[];
  /** Where each epic stands in the order they start in, first to start first (tracking/start-order.ts); a need with no part named is work the reader may not see. Absent where no epic is in view, and for a reader of their own work alone. */
  readonly starts?: readonly EpicStart[];
  /** Work a builder takes in each place, by its id, and how much of it names nothing it waits on. */
  readonly said?: Readonly<Record<string, { readonly parts: number; readonly alone: number }>>;
  /** The epic of each thing waited on that is no row and no epic here: a part with open parts of its own, or one the filter hides. */
  readonly under?: Readonly<Record<string, string>>;
  /** What the picked rows of one kind may take: its states and its labels, by its address. */
  readonly kinds: Readonly<Record<string, Pick<BulkBar, 'states' | 'labels' | 'numeric' | 'types'> & { readonly name: string }>>;
  /** What waits on the reader, as the Inbox and its badge count it. */
  readonly asks: number;
  /** How many days of snags a tile adds up. */
  readonly days: number;
  /** The rows are the reader's own and what asks them alone: they lead no program and have no agent. */
  readonly yours?: true;
  /** The query in force: the rows it keeps, by key, what it found that is no open row (an epic, closed work, a card a machine raised), how much more of that there is, and what is wrong with it. */
  readonly filter: { readonly query: string; readonly keys?: readonly string[]; readonly extra?: readonly WorkRow[]; readonly more?: number; readonly error?: string };
  /** The plans its rows are in, by key: the name, and the day each ends or is likely done where the page asks. */
  readonly plans: Readonly<Record<string, { readonly title: string; readonly by?: string }>>;
  /** Who asked for, owns, or holds some of it, by name, and the address a filter names them by. */
  readonly askers: Readonly<Record<string, string>>;
  /** The reader's own name, as those rows say it. */
  readonly me?: string;
  /** What each feature and domain the rows name is, by the id a row names it by. */
  readonly sites: Readonly<Record<string, WorkSite>>;
  /** What the columns read apart say of each row, by its key, while one is shown. */
  readonly wide?: Readonly<Record<string, Readonly<Partial<Record<Wide, string>>>>>;
  /** Minutes of agent time the finished work of each kind took, by the kind's address and the size, where enough was measured. */
  readonly minutes: Readonly<Record<string, Readonly<Record<string, number>>>>;
  /** Open cards the machines raised, which no list holds until it is asked. */
  readonly machines: number;
  /** Everything here, finished work too. */
  readonly everything?: number;
}

/** A state a person reads as waiting on a review. */
export const REVIEW = /review|verif/i;
