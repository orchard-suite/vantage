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
import type { GoalsView } from '../tracking/goals-view.ts';
import type { KindRow } from '../tracking/kinds.ts';
import type { Registry, Decision } from '../decisions/types.ts';
import type { TodayGoals } from './today-model.ts';
import type { OrdersView } from './orders-model.ts';
import type { RoomAsks } from './room.ts';
import { goalsView } from '../tracking/goals-view.ts';
import { linesUp } from '../tracking/kinds.ts';
import { isGoal } from '../tracking/goal.ts';
import { recordUrl } from '../decisions/read.ts';
import { spaceHolds } from '../dashboards/write.ts';
import { ordersView } from './orders-model.ts';
import { paceGoals } from './overview.ts';
import { roomAsks, roomGoals } from './room.ts';
import { GOALS_AHEAD, spaceMoves, type MovesIn, type SpaceMoves } from './space-moves.ts';
import { dayOf } from '../day.ts';

/** What a space keeps, as its page read it before its facts. */
export interface MovesBasics {
  readonly kinds: readonly KindRow[];
  readonly registries: readonly Registry[];
  /** The scope its program read serves: its program, else its scope. */
  readonly serves?: string;
  /** Its work runs in another tracker: live copies under it carry it, and it keeps none of its own. */
  readonly mirrored: boolean;
}

/** Whether next year needs no ask yet: the space keeps no goals, shows next year's already, the year has a month left, or next year holds some. */
export async function nextYearHeld(ctx: AppContext, p: Principal, slug: string, keeps: boolean, goals: GoalsView | undefined, pace: TodayGoals | undefined, year: number): Promise<boolean> {
  return !keeps || goals?.year === year + 1 || (pace?.daysLeft ?? 0) > GOALS_AHEAD || (await goalsView(ctx, p, slug, year + 1)).total > 0;
}

/** The moves' input, from what the page read. `name` is how the moves name the space: its name on its own page, "it" in the row of the space above. */
export function movesIn(x: { readonly ws: Pick<AccessibleWorkspace, 'slug' | 'name'>; readonly name?: string; readonly b: MovesBasics; readonly today: string; readonly facts?: ProgramFacts; readonly asks: RoomAsks; readonly orders: OrdersView; readonly pace?: TodayGoals; readonly keepsGoals: boolean; readonly nextYear: boolean; readonly shipped: number; readonly lined: boolean }): MovesIn {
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
    orders: x.orders,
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

/**
 * The first of a space's moves, read alone: its asks, its orders, and its
 * goals, never the rest of its page. The program read of what it serves
 * comes read already, with other spaces': `facts` of its own work, and
 * whether its tree lines anything up.
 */
export async function firstMove(ctx: AppContext, p: Principal, ws: AccessibleWorkspace, b: MovesBasics, read: { readonly facts?: ProgramFacts; readonly lined: boolean; readonly orders?: OrdersView }): Promise<FirstMove | undefined> {
  const { facts, lined } = read;
  const work = b.kinds.filter((k) => !isGoal(k.definition));
  const keepsGoals = spaceHolds(ws, b.kinds).goals;
  const today = dayOf();
  const year = Number(today.slice(0, 4));
  const [asks, orders, goals] = await Promise.all([
    roomAsks(ctx, p, work, b.registries),
    read.orders ? Promise.resolve(read.orders) : ordersView(ctx, p, { workspace: ws.id }),
    keepsGoals ? roomGoals(ctx, p, ws.slug) : Promise.resolve(undefined),
  ]);
  const pace = goals ? paceGoals(goals, today) : undefined;
  const nextYear = await nextYearHeld(ctx, p, ws.slug, keepsGoals, goals, pace, year);
  const moves = spaceMoves(movesIn({ ws, name: 'it', b, today, ...(facts ? { facts } : {}), asks, orders, ...(pace ? { pace } : {}), keepsGoals, nextYear, shipped: facts?.pulse.shipped ?? 0, lined }));
  return moves.lead ? { title: `${moves.lead.title.charAt(0).toUpperCase()}${moves.lead.title.slice(1)}`, more: countOf(moves) - 1 } : undefined;
}

/** How many moves a space has, its first included. */
export const countOf = (m: SpaceMoves): number => (m.lead ? 1 : 0) + m.lanes.do.length + m.lanes.decide.length + m.lanes.tidy.length;
