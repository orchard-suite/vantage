/**
 * Detectors (VAN-3032). A detector is one file under `detectors/`: a pure
 * function from the facts the hub gathered to the findings it shows, each
 * about one subject, with its evidence by address, a scope, a severity,
 * and the facts that make it true. The hub files each finding as an
 * insight; a dismissed finding of the same detector and subject comes back
 * only once its fingerprint, a hash of its facts, changes. A detector buckets
 * a fact that drifts (a count, a ratio) so that only a real change shows.
 */
import { sha256 } from '../crypto.ts';
import type { Health } from './health.ts';
import type { WriterMisses } from '../tracking/card-misses.ts';
import type { Unused } from '../setup/readers.ts';
import type { SpaceGaps } from './code-gaps.ts';
import type { AgingWork } from './aging.ts';
import type { StalePage } from '../pages/stale-pages.ts';
import type { DarkSpot } from '../estate/spots.ts';
import type { Rewording } from '../decisions/hub-wording.ts';
import type { WordRead } from '../decisions/hub-reading.ts';
import type { PointWorse } from '../friction/point-watch.ts';
import type { CorrectionKind } from '../sprout/corrections-read.ts';
import type { HelpGap } from './help-gaps.ts';
import type { MissedWords } from '../searches/missing.ts';

export type Severity = 'high' | 'medium' | 'low';

/** One piece of evidence: what it says, and where to read it. */
export interface Evidence {
  readonly line: string;
  readonly address: string;
}

export interface Finding {
  /** What it is about, the same each time for the same thing: an item's key, an owner, a ticket, a scope. */
  readonly subject: string;
  /** The scope it serves, whose steward owns it; null for the whole estate. */
  readonly scope: string | null;
  readonly title: string;
  /** One line under the title for a person: what to do about it, in plain words. */
  readonly lead?: string;
  readonly severity: Severity;
  readonly evidence: readonly Evidence[];
  /** The facts that make it true; a change to any raises a dismissed finding again. */
  readonly facts: Readonly<Record<string, string | number>>;
  /** A change that ends it, ready to accept as it stands: one vantage_patch edit. */
  readonly fix?: Fix;
  /** A wording fix the hub makes itself before it files the finding, which then ends as acted on (VAN-3195). */
  readonly mend?: Rewording;
  /** A retired word of prose the hub's writing model reads by meaning: it rewrites or keeps it, and the finding ends as news either way (VAN-3195). */
  readonly read?: WordRead;
  /** The person who answers for it, in place of its scope's steward: who keeps a stale page. */
  readonly owner?: string;
  /** Whether that person lets their agents work it, so it goes to their queue. */
  readonly agents?: boolean;
  /** The space it is filed in where that space keeps insights; `apart`, only there, since its people alone may read it. */
  readonly home?: { readonly workspaceId: string; readonly apart: boolean };
  /** The acts that end it, a line each, for the agent that works it. */
  readonly acts?: readonly string[];
}

/** One exact edit, as vantage_patch takes it, and what it does. */
export interface Fix {
  readonly address: string;
  readonly old: string;
  readonly new: string;
  readonly all?: boolean;
  readonly why: string;
}

/** A citation or a name in an accepted record that a later record left behind (VAN-3072). */
export interface StaleRef {
  /** The record that still says it, by citation, and its id. */
  readonly record: string;
  readonly recordId: string;
  readonly scope: string | null;
  /** superseded: it cites a superseded record; withdrawn: its related names a declined or deprecated one; retired: it uses a name a later record retired; changed: it cites a record changed in place since it was written. */
  readonly why: 'superseded' | 'withdrawn' | 'retired' | 'changed';
  /** The citation or the name as the record writes it. */
  readonly cited: string;
  /** The record that superseded or retired it, by citation; absent for one withdrawn. */
  readonly by?: string;
  /** What the record should say instead: the successor's citation, or the name's replacement; absent when the citation is dropped. */
  readonly use?: string;
  /** For one changed: the cited record's substance now, so a finding someone set aside comes back when it changes again. */
  readonly version?: string;
  /** Where it sits: related, or the prose field. */
  readonly where: string;
}

/** An open item that waits on an outside ticket not read closed. */
export interface TicketWait {
  readonly item: string;
  readonly scope: string | null;
  readonly ticket: string;
  /** Whether its connector last reported it cannot read the ticket (not found, or no access). */
  readonly unreadable: boolean;
  /** The day the item started waiting on it. */
  readonly since: string;
}

/** An agent's runs on one open item that did not end in work: lapsed claims and runs that proved nothing. */
export interface RunTrouble {
  readonly item: string;
  readonly scope: string | null;
  readonly agent: string;
  readonly lapsed: number;
  readonly failed: number;
}

/** What a scope is called in a title: "the Card Shop program" for `program:shop`, by the name people gave it, and the whole organization for none. */
export function scopeWords(scope: string | null, names: ReadonlyMap<string, string>): string {
  if (!scope) return 'the whole organization';
  const [kind, id] = scope.split(/:(.*)/s);
  const name = names.get(scope) ?? id;
  return name && id ? `the ${name} ${kind}` : (name ?? scope);
}

/** What runs cost in one scope, per week, oldest first; the last week is the one under way. */
export interface ScopeSpend {
  readonly scope: string | null;
  readonly currency: string;
  /** The day each week starts. */
  readonly weeks: readonly string[];
  readonly amounts: readonly number[];
  /** The items whose runs cost the most in the week under way, most first. */
  readonly top: readonly { readonly key: string; readonly amount: number }[];
}

/** How a reviewer graded one job Vantage ships here (VAN-3216): the last GRADE_DAYS, and the weeks before them. */
export interface JobGrades {
  readonly template: string;
  /** The day the last GRADE_DAYS start. */
  readonly since: string;
  readonly graded: number;
  readonly grade: number;
  /** The mean grade of the weeks before, and how many runs it covers; null when none was graded. */
  readonly before: number | null;
  readonly beforeGraded: number;
}

/** A milestone whose forecast says when it lands. */
export interface MilestoneLate {
  readonly key: string;
  readonly scope: string | null;
  readonly date: string;
  readonly p85: string;
}

/**
 * The finders whose findings the hub settles itself (VAN-3205): it makes
 * the fix or keeps the words, so a finding of theirs is never a person's
 * turn and nobody is told of one.
 */
export const HUB_SETTLES: ReadonlySet<string> = new Set(['stale-reference']);

/** An edition of a scope's standard the machine gate refused because a line departs with no exception. */
export interface Departure {
  /** The scope as `standard/<scope>` names it. */
  readonly scope: string;
  readonly version: number;
  readonly problems: readonly string[];
}

/** A space that holds two or more kinds of one job a space keeps one kind for (VAN-3103), each with how many items it holds. */
export interface DoubleKind {
  readonly workspace: string;
  readonly name: string;
  readonly scope: string | null;
  readonly job: string;
  readonly kinds: readonly { readonly address: string; readonly name: string; readonly items: number; readonly document: string }[];
}

/** A space's setup that nobody used over the window it reads (VAN-3179 point 8). */
export interface UnusedSpace {
  readonly workspace: string;
  readonly name: string;
  readonly scope: string | null;
  readonly days: number;
  readonly lines: readonly Unused[];
}

/** A scope that serves a workspace or open work whose steward names nobody on the hub, so what it serves gets no owner (VAN-3024). */
export interface LostSteward {
  readonly scope: string;
  /** Its name in the tree, for the words a person reads. */
  readonly name: string;
  readonly parent: string | null;
  /** The steward as the tree names them; null when it names none. */
  readonly steward: string | null;
  /** True when the steward it names is another scope of the tree, which names nobody the hub knows. */
  readonly namesScope: boolean;
  /** The scopes folded into this one: each names this scope as its steward and has no steward of its own (VAN-3100). */
  readonly namedBy: readonly string[];
  /** Its open items with no owner. */
  readonly ownerless: number;
  readonly workspaces: readonly string[];
}

/** An item that came back after it shipped, in the last two weeks (VAN-3081). */
export interface CameBack {
  readonly item: string;
  readonly scope: string | null;
  readonly times: number;
  /** The day it last came back. */
  readonly last: string;
  /** The agent whose claim it was, when an agent's. */
  readonly agent: string | null;
}

/** How long asks and approvals waited in a scope: the median of the week under way against the four weeks before (VAN-3081). */
export interface ScopeWaits {
  readonly scope: string | null;
  readonly week: string;
  /** Medians in milliseconds, and how many waits each counts. */
  readonly now: number;
  readonly waits: number;
  readonly before: number;
  readonly waitsBefore: number;
}

/** One size of one kind in one scope, over its items finished lately with a run record (VAN-0007). */
export interface SizeFit {
  readonly scope: string | null;
  readonly kind: string;
  /** The kind's name, as a person reads it. */
  readonly name: string;
  readonly size: string;
  readonly finished: number;
  /** How many took more than one run. */
  readonly over: number;
  /** Those that took the most runs, most first. */
  readonly worst: readonly { readonly key: string; readonly runs: number }[];
}

/** One kind in one scope, over its items finished lately whose claims carried an estimate (VAN-3124). */
export interface EstimateFit {
  readonly scope: string | null;
  readonly kind: string;
  /** The kind's name, as a person reads it. */
  readonly name: string;
  readonly scored: number;
  /** The median of estimate over real time. */
  readonly ratio: number;
  /** Those whose estimates ran furthest over, most first. */
  readonly worst: readonly { readonly key: string; readonly ratio: number }[];
}

/** A space's acronyms that no glossary reaching it defines, the most used first, each with the pages that use it. */
export interface UndefinedWords {
  readonly workspace: string;
  readonly name: string;
  readonly scope: string | null;
  readonly words: readonly { readonly word: string; readonly pages: readonly { readonly address: string; readonly title: string }[] }[];
}

/** The pages of a space that say the same thing word for word, a group for each text. */
export interface SameText {
  readonly workspace: string;
  readonly name: string;
  readonly scope: string | null;
  readonly groups: readonly (readonly { readonly address: string; readonly title: string }[])[];
}

/** What the detectors read, gathered once per run for one organization. */
export interface Facts {
  readonly today: string;
  readonly ticketWaits: readonly TicketWait[];
  readonly runs: readonly RunTrouble[];
  /** What people call each scope, by its id: an id can be a number. */
  readonly scopeNames: ReadonlyMap<string, string>;
  readonly spend: readonly ScopeSpend[];
  readonly cameBack: readonly CameBack[];
  readonly waits: readonly ScopeWaits[];
  readonly milestones: readonly MilestoneLate[];
  readonly departures: readonly Departure[];
  readonly lostStewards: readonly LostSteward[];
  readonly stale: readonly StaleRef[];
  readonly doubles: readonly DoubleKind[];
  /** Spaces with setup nobody used in the window. */
  readonly unused: readonly UnusedSpace[];
  readonly sizes: readonly SizeFit[];
  readonly estimates: readonly EstimateFit[];
  /** Each writer of a card that missed in the last week, the most misses first (VAN-0014 point 9). */
  readonly cardMisses: readonly WriterMisses[];
  /** The roadmaps' health (VAN-3067). */
  readonly health: Health;
  /** Each job Vantage ships that a reviewer graded here lately. */
  readonly grades: readonly JobGrades[];
  /** Each friction point the hub holds worse than the day it was named (VAN-3196). */
  readonly frictionWorse: readonly PointWorse[];
  /** What people turned Sprout back on in the last 30 days, the heaviest kind first (ORC-4024). */
  readonly corrections: readonly CorrectionKind[];
  /** Spaces whose items stand apart from their code, on kinds whose people move them (VAN-3170). */
  readonly codeGaps: readonly SpaceGaps[];
  /** Open work older than most finished work of its scope and kind (VAN-3055). */
  readonly aging: readonly AgingWork[];
  /** Spaces whose searches keep finding nothing (VAN-3127). */
  readonly searchMisses: readonly MissedWords[];
  /** Questions a person answered because no help page did (VAN-3155). */
  readonly helpGaps: readonly HelpGap[];
  /** Spaces whose pages use acronyms nobody defined. */
  readonly undefinedWords: readonly UndefinedWords[];
  /** Spaces that hold the same page twice. */
  readonly sameTexts: readonly SameText[];
  /** Pages out of date that nobody has answered, the longest first (VAN-3047). */
  readonly stalePages: readonly StalePage[];
  /** Diagrams, repositories, and areas with no page, no evidence, no owner, or one author, that nobody has answered (VAN-0004). */
  readonly darkSpots: readonly DarkSpot[];
}

export interface Detector {
  /** Its name on every insight it raises. */
  readonly id: string;
  /** What it finds, in one line. */
  readonly about: string;
  detect(facts: Facts): Finding[];
  /**
   * How an open finding it no longer finds ends: `record`, as acted on, by
   * the record its subject names; `reason`, dismissed by the hub with the
   * reason that it no longer holds, and raised again if it comes back.
   * Absent, it stays open until its owner acts or dismisses it.
   */
  readonly endsWhenGone?: 'record' | 'reason';
}

/** A finding's fingerprint: its detector, its subject, and its facts in a fixed order. */
export async function fingerprint(detector: string, f: Pick<Finding, 'subject' | 'facts'>): Promise<string> {
  const facts = Object.keys(f.facts).sort().map((k) => `${k}=${f.facts[k]}`).join('\n');
  return (await sha256(`${detector}\n${f.subject}\n${facts}`)).slice(0, 16);
}

/** Days from one day to another. */
export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
