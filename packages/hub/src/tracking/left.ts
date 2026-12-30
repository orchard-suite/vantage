/**
 * What is left of a run's handout (VAN-3131): the whole of what a person
 * handed one agent session, and whose turn each open piece is. A run
 * works its handout to the end; it stops only where the turn is a
 * person's (VAN-3129). The plugin's Stop hook reads this and sends the
 * session back to work while any piece is still the agent's. A run a
 * Start opened was handed the item it was started on.
 *
 * The items the handout started for the run are the seed (VAN-3211), then
 * the items it names (or its query's); the run takes them in their program's lineup. A parent brings its
 * open parts, and an item brings the open items it waits on, so handing
 * out an outcome hands out the work under it and the work it needs. A
 * part or a wait that answers to another owner stays out: it is that
 * owner's, and an item that waits on it is a person's turn.
 *
 * What the run built and has not shown is its own too, handed out or not
 * (`shown-work.ts`, VAN-3135): the picture of a screen it changed.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { findItem, reachOf, type Reach } from './access.ts';
import { isStep } from './links.ts';
import type { HandOut } from './handout.ts';
import { claimHolds } from './liveness.ts';
import { ownerKey, ownerLabels } from './owner.ts';
import { runQuery } from './query-read.ts';
import { criteriaOf } from './criteria.ts';
import { bodyOf } from './read.ts';
import { notShown } from './shown-work.ts';
import type { ItemState, Owner } from './state.ts';
import { turnOf, type Turn } from './turn.ts';
import { runWork } from './go-handout.ts';
import { inOneOrder, placesIn, streamKinds, type Place } from './next.ts';
import { workspaceById } from '../workspace-by-id.ts';

/** The most items one handout's closure reads: its seed with the parts and waits it brings. */
export const LEFT_MAX = 60;

/** An open piece of the handout, with why it stands where it does. */
export interface LeftItem {
  readonly key: string;
  readonly title: string;
  readonly url: string;
  readonly why: string;
}

export interface Left {
  /** What the run was handed, by name or in its words; absent when the run was handed nothing. */
  readonly handout?: string;
  /** Open pieces whose turn is this run's: build them, one after another. */
  readonly next: readonly LeftItem[];
  /** Open pieces that wait on other pieces of the same handout: they come after. */
  readonly after: readonly LeftItem[];
  /** Open pieces whose turn is a person's, or another run's: the run names them to its person. */
  readonly person: readonly LeftItem[];
  /** Items this run's commits changed that it has not shown: a screen with no picture, a showcase a person asked for, or a line only a picture or a live check meets. */
  readonly show: readonly LeftItem[];
  /** Pieces past LEFT_MAX, not read. */
  readonly more: number;
  /** Where the run's own pieces stand: each one's key and how many events it holds. It changes when the run acts on one. */
  readonly mark: string;
}

const NONE: Left = { next: [], after: [], person: [], show: [], more: 0, mark: '' };

interface Piece {
  readonly item: ItemState;
  readonly turn: Turn | undefined;
  readonly url: string;
  /** Another live run's claim, or holders who are not the person who handed it out. */
  readonly elsewhere?: string;
}

/** Whether a part or a wait joins the handout: it answers to nobody, or to the person who handed the work out. */
const theirs = (owner: Owner | null, by: string): boolean => !owner || (owner.kind === 'user' && owner.id === by);

/** The seed keys: the items the handout started for the run (VAN-3172 point 2), then the items it names, then its query's. */
async function seedOf(ctx: AppContext, p: Principal, run: string, h: HandOut): Promise<string[]> {
  const keys = [...(await runWork(ctx.dbRead, p.orgId, run)), ...(h.items ?? [])];
  if (h.query) keys.push(...(await runQuery(ctx, p, h.query, { limit: LEFT_MAX })).rows.map((r) => r.key));
  return [...new Set(keys)];
}

/** What a run a Start opened was handed: the item its conversation was started on (VAN-3131). */
async function startedOn(ctx: AppContext, p: Principal, run: string): Promise<HandOut | undefined> {
  const s = await maybe<{ key: string; at: Date }>(
    ctx.dbRead,
    `select i.key, c.created_at as at from runs r join sprout_hosted h on h.session = coalesce(r.seat ->> 'thread', r.seat ->> 'session') join sprout_conversations c on c.id = h.conversation_id and c.org_id = r.org_id and c.user_id = r.user_id join items i on i.id = c.item_id
      where r.org_id = $1 and r.id = $2 and c.works = 'start' order by c.created_at desc limit 1`,
    [p.orgId, run],
  );
  return s && { words: 'Work this item to done.', name: `Start on ${s.key}`, items: [s.key], by: p.userId, at: s.at.toISOString() };
}

/** What is left of a run, read as the run's own person: of its handout, and what it built and has not shown. */
export async function leftOf(ctx: AppContext, p: Principal, run: string): Promise<Left> {
  const row = await maybe<{ handout: HandOut | null; user_id: string | null; started_at: Date }>(ctx.dbRead, 'select handout, user_id, started_at from runs where org_id = $1 and id = $2', [p.orgId, run]);
  if (!row || row.user_id !== p.userId) return NONE;
  const reach = await reachOf(ctx, p);
  const h = row.handout ?? (await startedOn(ctx, p, run));
  const left = h ? await handedOut(ctx, p, run, h, reach) : NONE;
  const shown = await notShown(ctx, p, run, row.started_at, reach);
  return shown.items.length ? { ...left, show: shown.items, mark: [left.mark, shown.mark].filter(Boolean).join(' ') } : left;
}

async function handedOut(ctx: AppContext, p: Principal, run: string, h: HandOut, reach: Reach): Promise<Left> {
  const queue = await seedOf(ctx, p, run, h);
  const seen = new Set<string>(queue);
  const pieces: Piece[] = [];
  const parents = new Set<string>();
  let more = 0;
  while (queue.length) {
    const key = queue.shift()!;
    if (pieces.length >= LEFT_MAX) {
      more += 1;
      continue;
    }
    const f = await findItem(ctx, p, key, reach).catch(() => undefined);
    if (!f || f.item.class === 'done') continue;
    const { item } = f;
    // A parked item is out of the work, unless a question is open on it: then it waits on its person (VAN-3137).
    const asked = item.questions.length > 0;
    if (item.class === 'parked' && !asked) continue;
    const brought = await ctx.dbRead.query<{ key: string; owner_kind: Owner['kind'] | null; owner_id: string | null }>(
      `select i.key, i.owner_kind, i.owner_id from items i
        where i.org_id = $1 and i.class <> 'done'
          and (i.parent_id = $2 or i.id = any($3::text[]))
        order by i.number`,
      [p.orgId, item.id, item.links.filter((l) => l.rel === 'waits-on' && !l.target.includes(':')).map((l) => l.target)],
    );
    for (const b of brought) {
      if (seen.has(b.key) || !theirs(b.owner_kind && b.owner_id ? { kind: b.owner_kind, id: b.owner_id } : null, h.by)) continue;
      seen.add(b.key);
      queue.push(b.key);
    }
    const parent = item.links.find((l) => l.rel === 'part-of')?.target;
    // A step is its person's and never carries its parent (VAN-3139): the parent shows as waiting on it.
    if (parent && !isStep(f.kind)) parents.add(parent);
    const owner = item.owner ? ((await ownerLabels(ctx.dbRead, [item.owner])).get(ownerKey(item.owner)) ?? 'its owner') : null;
    const live = item.claim && (await claimHolds(ctx.dbRead, item.orgId, item.claim)) ? item.claim : undefined;
    const elsewhere = asked ? undefined : live && live.run !== run ? (live.agentId ? 'another run holds it' : 'a person holds it') : item.holders.some((x) => x !== h.by && x !== p.userId) ? 'someone else holds it' : undefined;
    const criteria = criteriaOf(await bodyOf(ctx, item), item.ticks);
    const turn: Turn | undefined = await turnOf(ctx, { item, def: f.kind.definition, owner, asker: null, holders: [], criteria });
    const ws = await workspaceById(ctx.dbRead, item.workspaceId);
    pieces.push({ item, turn, url: `${ctx.config.PUBLIC_URL}/w/${encodeURIComponent(ws?.slug ?? '')}/work/${encodeURIComponent(item.key)}`, ...(elsewhere ? { elsewhere } : {}) });
  }
  const open = new Set(pieces.map((x) => x.item.key));
  const next: LeftItem[] = [];
  const marks: string[] = [];
  const after: LeftItem[] = [];
  const person: LeftItem[] = [];
  for (const x of pieces) {
    // A parent whose open parts are in the order is carried by them; it comes back once they are done.
    if (parents.has(x.item.id)) continue;
    const one = (why: string): LeftItem => ({ key: x.item.key, title: x.item.title, url: x.url, why });
    if (x.elsewhere) person.push(one(x.elsewhere));
    else if (!x.turn) continue;
    // A person's turn, or the hub's when only proof moves it on: never the run's to work.
    // A check by a second agent is never the run's that built it (VAN-3152).
    else if (x.turn.whose === 'person' || x.turn.whose === 'proof' || x.turn.checker) person.push(one(x.turn.text));
    else if (x.turn.whose === 'waits') (x.turn.waits?.every((k) => open.has(k)) ? after : person).push(one(x.turn.text));
    else {
      next.push(one(x.turn.text));
      marks.push(`${x.item.key}:${x.item.events}`);
    }
  }
  // The run takes its pieces in their program's lineup, so a reorder on the Schedule changes what it takes next (VAN-5055).
  const ids = new Map(pieces.map((x) => [x.item.key, x.item.id]));
  const places = next.length > 1 ? await placesIn(ctx.dbRead, p.orgId, await streamKinds(ctx.dbRead, p.orgId), [...ids.values()]) : new Map<string, Place>();
  return { handout: h.name ?? h.words, next: inOneOrder(next, (x) => places.get(ids.get(x.key)!)), after, person, show: [], more, mark: marks.sort().join(' ') };
}
