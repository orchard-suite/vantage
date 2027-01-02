/**
 * Where a start stands before its builder takes the item: opening on its
 * machine, for the first time or again with why the last turn stopped, in
 * line behind a full limit, waiting for its machine to wake, or failed,
 * with why. It is worked out on read, never stored, from what
 * the start itself wrote, so it holds from the moment a person's press is
 * saved and is gone once a run holds the item:
 *
 * - The conversation a Start opened on the item says its machine, and
 *   whether that machine is away.
 * - The item's go says the rest. Its `held` names the limit a full fuse
 *   holds it behind, in the line the gos make; the newest mark the check
 *   wrote on the item since the go says it started it (`started`), or
 *   could not (`failed`). With no mark yet, the check has not run since
 *   the press, so the two limits are read here: a press past a full one is
 *   in line at once.
 */
import { inHand } from '../sprout/chat-step.ts';
import type { Starting } from '@vantage/layout';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { SHARED_HOST } from '../sprout/hosts.ts';
import { WAITS } from './facts.ts';
import { reached } from './budget.ts';
import { buildersStanding, type Limit } from './fuse.ts';
import { machineOf } from './go-acts.ts';
import { LINE_ORDER, MACHINE, NUDGE_MINUTES, seatOf, type Go } from './go.ts';
import { stopWords, type Ending } from './stop-words.ts';
import { asksOf } from './question-shape.ts';
import { STARTS, whoStarts, type Yes } from '../starters.ts';

/** One item a full limit holds: which limit, as `spend` or `builders/<scope>`. */
export interface Held {
  readonly key: string;
  readonly limit: Limit;
}

/** One item's start. */
export interface ItemStart {
  readonly starting: Starting;
}

/** No run took the item up or let go of it since `at`. */
const untouched = (at: string): string => `not exists (select 1 from item_events x where x.item_id = i.id and x.type in ('claimed', 'released', 'run-ended') and x.at > ${at})`;

interface OpenedRow {
  readonly id: string;
  readonly host: string;
  readonly away: boolean;
  /** Nothing took the item up since it opened. */
  readonly untouched: boolean;
}

interface CarriedRow {
  readonly id: string;
  readonly key: string;
  readonly scope: string | null;
  readonly org_id: string;
  readonly go: Go;
  readonly waits: boolean;
  readonly mark: 'started' | 'failed' | null;
  readonly why: string | null;
  /** The mark, or the go itself, is new enough for its machine to still be on its way. */
  readonly fresh: boolean;
  readonly space: string;
  /** Whoever gave it may not start builders in its space, on a go the check has not carried yet: it asks for a yes. */
  readonly barred: boolean;
  /** Nothing took the item up since the mark. */
  readonly untouched: boolean;
  /** How the item's last builder left it, when it left it unfinished moments ago and nothing took the item up since. */
  readonly ending: Ending | null;
}

/** The newest mark the check wrote on the item (aliased `i`) since its go. */
const MARK = `select t.at, t.data -> 'failed' ->> i.id as why, case when t.data -> 'failed' ? i.id then 'failed' else 'started' end as mark
                from item_events t where t.item_id = i.id and t.type = 'told' and (t.data -> 'started' ? i.id or t.data -> 'failed' ? i.id) and t.position > (i.go ->> 'position')::bigint
               order by t.position desc limit 1`;

/**
 * Where each of these items' starts stands, by item id; an item nobody
 * started, one a run or a person holds, and one that asks a question have
 * none; the question for the yes a start waits on is that start's own step. One statement reads the conversations and one the gos, sent as
 * one trip, whatever the number of items. Both read the organization's
 * few open starts and gos by their own conditions and keep the asked
 * items here, so a read of every open item never sends every id.
 */
export async function startingOf(ctx: AppContext, db: Db, orgId: string, itemIds: readonly string[]): Promise<Map<string, ItemStart>> {
  if (!itemIds.length) return new Map();
  return (await startingAny(ctx, db, orgId))(itemIds);
}

/** The same for a page that learns its items beside these reads: they are sent at once, and asked by id when the items are known. */
export async function startingAny(ctx: AppContext, db: Db, orgId: string): Promise<(itemIds: readonly string[]) => Promise<Map<string, ItemStart>>> {
  const FREE = `i.class in ('not-started', 'in-progress') and i.holders = '[]'::jsonb and (i.claim_until is null or i.claim_until <= now()) and not ${asksOf('i')}`;
  const [opened, carried] = await Promise.all([
    db.query<OpenedRow>(
      `select distinct on (i.id) i.id, c.host, h.away, ${untouched('c.created_at')} as untouched
         from items i join sprout_conversations c on c.item_id = i.id and c.org_id = $1 and c.works = 'start' and ${inHand()} join sprout_hosted h on h.conversation_id = c.id
        where i.org_id = $1 and ${FREE}
          and (c.state in ('working', 'waiting') or (c.state <> 'failed' and exists (select 1 from sprout_queue q where q.conversation_id = c.id and q.state in ('queued', 'taken'))))
        order by i.id, c.created_at desc`,
      [orgId],
    ),
    db.query<CarriedRow>(
      `select i.id, i.key, coalesce(i.scope, w.scope) as scope, i.org_id, i.go, i.workspace_id as space, ${WAITS} as waits,
              (not (i.go ? 'move') and not (i.go ? 'held') and not ${STARTS("(i.go ->> 'by')")}) as barred,
              m.mark, m.why, coalesce(m.at, (i.go ->> 'at')::timestamptz) > now() - make_interval(mins => ${NUDGE_MINUTES}) as fresh, ${untouched("coalesce(m.at, (i.go ->> 'at')::timestamptz)")} as untouched,
              (select case when e.type in ('released', 'run-ended') and e.at > now() - make_interval(mins => ${NUDGE_MINUTES}) then e.data end from item_events e where e.item_id = i.id and e.type in ('claimed', 'released', 'run-ended') order by e.position desc limit 1) as ending
         from items i join workspaces w on w.id = i.workspace_id left join lateral (${MARK}) m on true
        where i.org_id = $1 and i.go is not null and not coalesce((i.go ->> 'walkIn')::boolean, false) and not coalesce((i.go ->> 'paused')::boolean, false) and ${FREE}`,
      [orgId],
    ),
  ]);
  const at = new Map(opened.map((r) => [r.id, r]));
  const gos = new Map(carried.map((r) => [r.id, r]));
  return async (itemIds) => {
    const out = new Map<string, ItemStart>();
    const asked = new Set(itemIds);
    let line: Held[] | undefined;
    let who: Map<string, Yes> | undefined;
    const room = roomFor(ctx, db, orgId);
    for (const id of new Set([...at.keys(), ...gos.keys()])) {
      if (!asked.has(id)) continue;
      const r = gos.get(id);
      const c = at.get(id);
      // One a run already worked in is starting again only when its check says so: its person may only be writing in it.
      if (c && (c.untouched || (r?.mark === 'started' && r.untouched))) {
        out.set(id, { starting: againOf(openedOn(c), r) });
        continue;
      }
      if (!r) continue;
      if (r.barred || r.go.held === 'right') {
        who ??= await whoStarts(db, [...gos.values()].filter((g) => asked.has(g.id) && (g.barred || g.go.held === 'right')).map((g) => g.space));
        out.set(id, { starting: { step: 'asked', who: who.get(r.space)?.who ?? 'a Platform admin' } });
        continue;
      }
      const held = r.go.held ? { key: r.key, limit: r.go.held as Limit } : undefined;
      if (held) line ??= await lineOf(db, orgId);
      const starting = await carriedStart(ctx, r, held && line ? { held, line } : undefined, room);
      if (starting) out.set(id, { starting: againOf(starting, r) });
    }
    return out;
  };
}

/** A start that follows a builder's stop says so, with why it stopped. */
function againOf(s: Starting, r: Pick<CarriedRow, 'ending'> | undefined): Starting {
  const why = s.step === 'opening' && r?.ending ? stopWords(r.ending) : undefined;
  return s.step === 'opening' && why ? { ...s, again: why } : s;
}

const openedOn = (c: OpenedRow): Starting => {
  const on = c.host === SHARED_HOST ? 'the shared host' : c.host;
  return c.away ? { step: 'asleep', on } : { step: 'opening', on };
};

/** Every item a full limit holds, across the open gos, in the order they start. */
async function lineOf(db: Db, orgId: string): Promise<Held[]> {
  return db.query<Held>(`select g.key, g.go ->> 'held' as "limit" from items g where g.org_id = $1 and g.go ? 'held' and g.class in ('not-started', 'in-progress') order by ${LINE_ORDER}`, [orgId]);
}

/** The place a start the check has not carried yet takes in line behind a full limit; none while there is room for it. */
type Room = (r: Pick<CarriedRow, 'scope' | 'go' | 'space'>) => Promise<Starting | undefined>;

/** Gives out the room both limits leave, in the order asked. It reads nothing until a start asks. */
function roomFor(ctx: AppContext, db: Db, orgId: string): Room {
  const left = new Map<string | null, number>();
  const spent = new Map<string, boolean>();
  let behind = 0;
  return async (r) => {
    const by = `${r.go.by} ${r.space}`;
    if (!spent.has(by)) spent.set(by, (await reached(ctx.db, orgId, { personId: r.go.by, spaceId: r.space })) !== undefined);
    if (spent.get(by)) return { step: 'line', why: 'spend', place: ++behind };
    if (!left.has(r.scope)) {
      const b = await buildersStanding(db, orgId, r.scope);
      left.set(r.scope, b.of === undefined ? Infinity : b.of - b.at);
    }
    const n = left.get(r.scope)!;
    left.set(r.scope, n - 1);
    return n > 0 ? undefined : { step: 'line', why: 'builders', place: ++behind };
  };
}

/** What an item's go says of its start, with no conversation opened on it. */
async function carriedStart(ctx: AppContext, r: CarriedRow, limit: { readonly held: Held; readonly line: readonly Held[] } | undefined, room: Room): Promise<Starting | undefined> {
  if (limit?.held.limit === 'lock') return { step: 'locked' };
  if (limit?.held.limit === 'review') return { step: 'review' };
  if (limit) return { step: 'line', why: limit.held.limit === 'spend' ? 'spend' : 'builders', place: limit.line.filter((h) => h.limit === limit.held.limit).findIndex((h) => h.key === limit.held.key) + 1 };
  // Its builder's turn ended moments ago, and the check starts it again: it never reads as nobody's between the two (VAN-3131).
  if (!r.untouched) return r.mark === 'started' && !r.waits && r.ending?.type === 'released' && (r.ending.how === 'rested' || r.ending.how === 'restarted') ? opening(ctx, r) : undefined;
  if (r.mark === 'failed') return { step: 'failed', why: r.why ?? 'its builder did not open' };
  // A go the check has not carried yet has no move; one it has starts only what it marked.
  const pressed = r.mark === null && r.go.move === undefined;
  if (!r.fresh || (r.mark !== 'started' && !(pressed && !r.waits))) return undefined;
  const waits = pressed ? await room(r) : undefined;
  return waits ?? opening(ctx, r);
}

/** The builder on its way, and the machine it opens on. */
async function opening(ctx: AppContext, r: CarriedRow): Promise<Starting | undefined> {
  if (seatOf(r.go) !== MACHINE) return { step: 'opening' };
  // With no machine to open on, the hub starts nothing: the conversation that started it does.
  const on = await machineOf(ctx, r.org_id, r.go.from, { orgId: r.org_id, userId: r.go.by });
  if (!on) return undefined;
  return { step: 'opening', on };
}

/** The items whose builder's conversation failed before any run took the item up, each with why, where no mark says so yet. */
export async function failedStarts(db: Db, itemIds: readonly string[]): Promise<Map<string, string>> {
  if (!itemIds.length) return new Map();
  const rows = await db.query<{ id: string; why: string | null }>(
    `select i.id, (select e.body ->> 'error' from sprout_events e where e.conversation_id = c.id and e.body ->> 'kind' = 'turn.ended' order by e.seq desc limit 1) as why
       from items i
       join lateral (${MARK}) m on m.mark = 'started'
       join lateral (select c.id, c.state, c.state_at from sprout_conversations c where c.item_id = i.id and c.works = 'start' order by c.created_at desc limit 1) c on c.state = 'failed' and c.state_at >= m.at - interval '1 minute'
      where i.id = any($1::text[]) and i.go is not null and i.class in ('not-started', 'in-progress') and ${untouched('m.at')}`,
    [[...itemIds]],
  );
  return new Map(rows.map((r) => [r.id, whyOf(r.why ?? 'its first turn failed')]));
}

/** The most of a reason one line shows. */
const WHY_MAX = 300;
/** Why a start failed, as the end of a sentence. */
export const whyOf = (text: string): string => {
  const t = text.trim().replace(/[.\s]+$/, '');
  return t.length > WHY_MAX ? `${t.slice(0, WHY_MAX - 1).trimEnd()}…` : t;
};
