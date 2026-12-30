/**
 * The Desk and open work as a page reads them (VAN-3123): the row the
 * worker built (models/desk.ts), never the sources. A read that follows the
 * reader's own write waits for the row to reach it. A person's page waits a
 * moment, never the hub's second, and then reads the row as kept: their
 * browser leaves out what they just acted on (the app's lib/gone.ts), and
 * hears when the row is built. An agent has no such screen, so its read
 * waits longer, and where the wait runs out it reads the sources. A reader
 * with no row yet is read from the sources once, and the worker builds
 * their row for the next read.
 */
import { once } from '../load/loader.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { asksPage, mine, MINE_PAGE, type Mine } from '../tracking/mine.ts';
import { waitingElsewhere } from '../catalog/waits.ts';
import type { MentionItem } from '../mentions.ts';
import type { Weight } from './weight.ts';
import { deskQueue, ITEM_FORMS, type Desk, type PlanFacts, type Question } from './queue.ts';
import { isAsk } from './words.ts';
import type { ProposalAsk } from '../tracking/proposal.ts';
import type { Started } from '../web/go-words.ts';
import type { RequestSet } from '../tracking/request-set-shape.ts';
import { meOf, readDesk, type DeskParts } from './read.ts';
import { currentWork } from '../load/work.ts';
import { CATCH_UP_MS, reached, waitFor } from '../models/model.ts';
import { DESK_MODEL, wantDesks } from '../models/desk.ts';
import { snoozeMine, snoozeParts } from './snoozed-view.ts';

/** The parts as a row keeps them: sets and maps as lists, times as text. */
export interface HeldJson {
  readonly proposals: readonly string[];
  readonly insights: readonly string[];
  /** Absent in a row built before the Do lane (VAN-3139). */
  readonly tasks?: readonly string[];
  /** Absent in a row built before the check stood for started items that stopped. */
  readonly carried?: readonly string[];
  readonly mentions: readonly (Omit<MentionItem, 'createdAt'> & { readonly createdAt: string })[];
  readonly orphan: DeskParts['orphan'];
  /** Absent in a row built before a close was offered only where it can be made. */
  readonly closes?: readonly string[];
  readonly freed: DeskParts['freed'];
  readonly weights: readonly (readonly [string, Weight])[];
  readonly questions: readonly (readonly [string, Question])[];
  readonly gates: NonNullable<DeskParts['gates']>;
  /** Absent in a row built before an ask said the moment it came. */
  readonly since?: readonly (readonly [string, string])[];
  /** Absent in a row built before a waiting decision held work (VAN-0025). */
  readonly holds?: readonly (readonly [string, readonly string[]])[];
  /** Absent in a row built before a sprint said its days. */
  readonly plans?: readonly (readonly [string, PlanFacts])[];
  /** Absent in a row built before a proposal said what it asks (VANW-6609). */
  readonly proposalAsks?: readonly (readonly [string, ProposalAsk])[];
  /** Absent in a row built before a card said who started its work. */
  readonly started?: readonly (readonly [string, Started])[];
  /** Absent in a row built before requests that share one need were read together. */
  readonly sets?: readonly (readonly [string, RequestSet])[];
}

export function heldJson(p: DeskParts): HeldJson {
  return {
    proposals: [...p.proposals],
    insights: [...p.insights],
    tasks: [...(p.tasks ?? [])],
    carried: [...(p.carried ?? [])],
    mentions: p.mentions.map((m) => ({ ...m, createdAt: m.createdAt.toISOString() })),
    orphan: p.orphan,
    closes: [...(p.closes ?? [])],
    freed: p.freed,
    weights: [...(p.weights ?? new Map<string, Weight>())],
    questions: [...(p.questions ?? new Map<string, Question>())],
    since: [...(p.since ?? new Map<string, string>())],
    gates: p.gates ?? [],
    plans: [...(p.plans ?? new Map<string, PlanFacts>())],
    holds: [...(p.holds ?? new Map<string, readonly string[]>())],
    proposalAsks: [...(p.proposalAsks ?? new Map<string, ProposalAsk>())],
    started: [...(p.started ?? new Map<string, Started>())],
    sets: [...(p.sets ?? new Map<string, RequestSet>())],
  };
}

export function partsOf(j: HeldJson): DeskParts {
  return { proposals: new Set(j.proposals), insights: new Set(j.insights), tasks: new Set(j.tasks ?? []), carried: new Set(j.carried ?? []), mentions: j.mentions.map((m) => ({ ...m, createdAt: new Date(m.createdAt) })), orphan: j.orphan, closes: new Set(j.closes ?? []), freed: j.freed, weights: new Map(j.weights), questions: new Map(j.questions), since: new Map(j.since ?? []), gates: j.gates, plans: new Map(j.plans ?? []), holds: new Map(j.holds ?? []), proposalAsks: new Map(j.proposalAsks ?? []), started: new Map(j.started ?? []), sets: new Map(j.sets ?? []) };
}

/** Whether the caller sees what the person's own sign-in sees, so the person's row is theirs to read: never a token scoped narrower, an app, or a read of restricted spaces. */
export function ownView(p: Principal): boolean {
  return !p.connector && !p.module && !p.mirror && !p.restrictedRead && (!p.token || p.token.kind === 'personal');
}

/** The newest feed position the caller is known to have written: in this request, their browser's last write, or their run's. */
export async function ownWrite(ctx: AppContext, p: Principal): Promise<number> {
  const here = currentWork()?.wrote ?? 0;
  if (!p.run) return here;
  const run = await ctx.db.query<{ position: string | null }>('select position from runs where org_id = $1 and id = $2', [p.orgId, p.run]);
  return Math.max(here, Number(run[0]?.position ?? 0));
}

export interface Held {
  readonly parts: DeskParts;
  readonly mine: Mine;
  /** The rows of the Desk the hub holds itself. */
  readonly count: number;
  /** How many of the person's agents hold a live claim. */
  readonly floor: number;
}

interface HeldRow {
  readonly desk: HeldJson | null;
  readonly open_work: Mine | null;
  readonly count: number | null;
  readonly floor: number | null;
  readonly position: string | null;
  readonly wanted: string | null;
  readonly own: boolean | null;
}

/** How long a person's page waits for their own write before it reads the row as kept: past the fold and a build, well under a second. */
const PAGE_CATCH_UP_MS = 500;

/** The reader's row, once it reaches their own write or as kept where a page's wait ran out; `now` never waits. Undefined when the caller reads the sources: not their own view, no row yet, or an agent's wait ran out. */
export async function heldDesk(ctx: AppContext, p: Principal, now = false): Promise<Held | undefined> {
  return once(`desk\n${p.userId}\n${ownView(p)}\n${now}`, ['desk_rows', 'item_rows', 'item_events', 'comments'], () => readHeld(ctx, p, now));
}

async function readHeld(ctx: AppContext, p: Principal, now: boolean): Promise<Held | undefined> {
  if (!ownView(p)) return undefined;
  const page = p.surface === 'browser';
  const end = Date.now() + (now ? 0 : page ? PAGE_CATCH_UP_MS : CATCH_UP_MS);
  const wrote = await ownWrite(ctx, p);
  // The fold that marks the reader's row wanted for their write runs before the bookmark passes it.
  const folded = now || (await reached(ctx.db, DESK_MODEL, wrote, end - Date.now()));
  if (!folded) ctx.log.info('desk.held.behind', { userId: p.userId, wrote, page });
  if (!folded && !page) return undefined;
  let row: HeldRow | undefined;
  const ready = await waitFor(async () => {
    row = (await ctx.db.query<HeldRow>('select d.desk, d.open_work, d.count, d.floor, d.position, w.user_id as wanted, w.own from (select $1::text as id) me left join desk_rows d on d.user_id = me.id left join desk_wanted w on w.user_id = me.id', [p.userId]))[0];
    if (!row?.desk) return true;
    return folded && (!row.wanted || (!row.own && Number(row.position) >= wrote));
  }, end - Date.now());
  if (!row?.desk || !row.open_work) {
    // Each read that finds no row reads every source: the Desk's slowest way, so it is logged.
    ctx.log.info('desk.held.none', { userId: p.userId });
    await wantDesks(ctx.db, p.orgId, [p.userId], true);
    return undefined;
  }
  if (!ready && !now) {
    ctx.log[page ? 'info' : 'warn']('desk.held.late', { userId: p.userId, wrote, position: Number(row.position), page });
    if (!page) return undefined;
  }
  return { parts: partsOf(row.desk), mine: row.open_work, count: Number(row.count), floor: Number(row.floor) };
}

/** The reader's Desk: their row, with the approvals another system holds as last read (VAN-5013), or read from the sources when they have no row to read. `now` reads the row as kept, with no wait for the reader's own write. */
export async function deskOf(ctx: AppContext, p: Principal, names: (slug: string) => string, now = false): Promise<{ desk: Desk; mine: Mine }> {
  const held = await heldDesk(ctx, p, now);
  if (!held) return readDesk(ctx, p, names);
  const elsewhere = await waitingElsewhere(ctx, p);
  return heldQueue(ctx, p, held, names, elsewhere ? { ...held.mine, elsewhere } : held.mine);
}

/** The items that ask the reader for something, by key, as their Inbox counts them: never what they only start, and never upkeep. */
export async function askedItems(ctx: AppContext, p: Principal): Promise<string[]> {
  const { desk } = await deskOf(ctx, p, (s) => s);
  return desk.rows.filter((r) => isAsk(r.lane) && ITEM_FORMS.has(r.form)).map((r) => r.key);
}

/** The Desk folded from the reader's row and their work, without what they snoozed (VAN-3141). */
export async function heldQueue(ctx: AppContext, p: Principal, held: Held, names: (slug: string) => string, work: Mine = held.mine): Promise<{ desk: Desk; mine: Mine }> {
  const m = await snoozeMine(ctx, p, work, held.parts);
  return { desk: deskQueue({ ...snoozeParts(held.parts, m), mine: m, me: await meOf(ctx, p), names }), mine: m };
}

/** The reader's own work (VAN-3024) from their row, with the approvals another system holds as last read; a page of another size is read from the sources. */
export async function openWork(ctx: AppContext, p: Principal, limit = MINE_PAGE): Promise<Mine> {
  const held = limit === MINE_PAGE ? await heldDesk(ctx, p) : undefined;
  if (!held) return snoozeMine(ctx, p, await mine(ctx, p, limit));
  const elsewhere = await waitingElsewhere(ctx, p);
  return asksPage(await snoozeMine(ctx, p, elsewhere ? { ...held.mine, elsewhere } : held.mine, held.parts), limit);
}
