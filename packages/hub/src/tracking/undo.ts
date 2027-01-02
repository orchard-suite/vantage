/**
 * Undo a run in one act (VAN-3054). Every change a run made, or the ones a
 * person picks, is reversed by a new event (VAN-3006): nothing is erased,
 * and the history keeps both. A change someone else made since to the same
 * field is shown and left alone, unless the person names it. A move goes
 * back only where the lifecycle draws the move and the gate lets the person
 * make it. Talk on the item (notes, files, the run's own record and claims)
 * stays as it was. Each item an undo touches takes a note naming the run.
 * A tick opens its line again, and a move the hub made in the same write
 * as one of the run's changes (the finish a last tick earned) goes back
 * with it. A close the lifecycle draws no way straight back from (a task
 * dropped while it was in progress) goes back through the state it reopens
 * to, one drawn move after the other.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { ulid } from '../decisions/ulid.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { clockOf } from '../day.ts';
import { classOf, type KindDef } from './kinds.ts';
import { checkMove, membersOf, namedBy, type Members } from './gate.ts';
import { groundOf } from './ground.ts';
import { findItem, type Found } from './access.ts';
import { logOf } from './store.ts';
import { commit, repeat, type Pending, type WriteAnswer } from './write.ts';
import { CONFIDENCE_LABELS } from './goal-owner.ts';
import { replay, type EventData, type ItemState } from './state.ts';
import { routineOfRun } from './routine.ts';
import { eventOf, keyed } from '../models/event-keys.ts';
import { overrides } from '../roles.ts';
import { agentAct, usedGrant } from '../grants/write.ts';
import type { Grant } from '../grants/store.ts';

/** The most of a run's changes one undo reverses; the answer names the call for the rest. */
export const UNDO_MAX = 200;

/** One change a run made, as an undo sees it. */
export interface UndoChange {
  readonly position: number;
  readonly key: string;
  readonly what: string;
  /** The event that reverses it, when it can be reversed now. */
  readonly reverse?: EventData;
  /** The move that comes before `reverse`, where the way back takes two. */
  readonly through?: EventData;
  /** Someone changed the same field since: who and when. It is undone only when named. */
  readonly since?: string;
  /** Why it cannot be undone. */
  readonly cannot?: string;
  /** The hub's earlier moves in the same write, taken back with this one. */
  readonly also?: readonly number[];
}

type Row = { position: string; item_id: string; key: string; data: EventData; at: Date };

/**
 * The hub's moves in one write, folded into one move per item: from where
 * the first left to where the last stood. A finish a last tick earned may
 * take the hub more than one move, and it goes back as one.
 */
function foldHub(hub: readonly Row[]): (Row & { also: number[] })[] {
  const groups = new Map<string, Row[]>();
  for (const r of hub) {
    const k = `${r.item_id} ${r.at.toISOString()}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  return [...groups.values()].map((g) => {
    const sorted = [...g].sort((a, b) => Number(a.position) - Number(b.position));
    const first = sorted[0]!;
    const last = sorted.at(-1)!;
    const data = first.data.type === 'moved' && last.data.type === 'moved' ? { ...last.data, from: first.data.from } : last.data;
    return { ...last, data, also: sorted.slice(0, -1).map((r) => Number(r.position)) };
  });
}

/** The fields an event changes, so a later change to one of them shows. */
function fields(d: EventData): string[] {
  switch (d.type) {
    case 'changed':
      return [...(d.title !== undefined ? ['title'] : []), ...Object.keys(d.labels ?? {}).map((k) => `label:${k}`), ...(d.revision !== undefined ? ['revision'] : []), ...(d.bodyId !== undefined ? ['body'] : [])];
    case 'relabeled':
      return Object.keys(d.labels).map((k) => `label:${k}`);
    case 'measured':
      return ['label:current'];
    case 'attested':
      return ['label:attested'];
    case 'confidence':
      return CONFIDENCE_LABELS.map((k) => `label:${k}`);
    case 'moved':
    case 'restated':
      return ['state'];
    case 'held':
    case 'released':
    case 'claimed':
      return [`holder:${d.userId}`];
    case 'watched':
    case 'unwatched':
      return [`watch:${d.userId}`];
    case 'ticked':
    case 'unticked':
      return [`tick:${d.text}`];
    case 'linked':
    case 'unlinked':
      return [`link:${d.rel}:${d.target}`];
    case 'assigned':
      return ['owner'];
    case 'delegated':
      return ['delegate'];
    case 'scoped':
      return ['scope'];
    case 'placed':
      return ['rank'];
    case 'planned':
      return ['plan'];
    case 'tagged':
      return ['tags'];
    case 'allocated':
      return ['shares'];
    case 'mirrored':
    case 'erased':
      return ['*'];
    case 'discarded':
    case 'restored':
      return ['discarded'];
    case 'showcased':
      return ['showcase'];
    default:
      return [];
  }
}

const what = (d: EventData, keys: ReadonlyMap<string, string>): string => {
  switch (d.type) {
    case 'changed':
      return `changed ${fields(d).map((f) => f.replace(/^label:/, '')).join(', ')}`;
    case 'moved':
      return `moved ${d.from} → ${d.to}`;
    case 'linked':
    case 'unlinked':
      return `${d.type} ${d.rel} ${keys.get(d.target) ?? d.target}`;
    default:
      return d.type;
  }
};

/** The event that reverses `d`, from the item as it stood before it; or why there is none. */
function reversal(d: EventData, before: ItemState, def: KindDef, now: ItemState, note: string): EventData | { cannot: string } | undefined {
  switch (d.type) {
    case 'changed': {
      if (d.bodyId !== undefined && before.bodyId === null) return { cannot: 'it wrote the first body, and a body is never taken back to none; patch it by hand' };
      const labels = d.labels ? Object.fromEntries(Object.keys(d.labels).map((k) => [k, before.labels[k] ?? null])) : undefined;
      return { type: 'changed', ...(d.title !== undefined ? { title: before.title } : {}), ...(labels ? { labels } : {}), ...(d.revision !== undefined && before.revision !== null ? { revision: before.revision } : {}), ...(d.bodyId !== undefined && before.bodyId ? { bodyId: before.bodyId } : {}) };
    }
    case 'measured':
      return { type: 'changed', labels: { current: before.labels['current'] ?? null } };
    case 'attested':
      return { type: 'changed', labels: { attested: before.labels['attested'] ?? null } };
    case 'confidence':
      return { cannot: "confidence is its owner's own word; the owner says it again on the goal's page" };
    case 'checkpoint':
      return { cannot: "a checkpoint's words are its person's own; they write the field again on their pack" };
    case 'moved': {
      const cls = classOf(def, d.from);
      if (!cls) return { cannot: `${d.from} is no longer a state of its kind` };
      return { type: 'moved', from: now.state, to: d.from, class: cls, note };
    }
    case 'created': {
      const drop = def.moves.find((m) => m.from === now.state && classOf(def, m.to) === 'parked');
      return drop ? { type: 'moved', from: now.state, to: drop.to, class: 'parked', note } : { cannot: `the run filed it, and its lifecycle draws no move from ${now.state} that parks it; drop it by hand` };
    }
    case 'held':
      return { type: 'released', userId: d.userId };
    case 'linked':
      return { type: 'unlinked', rel: d.rel, target: d.target };
    case 'unlinked':
      return { type: 'linked', rel: d.rel, target: d.target };
    case 'assigned':
      return { type: 'assigned', owner: before.owner };
    case 'delegated':
      return { type: 'delegated', to: before.delegate, ...(before.heldBack ? { held: true as const } : {}) };
    case 'scoped':
      return { type: 'scoped', scope: before.scope };
    case 'placed':
      return { type: 'placed', rank: before.rank };
    case 'tagged':
      return { type: 'tagged', tags: before.tags, ...(d.removed ? { added: d.removed } : {}), ...(d.added ? { removed: d.added } : {}) };
    case 'allocated':
      return { type: 'allocated', shares: before.shares };
    case 'planned':
      return { type: 'planned', plan: before.plan, named: d.was ?? d.named, ...(d.was ? { was: d.named } : {}), ...(d.moved ? { moved: true as const } : {}) };
    case 'ticked':
      return { type: 'unticked', text: d.text, note };
    case 'watched':
      // An asker's own watch is part of the filing: dropping the request tells them so.
      if (d.asked) return undefined;
      return { type: 'unwatched', userId: d.userId };
    case 'unwatched':
      return { type: 'watched', userId: d.userId };
    case 'showcased':
      if (d.verdict === 'asked') return now.showcase?.ask ? { type: 'showcased', verdict: 'unasked', by: 'person', version: d.version } : undefined;
      if (d.verdict === 'unasked') return { type: 'showcased', verdict: 'asked', ...(before.showcase?.ask?.audience ? { audience: before.showcase.ask.audience } : {}), by: 'person', version: d.version };
      // A person takes the run's page away, and no job puts one back; a run's verdict of none stays.
      return d.verdict === 'made' ? { type: 'showcased', verdict: 'none', reason: 'removed by a person', by: 'person', version: d.version, removed: true } : undefined;
    default:
      // Talk, files, and the run's own claims and record stay as they were.
      return undefined;
  }
}

/** Whether the caller may undo the run: its person, the grantor of the delegation whose job fired it, or an admin; an agent only under its person's grant, which it answers. */
async function mayUndo(ctx: AppContext, p: Principal, run: string): Promise<Grant | null> {
  const grant = await agentAct(ctx, p, 'undo-run', "undoing a run is a person's act; an agent or an app never makes it");
  const r = await maybe<{ user_id: string | null }>(ctx.db, 'select user_id from runs where org_id = $1 and id = $2', [p.orgId, run]);
  if (!r) throw new HttpError(404, `no run ${run}; vantage_read runs/~ lists the runs in your spaces`);
  if (overrides(p) || r.user_id === p.userId) return grant;
  const fired = await routineOfRun(ctx.db, p.orgId, run);
  const grantor = fired ? (await maybe<{ granted_by: string }>(ctx.db, 'select granted_by from standing_delegations where id = $1', [fired.routine.delegationId]))?.granted_by : undefined;
  if (grantor !== p.userId) throw forbidden(`run ${run} is undone by the person it acted for, the person whose delegation set it to work, or an admin`);
  return grant;
}

interface Item {
  readonly found: Found;
  readonly members: Members;
  now: ItemState;
}

/** The open state a closed item passes on its way back to `to`: the lifecycle draws the move out of its close and the move on from there, and the person may make both. */
function stepBack(def: KindDef, it: Item, to: string, opts: Parameters<typeof checkMove>[5]): string | undefined {
  const shut = (cls: ItemState['class'] | undefined): boolean => cls === 'done' || cls === 'parked';
  if (!shut(it.now.class) || shut(classOf(def, to))) return undefined;
  return def.moves.find((m) => {
    const cls = classOf(def, m.to);
    return m.from === it.now.state && cls !== undefined && !shut(cls) && checkMove(def, it.now, m.to, it.found.caller, it.members, opts).ok && checkMove(def, { ...it.now, state: m.to, class: cls }, to, it.found.caller, it.members, opts).ok;
  })?.to;
}

/** How far an undo reaches: one item of the run's alone, its ticks or its moves alone, and whether the caller's leave is already shown (the person's own act on their Desk). */
export interface UndoScope {
  readonly item?: string | undefined;
  readonly only?: 'ticked' | 'moved' | undefined;
  readonly vouched?: boolean | undefined;
}

/** What undoing the run would do, change by change, newest first. `picked` names positions to undo even where someone changed the field since. */
export async function undoPlan(ctx: AppContext, p: Principal, run: string, picked?: readonly number[], scope: UndoScope = {}): Promise<{ changes: UndoChange[]; items: Map<string, Item>; more: number; grant: Grant | null }> {
  const grant = scope.vouched ? null : await mayUndo(ctx, p, run);
  const own = await ctx.db.query<{ position: string; item_id: string; key: string; data: EventData; at: Date }>(
    `select e.position, e.item_id, i.key, e.data, e.at from ${keyed('$1', "'run:' || $2::text")} k ${eventOf('k', 'e')} join items i on i.id = e.item_id
      where ($3::text is null or e.item_id = $3) and ($4::text is null or e.type = $4 or ($4 = 'moved' and e.data ? 'onMove')) and not exists (select 1 from undone_events u where u.event_id = e.id) order by e.position desc limit ${UNDO_MAX + 1}`,
    [p.orgId, run, scope.item ?? null, scope.only ?? null],
  );
  // The hub's moves in the same write as one of the run's changes: an event's time is its transaction's. The two are compared in the database, whose times are finer than a Date's.
  const ticks = own.filter((r) => r.data.type === 'ticked');
  const hub = ticks.length
    ? await ctx.db.query<Row>(
        `select e.position, e.item_id, i.key, e.data, e.at from item_events e join items i on i.id = e.item_id
          where e.item_id = any($1::text[]) and exists (select 1 from item_events t where t.position = any($2::bigint[]) and t.item_id = e.item_id and t.at = e.at) and e.actor_kind = 'system' and (e.type = 'moved' or e.data ? 'onMove') and not exists (select 1 from undone_events u where u.event_id = e.id)`,
        [[...new Set(ticks.map((r) => r.item_id))], ticks.map((r) => r.position)],
      )
    : [];
  const planned = new Set([...own, ...hub].map((r) => Number(r.position)));
  // What the hub's moves set goes back beside them, each a change of its own.
  const folded = [...foldHub(hub.filter((r) => r.data.type === 'moved')), ...hub.filter((r) => r.data.type !== 'moved')];
  const also = new Map(folded.map((r) => [Number(r.position), 'also' in r ? (r.also as number[]) : []]));
  const rows = [...own, ...folded].sort((a, b) => Number(b.position) - Number(a.position));
  const more = Math.max(0, own.length - UNDO_MAX);
  const items = new Map<string, Item>();
  const logs = new Map<string, Awaited<ReturnType<typeof logOf>>>();
  const runs = new Map<number, string | null>();
  const changes: UndoChange[] = [];
  const targets = rows.flatMap((r) => (r.data.type === 'linked' || r.data.type === 'unlinked' ? [r.data.target] : []));
  const keys = new Map(targets.length ? (await ctx.db.query<{ id: string; key: string }>('select id, key from items where id = any($1::text[])', [targets])).map((x) => [x.id, x.key]) : []);
  for (const r of rows.slice(0, UNDO_MAX)) {
    const position = Number(r.position);
    if (!items.has(r.item_id)) {
      const found = await findItem(ctx, p, r.key);
      items.set(r.item_id, { found, members: await membersOf(ctx.db, p.orgId, found.kind.definition), now: found.item });
      logs.set(r.item_id, await logOf(ctx.db, r.item_id));
      for (const e of await ctx.db.query<{ position: string; run: string | null }>('select position, run from item_events where item_id = $1', [r.item_id])) runs.set(Number(e.position), planned.has(Number(e.position)) ? run : e.run);
    }
    const it = items.get(r.item_id)!;
    const log = logs.get(r.item_id)!;
    const touched = fields(r.data);
    const base = { position, key: r.key, what: what(r.data, keys), ...(also.get(position)?.length ? { also: also.get(position)! } : {}) };
    const rev = reversal(r.data, replay(log.filter((e) => e.position < position), p.orgId) ?? it.now, it.found.kind.definition, it.now, `undoing run ${run}`);
    if (!rev) continue;
    if ('cannot' in rev) {
      changes.push({ ...base, cannot: rev.cannot });
      continue;
    }
    const later = log.find((e) => e.position > position && runs.get(e.position) !== run && fields(e.data).some((f) => f === '*' || touched.includes(f) || touched.includes('*')));
    const since = later ? `changed since at ${clockOf(later.at)}${later.by === 'person' ? ' by a person' : later.by === 'agent' ? ' by another run' : later.by === 'token' ? ' by a key' : later.by === 'import' ? ' by an import' : ''}` : undefined;
    if (since && !picked?.includes(position)) {
      changes.push({ ...base, since });
      continue;
    }
    if (rev.type !== 'moved' && it.found.caller.role !== 'author') {
      changes.push({ ...base, cannot: "you do not write its space; a person who does undoes it" });
      continue;
    }
    let reverse: EventData = rev;
    let through: EventData | undefined;
    if (rev.type === 'moved') {
      const def = it.found.kind.definition;
      const opts = { note: `undoing run ${run}`, ground: await groundOf(ctx, it.now) };
      const gate = checkMove(def, it.now, rev.to, it.found.caller, it.members, opts);
      // A finish the hub made goes back by the reopen the lifecycle draws when it draws no way straight back; the hub then settles the item where its proof and its holders say.
      const reopen = !gate.ok && also.has(position) && it.now.class === 'done' ? def.moves.find((m) => m.from === it.now.state && classOf(def, m.to) !== 'done' && checkMove(def, it.now, m.to, it.found.caller, it.members, opts).ok) : undefined;
      const mid = !gate.ok && !reopen ? stepBack(def, it, rev.to, opts) : undefined;
      if (!gate.ok && !reopen && !mid) {
        changes.push({ ...base, cannot: gate.why });
        continue;
      }
      const back = reopen ? { ...rev, to: reopen.to, class: classOf(def, reopen.to)! } : mid ? { ...rev, from: mid } : rev;
      reverse = back;
      if (mid) through = { ...rev, to: mid, class: classOf(def, mid)! };
      it.now = { ...it.now, state: back.to, class: back.class };
    }
    changes.push({ ...base, reverse, ...(through ? { through } : {}), ...(since ? { since } : {}) });
  }
  return { changes, items, more, grant };
}

/** The plan in lines, for a preview and for the answer of an undo. */
export function planLines(run: string, changes: readonly UndoChange[], more: number, done: boolean): string[] {
  const doing = changes.filter((c) => c.reverse);
  const left = changes.filter((c) => !c.reverse && c.since);
  const cannot = changes.filter((c) => c.cannot);
  const out = [`${done ? 'undid' : 'would undo'} ${doing.length} change${doing.length === 1 ? '' : 's'} run ${run} made${doing.length ? `: ${doing.map((c) => `${c.key}@${c.position} ${c.what}`).join('; ')}` : ''}`];
  if (left.length) out.push(`left ${left.length} someone changed since; name its position in positions to undo it anyway: ${left.map((c) => `${c.key}@${c.position} ${c.what} (${c.since})`).join('; ')}`);
  if (cannot.length) out.push(`${cannot.length} cannot be undone: ${cannot.map((c) => `${c.key}@${c.position} ${c.what}: ${c.cannot}`).join('; ')}`);
  if (more) out.push(`${more} older change${more === 1 ? '' : 's'} wait; undo again to reach them`);
  return out;
}

/**
 * Undoes a run's changes, all or the picked positions, in one act: each
 * reversal its own event, a note on each item touched, and the undone
 * events kept so a second undo leaves them alone.
 */
export async function undoRun(ctx: AppContext, p: Principal, run: string, opts: { readonly positions?: readonly number[] | undefined; readonly preview?: boolean | undefined } & UndoScope, key: string | undefined): Promise<WriteAnswer> {
  if (!/^[\w.:-]{1,100}$/.test(run)) throw badRequest(`${run} is not a run id; vantage_read runs/~ lists runs`);
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const plan = await undoPlan(ctx, p, run, opts.positions, opts);
  const chosen = plan.changes.filter((c) => c.reverse && (!opts.positions?.length || opts.positions.includes(c.position)));
  const lines = planLines(run, opts.positions?.length ? plan.changes.filter((c) => opts.positions!.includes(c.position)) : plan.changes, plan.more, !opts.preview);
  if (opts.preview || !chosen.length) return { status: 'unchanged', line: opts.preview ? lines.join('\n') : `nothing to undo in run ${run}${lines.length > 1 ? `\n${lines.slice(1).join('\n')}` : ''}`, key: '' };
  const byKey = new Map([...plan.items.values()].map((i) => [i.found.item.key, i]));
  const undo = ulid();
  const namedFor = (s: ItemState): ReturnType<typeof namedBy> => {
    const it = [...plan.items.values()].find((i) => i.found.item.kindId === s.kindId)!;
    return namedBy(it.found.kind.definition, s, it.members);
  };
  const positions = chosen.flatMap((c) => [c.position, ...(c.also ?? [])]);
  const ids = await ctx.db.query<{ position: string; id: string }>('select position, id from item_events where org_id = $1 and position = any($2::bigint[])', [p.orgId, positions]);
  const idAt = new Map(ids.map((r) => [Number(r.position), r.id]));
  const answer = await commit({ ctx, p, key, takesBack: true }, undefined, async (tx) => {
    const events: Pending[] = chosen.flatMap((c) => [...(c.through ? [c.through] : []), c.reverse!].map((data) => ({ id: byKey.get(c.key)!.found.item.id, data })));
    for (const k of new Set(chosen.map((c) => c.key))) {
      const n = chosen.filter((c) => c.key === k).length;
      events.push({ id: byKey.get(k)!.found.item.id, data: { type: 'noted', text: `Undid ${n === 1 ? 'a change' : `${n} changes`} an agent made here.`, from: `runs/${run}` } });
    }
    for (const at of positions) await tx.query('insert into undone_events (event_id, org_id, run, by_event, by_user) values ($1, $2, $3, $4, $5) on conflict do nothing', [idAt.get(at), p.orgId, run, undo, p.userId]);
    return { events, line: lines.join('\n'), key: chosen[0]!.key, named: namedFor };
  });
  await usedGrant(ctx, p, plan.grant, `undid ${chosen.length} changes of runs/${run}`);
  return answer;
}
