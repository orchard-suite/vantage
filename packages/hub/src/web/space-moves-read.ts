/**
 * What a space's next moves read (VAN-5059 point 12), past the program
 * read: its own work only, so a space with spaces under it never lists
 * their work as its own; each keeps its moves on its own Overview, and the
 * space above names each one's first in its Under it card. The Overview
 * and the card under another space build their moves here, the same way.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import type { ProgramFacts } from '../program/facts.ts';
import type { GoalsSpace, GoalsView } from '../tracking/goals-view.ts';
import type { KindRow } from '../tracking/kinds.ts';
import type { Registry, Decision } from '../decisions/types.ts';
import type { TodayGoals } from './today-model.ts';
import type { StartedView } from './started-model.ts';
import type { RoomAsks } from './room.ts';
import { goalsViewsOf } from '../tracking/goals-view.ts';
import { linesUp } from '../tracking/kinds.ts';
import { isGoal } from '../tracking/goal.ts';
import { recordUrl } from '../decisions/read.ts';
import { spaceHolds } from '../dashboards/write.ts';
import { startedOf } from './started-model.ts';
import { paceGoals } from './overview.ts';
import { roomAsksOf } from './room.ts';
import { GOALS_AHEAD, spaceMoves, type MovesIn, type SpaceMoves } from './space-moves.ts';
import { dayOf } from '../day.ts';
import { daysLeftIn } from './today-model.ts';

/** What a space keeps, as its page read it before its facts. */
export interface MovesBasics {
  readonly kinds: readonly KindRow[];
  readonly registries: readonly Registry[];
  /** The scope its program read serves: its program, else its scope. */
  readonly serves?: string;
  /** Its work runs in another tracker: live copies under it carry it, and it keeps none of its own. */
  readonly mirrored: boolean;
}

/** The goals a space's Overview shows, and next year's when the moves need them to know whether to ask for them. */
export interface RoomGoals {
  readonly shown: GoalsView;
  readonly next?: GoalsView;
}

/**
 * The goals each space's Overview shows (VAN-3085), read for them all at
 * once: this year's, or next year's while this year holds none, so a space
 * that plans ahead shows its plan. Next year's are read too once the year
 * is near its end, for the ask to set them.
 */
export async function roomGoalsOf(ctx: AppContext, p: Principal, spaces: readonly GoalsSpace[], today: string): Promise<Map<string, RoomGoals>> {
  if (!spaces.length) return new Map();
  const year = Number(today.slice(0, 4));
  const held = (v: GoalsView): boolean => (v.person ? v.person.department.length + v.person.personal.length > 0 : v.goals.length > 0);
  const now = await goalsViewsOf(ctx, p, spaces, year);
  const late = daysLeftIn(today, year) <= GOALS_AHEAD;
  const ahead = spaces.filter((w) => late || !held(now.get(w.id)!));
  const next = ahead.length ? await goalsViewsOf(ctx, p, ahead, year + 1) : new Map<string, GoalsView>();
  return new Map(
    spaces.map((w) => {
      const v = now.get(w.id)!;
      const n = next.get(w.id);
      return [w.id, { shown: held(v) || !n || !held(n) ? v : n, ...(n ? { next: n } : {}) }] as const;
    }),
  );
}

/** The goals view of a space the reader opened, its owner's when it is personal. */
export const goalsSpace = (ws: Pick<AccessibleWorkspace, 'id' | 'slug' | 'kind' | 'owner_user_id'>): GoalsSpace => ({ id: ws.id, slug: ws.slug, ...(ws.kind === 'personal' && ws.owner_user_id ? { owner: ws.owner_user_id } : {}), managed: false });

/** Whether next year needs no ask yet: the space keeps no goals, shows next year's already, the year has a month left, or next year holds some. */
export function nextYearHeld(keeps: boolean, goals: RoomGoals | undefined, pace: TodayGoals | undefined, year: number): boolean {
  return !keeps || goals?.shown.year === year + 1 || (pace?.daysLeft ?? 0) > GOALS_AHEAD || (goals?.next?.total ?? 0) > 0;
}

/** The moves' input, from what the page read. `name` is how the moves name the space: its name on its own page, "it" in the row of the space above. */
export function movesIn(x: { readonly ws: Pick<AccessibleWorkspace, 'slug' | 'name'>; readonly name?: string; readonly b: MovesBasics; readonly today: string; readonly facts?: ProgramFacts; readonly asks: RoomAsks; readonly started: StartedView; readonly press?: MovesIn['press']; readonly pace?: TodayGoals; readonly keepsGoals: boolean; readonly nextYear: boolean; readonly shipped: number; readonly lined: boolean }): MovesIn {
  const work = x.b.kinds.filter((k) => !isGoal(k.definition));
  const record = (d: Decision): MovesIn['ruling'][number] => ({ ref: d.ref, title: d.title, on: d.decidedOn ?? d.updatedOn, href: recordUrl(d.workspace, d.ref) });
  return {
    name: x.name ?? x.ws.name,
    slug: x.ws.slug,
    href: `/w/${encodeURIComponent(x.ws.slug)}`,
    today: x.today,
    ...(x.facts ? { facts: x.facts } : {}),
    ...(x.b.serves ? { program: x.b.serves } : {}),
    ruling: x.asks.ruling.map(record),
    rulingTotal: x.asks.rulingTotal,
    proposed: x.asks.proposed,
    ...(x.asks.review ? { review: x.asks.review } : {}),
    started: x.started,
    ...(x.press ? { press: x.press } : {}),
    ...(x.pace ? { pace: x.pace } : {}),
    goals: { keeps: x.keepsGoals, nextYear: x.nextYear },
    holds: { work: work.length > 0, roadmap: work.some((k) => linesUp(k.definition)), records: x.b.registries.length > 0 },
    mirrored: x.b.mirrored,
    shipped: x.shipped,
    lined: x.lined,
  };
}

/** A space's first move and how many more it has, as its own Overview ranks them, for the row that names it under another space. */
export interface FirstMove {
  readonly title: string;
  readonly more: number;
}

/** A space whose first move the row under another space names, with the program read of what it serves already made: `facts` of its own work, and whether its tree lines anything up. */
export interface FirstMoveOf {
  readonly ws: AccessibleWorkspace;
  readonly b: MovesBasics;
  readonly facts?: ProgramFacts;
  readonly lined: boolean;
}

/**
 * The first of each space's moves, from its asks, its started work, and its
 * goals, never the rest of its page; each read once for them all, so the
 * page reads the same however many spaces it names.
 */
export async function firstMoves(ctx: AppContext, p: Principal, spaces: readonly FirstMoveOf[]): Promise<(FirstMove | undefined)[]> {
  if (!spaces.length) return [];
  const today = dayOf();
  const year = Number(today.slice(0, 4));
  const keeps = spaces.map((s) => spaceHolds(s.ws, s.b.kinds).goals);
  const [asks, started, goals] = await Promise.all([
    roomAsksOf(ctx, p, spaces.map((s) => ({ kinds: s.b.kinds.filter((k) => !isGoal(k.definition)), registries: s.b.registries }))),
    startedOf(ctx, p, spaces.map((s) => s.ws.id)),
    roomGoalsOf(ctx, p, spaces.filter((_, i) => keeps[i]).map((s) => goalsSpace(s.ws)), today),
  ]);
  return spaces.map((s, i) => {
    const g = keeps[i] ? goals.get(s.ws.id) : undefined;
    const pace = g ? paceGoals(g.shown, today) : undefined;
    const nextYear = nextYearHeld(keeps[i]!, g, pace, year);
    const moves = spaceMoves(movesIn({ ws: s.ws, name: 'it', b: s.b, today, ...(s.facts ? { facts: s.facts } : {}), asks: asks[i]!, started: started.get(s.ws.id)!, ...(pace ? { pace } : {}), keepsGoals: keeps[i]!, nextYear, shipped: s.facts?.pulse.shipped ?? 0, lined: s.lined }));
    return moves.lead ? { title: `${moves.lead.title.charAt(0).toUpperCase()}${moves.lead.title.slice(1)}`, more: countOf(moves) - 1 } : undefined;
  });
}

/** How many moves a space has, its first included. */
export const countOf = (m: SpaceMoves): number => (m.lead ? 1 : 0) + m.lanes.do.length + m.lanes.decide.length + m.lanes.tidy.length;
