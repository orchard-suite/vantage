/**
 * Goals on the hub's pages (VAN-3085, VAN-3105): a workspace's goals for one
 * year, nested under their parents; on a personal workspace, its owner's
 * goals in every workspace, Department and Personal (VAN-3108). Each goal's
 * progress is one bar in two shades, drawn by the app. Every change is the
 * same verb the API and the agents call.
 */
import type { GoalView } from '../tracking/goal.ts';
import type { GoalRow, GoalsView } from '../tracking/goals-view.ts';
import type { PersonGoalRow, PersonGoals } from '../tracking/my-goals.ts';
import { checkpointsText } from '../tracking/goal-settings.ts';
import { packHref } from '../tracking/checkpoint-read.ts';
import { weightsText } from '../tracking/goal.ts';
import type { Parts, PartsPoint } from '../tracking/goal-parts.ts';
import { paceMark, type PaceMark } from '../tracking/goal-pace.ts';
import type { Confidence } from '../tracking/goal-owner.ts';
import type { GoalSight } from '../tracking/goal-sight.ts';
import type { Row } from '../tracking/read.ts';
import { itemUrl } from './work-page.ts';
import { kindSlug } from '../tracking/kinds.ts';

/** One attestation as the goal's page lists it: when, how many points, and the work it names. */
export interface AttestationRow {
  readonly at: string;
  readonly points: number;
  readonly note?: string;
}

/** What a goal's page draws beside its card: both parts over time, its owner's attestations, and whether the reader may measure it or attest it. */
export interface GoalPage {
  readonly history: readonly PartsPoint[];
  readonly attestations: readonly AttestationRow[];
  readonly author: boolean;
  /** The reader is the goal's owner, by their own hand (VAN-3105). */
  readonly attests: boolean;
  /** Its line of sight (VAN-2035): the goals above it and beside it. */
  readonly sight?: GoalSight | undefined;
}

/** One goal as a line of the list: its key, title, state, review weight, and progress, nested by depth. */
export interface GoalLine {
  readonly key: string;
  readonly url: string;
  readonly title: string;
  readonly cls: Row['class'];
  readonly state: string;
  readonly weight?: number;
  readonly parts: Parts;
  /** Where its own period's pace stands (VAN-3159); absent for a goal with no period. */
  readonly pace?: PaceMark;
  /** How sure its owner is of it, and the day they said it (VAN-3161). */
  readonly confidence?: { readonly level: Confidence; readonly day: string };
  readonly depth: number;
  /** The goals it is part of outside this view, each with its share. */
  readonly under?: string;
  /** The workspace that keeps it, on a person's goals. */
  readonly where?: string;
  /** Its children's shares, in words, when they miss 100. */
  readonly warn?: string;
}

export type GoalsBody =
  | { readonly kind: 'none' }
  | { readonly kind: 'space'; readonly rows: readonly GoalLine[] }
  | {
      readonly kind: 'person';
      readonly weight: number;
      /** The checkpoints of the review year and when each comes round, as a sentence. */
      readonly reviews: string;
      /** Each checkpoint's pack: every goal's fields, ready to copy (VAN-3161). */
      readonly packs: readonly { readonly name: string; readonly href: string }[];
      readonly readOnly: boolean;
      readonly warn?: string;
      readonly department: readonly GoalLine[];
      readonly personal: readonly GoalLine[];
      /** The dropped goals: shown, or how many and where to show them. */
      readonly dropped: { readonly rows: readonly GoalLine[] } | { readonly count: number; readonly href: string } | null;
      /** Goals the reader may not open, counted. */
      readonly closed: number;
      readonly reports: readonly { readonly name: string; readonly href: string }[];
    };

export interface GoalsModel {
  /** The space's name, as its page head says it. */
  readonly name: string;
  readonly title: string;
  readonly year: number;
  readonly years: readonly { readonly year: number; readonly href: string }[];
  /** Each goal kind's own board, where its items list, sort, and filter like any kind's. */
  readonly boards: readonly { readonly text: string; readonly href: string }[];
  readonly body: GoalsBody;
}

const paceOf = (g: GoalView): Pick<GoalLine, 'pace' | 'confidence'> => {
  const pace = paceMark(g);
  return { ...(pace ? { pace } : {}), ...(g.confidence ? { confidence: { level: g.confidence.level, day: g.confidence.at.slice(0, 10) } } : {}) };
};
const partsOf = (g: GoalView): Parts => ({ ...(g.attributed !== undefined ? { attributed: g.attributed } : {}), attested: g.attested });

/** The goals a goal is part of, each with its share of that parent when its link names one (VAN-3104). */
const parentsText = (ps: GoalView['parents']): string => ps.map((x) => `${x.key}${x.share !== undefined ? ` (${x.share}%)` : ''}`).join(', ');

function spaceLines(r: GoalRow, workspace: string, depth: number): GoalLine[] {
  // The weights a row answers for are its children's; its own sit with its siblings, said once above them.
  const warn = r.goal.children.total ? weightsText([...(r.goal.own?.share !== undefined ? [r.goal.own.share] : []), ...r.goal.children.rows.map((c) => c.share)], `the shares under ${r.key}`, ` under ${r.key}`) : undefined;
  const self: GoalLine = {
    key: r.key,
    url: itemUrl(workspace, r.key),
    title: r.title,
    cls: r.class,
    state: r.state,
    ...(r.weight !== undefined ? { weight: r.weight } : {}),
    parts: partsOf(r.goal),
    ...paceOf(r.goal),
    depth,
    ...(r.above ? { under: parentsText(r.goal.parents) } : {}),
    ...(warn ? { warn } : {}),
  };
  return [self, ...r.children.flatMap((c) => spaceLines(c, workspace, depth + 1))];
}

const personLine = (r: PersonGoalRow): GoalLine => ({ key: r.key, url: itemUrl(r.workspace, r.key), title: r.title, cls: r.class, state: r.state, ...(r.weight !== undefined ? { weight: r.weight } : {}), parts: partsOf(r.goal), ...paceOf(r.goal), depth: 0, where: r.workspace });

const goalsHref = (workspace: string, year: number): string => `/w/${encodeURIComponent(workspace)}/goals?year=${year}`;

function personBody(v: PersonGoals, workspace: string, dropped: boolean): GoalsBody {
  return {
    kind: 'person',
    weight: v.weight,
    reviews: `${checkpointsText(v.checkpoints).replace(/^./, (c) => c.toUpperCase())}.`,
    // A dated round is the year the page shows; a week's is the one today is in.
    packs: v.checkpoints.map((c) => ({ name: c.name, href: c.every ? `/w/${encodeURIComponent(workspace)}/goals/pack/${encodeURIComponent(c.id)}` : packHref(workspace, c.id, String(v.year)) })),
    readOnly: v.readOnly,
    ...(v.weights ? { warn: v.weights } : {}),
    department: v.department.map(personLine),
    personal: v.personal.map(personLine),
    dropped: v.dropped.length ? (dropped ? { rows: v.dropped.map(personLine) } : { count: v.dropped.length, href: `${goalsHref(workspace, v.year)}&dropped=1` }) : null,
    closed: v.closed,
    reports: v.reports.map((r) => ({ name: r.name, href: goalsHref(r.workspace, v.year) })),
  };
}

/** A workspace's goals for one year, with the other years that hold goals, and this year and next; a personal workspace's are its owner's, in every workspace. */
export function goalsModel(v: GoalsView, name: string, shown: { readonly dropped?: boolean } = {}): GoalsModel {
  const title = v.person ? (v.person.readOnly ? `${v.person.person.name}'s goals for ${v.year}` : `My goals for ${v.year}`) : `Goals for ${v.year}`;
  const boards = v.person?.readOnly ? [] : v.kinds.map((k) => ({ text: `${k.name} as a board`, href: `/w/${encodeURIComponent(v.workspace)}?tab=work&kind=${encodeURIComponent(kindSlug(k))}` }));
  const body: GoalsBody = v.person ? personBody(v.person, v.workspace, shown.dropped === true) : v.kinds.length ? { kind: 'space', rows: v.goals.flatMap((g) => spaceLines(g, v.workspace, 0)) } : { kind: 'none' };
  return { name, title, year: v.year, years: v.years.map((y) => ({ year: y, href: goalsHref(v.workspace, y) })), boards, body };
}
