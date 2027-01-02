/**
 * Reshaping work (VAN-0007). A criterion becomes a part, and a part with
 * no work of its own becomes a criterion of its parent again; an item
 * splits into two or more, and two items merge into one. Each is one act
 * in one transaction, through the gate: an item it closes moves to a
 * parked state the way a drop does, and approved work that changes shape
 * is approved again, since a new piece starts where any new item of its
 * kind starts and a kept item that was approved goes back to be shaped. A
 * proposal carries one as a change (VAN-3028).
 */
import { mint } from './codes.ts';
import { tooLong, WRITTEN_TITLE_RULE } from '@vantage/model/too-long';
import { withSwaps } from '../writing/body-door.ts';
import { keepTitles } from '../writing/title.ts';
import { bothRead, plainBodies } from './put-words.ts';
import { shapeOfKind } from '../writing/title-judge.ts';
import type { AppContext } from '../context.ts';
import { maybe, type Db } from '../db/db.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { randomId } from '../crypto.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { findItem, requireAuthor, type Found } from './access.ts';
import { askersMoved } from './asker-join.ts';
import { classOf, kindNamed, rootOf, stateOf, type KindDef, type KindRow } from './kinds.ts';
import { filedByTeam, startOf } from './took-on.ts';
import { checkMove, membersOf, namedBy, openMoves, type Members } from './gate.ts';
import { checkLabels, withRequired } from './labels.ts';
import { defaultsFor, isOwner } from './owner.ts';
import { planName } from './plans.ts';
import { rankBetween } from './rank.ts';
import { groundOf, type Ground } from './ground.ts';
import { linkTarget } from './links.ts';
import { criteriaOf, criterionText, withCriterion, withoutCriterion } from './criteria.ts';
import { EDITED, UNRETRACTED } from './note-sql.ts';
import { stateById, type Named } from './store.ts';
import { TITLE_MAX, WRITTEN_TITLE_MAX, type EventData, type ItemLink, type ItemState, type LabelValue, type LinkRel, type Said } from './state.ts';
import { commit, saveBody, type Pending, type WriteAnswer } from './write.ts';

/** The most pieces one split makes. */
export const SPLIT_MAX = 10;

/** One piece of a split: its title, its body, its labels, and the links of its source it keeps. */
export interface Piece {
  readonly title: string;
  readonly body?: string | undefined;
  readonly labels?: Readonly<Record<string, LabelValue>> | undefined;
  readonly links?: readonly { readonly rel: string; readonly target: string }[] | undefined;
}

/** A reshape, as a caller or a proposal names it. */
export type Reshape =
  | { readonly do: 'promote'; readonly criterion: number | string; readonly kind?: string | undefined }
  | { readonly do: 'demote'; readonly note?: string | undefined }
  | { readonly do: 'split'; readonly into: readonly Piece[]; readonly note?: string | undefined }
  | { readonly do: 'merge'; readonly into: string; readonly note?: string | undefined };

/** A reshape resolved against the plan now, ready to land in a transaction. */
export interface Plan {
  readonly act: Reshape;
  readonly f: Found;
  readonly members: Members;
  readonly ground: Ground;
  /** Every item it writes besides `f`, with its kind's people: a demoted part's parent, a merge's kept item. */
  readonly also: readonly { readonly f: Found; readonly members: Members }[];
  /** The kind a promoted criterion or a split's pieces go to, with its people. */
  readonly kind?: { readonly row: KindRow; readonly members: Members; readonly at: { scope: string | null; steward: ItemState['owner'] } };
  /** Each piece's links, in the form the hub keeps. */
  readonly links?: readonly (readonly ItemLink[])[];
  /** A merge's kept item: where it stands as the gate reads it. */
  readonly keptGround?: Ground;
  /** What the answer says of the titles the hub reworded. */
  readonly said?: string;
}

const open = (s: Pick<ItemState, 'class'>): boolean => s.class !== 'done' && s.class !== 'parked';

/** Whether an item stands past the approval that pinned its footing, as the stale rule reads it. */
export const approvedNow = (def: KindDef, s: ItemState): boolean => !!s.footing && open(s) && !def.moves.some((m) => m.from === s.state && m.approval);

async function openParts(ctx: AppContext, id: string): Promise<string[]> {
  return (await ctx.db.query<{ key: string }>("select i.key from items i join item_links l on l.item_id = i.id where l.rel = 'part-of' and l.target = $1 and i.class not in ('done', 'parked') order by i.number", [id])).map((r) => r.key);
}

/** The kind a promoted criterion goes to: the one named, else the item's own kind when it may be its part, else its kind's first part kind. */
async function partKind(ctx: AppContext, p: Principal, f: Found, named: string | undefined): Promise<KindRow> {
  const ids = f.kind.definition.partIds ?? [];
  const home = f.kind.address.slice(0, f.kind.address.indexOf('/'));
  const kind = named ? await kindNamed(ctx.db, p.orgId, named, home) : ids.includes(f.kind.id) ? f.kind : ids[0] ? await maybe<KindRow>(ctx.db, 'select * from item_kinds where id = $1', [ids[0]]) : undefined;
  if (named && !kind) throw badRequest(`no kind ${named}`);
  if (!kind || !ids.includes(kind.id)) throw badRequest(`a ${kind?.address ?? 'part'} item cannot be part of ${f.item.key}: kind ${f.kind.address} lists ${f.kind.definition.parts.join(', ') || 'no kinds'} as its parts`);
  return kind;
}

/** Resolves a reshape as the caller sees the plan; refuses one the plan cannot take. */
export async function planReshape(ctx: AppContext, p: Principal, f: Found, act: Reshape): Promise<Plan> {
  const s = f.item;
  const def = f.kind.definition;
  const members = await membersOf(ctx.db, p.orgId, def);
  const ground = await groundOf(ctx, s);
  const base = { act, f, members, ground };
  if (def.owner) throw badRequest(`${s.key}'s kind keeps its body elsewhere, so it is not reshaped here`);
  if (!open(s)) throw new HttpError(409, `${s.key} is ${s.state}, which is closed; only open work is reshaped`);
  if (act.do === 'promote') {
    const row = await partKind(ctx, p, f, act.kind);
    return { ...base, also: [], kind: { row, members: row.id === f.kind.id ? members : await membersOf(ctx.db, p.orgId, row.definition), at: { scope: s.scope, steward: s.owner ?? (await defaultsFor(ctx.db, p.orgId, row.workspace_id, s.scope, p.userId)).owner } } };
  }
  if (act.do === 'demote') {
    const parentId = s.links.find((l) => l.rel === 'part-of')?.target;
    if (!parentId) throw badRequest(`${s.key} is part of nothing, so it has no parent to become a criterion of`);
    const work = [s.class !== 'not-started' ? `it is ${s.state}` : '', s.runs ? `${s.runs} run${s.runs === 1 ? '' : 's'} worked it` : '', s.claim || s.holders.length ? 'someone holds it' : '', s.ticks.length ? 'a criterion of it is met' : '', s.links.some((l) => l.rel === 'proof') ? 'it has proof' : '', (await openParts(ctx, s.id)).length ? 'it has parts' : ''].filter(Boolean);
    if (work.length) throw new HttpError(409, `${s.key} has work of its own (${work.join('; ')}), so it stays a part; only a part with none becomes a criterion`);
    const parent = await findItem(ctx, p, (await ctx.db.query<{ key: string }>('select key from item_rows where id = $1', [parentId]))[0]!.key);
    if (parent.kind.definition.owner) throw badRequest(`${parent.item.key}'s kind keeps its body elsewhere, so it takes no criterion here`);
    closePath(def, s);
    return { ...base, also: [{ f: parent, members: await membersOf(ctx.db, p.orgId, parent.kind.definition) }] };
  }
  const parts = await openParts(ctx, s.id);
  if (parts.length) throw new HttpError(409, `${s.key} has open parts (${parts.join(', ')}); move them under the item that takes them first`);
  closePath(def, s, act.do === 'merge');
  if (act.do === 'split') {
    if (act.into.length < 2 || act.into.length > SPLIT_MAX) throw badRequest(`a split makes 2 to ${SPLIT_MAX} items`);
    const [titled, texts] = await bothRead(keepTitles(ctx, p, act.into.map((x) => x.title), shapeOfKind(f.kind.definition), act.into.map((x) => x.body)), plainBodies(ctx, p, act.into));
    const into = act.into.map((x, i) => ({ ...x, title: titled.titles[i] ?? x.title, ...(texts[i]!.swaps.length ? { body: withSwaps(x.body ?? '', texts[i]!.swaps) } : {}) }));
    const links: ItemLink[][] = [];
    for (const piece of into) {
      if (!piece.title.trim()) throw badRequest(`each piece has a title; ${WRITTEN_TITLE_RULE}`);
      if (piece.title.trim().length > TITLE_MAX) throw badRequest(tooLong('title', piece.title.trim().length, `each piece has a title; ${WRITTEN_TITLE_RULE}`));
      checkLabels(def, piece.labels ?? {});
      const kept: ItemLink[] = s.links.filter((l) => l.rel === 'part-of');
      for (const l of piece.links ?? []) {
        const target = await linkTarget(ctx, p, f, l.rel as LinkRel, l.target);
        const held = s.links.find((x) => x.rel === l.rel && x.target === target);
        if (!held) throw badRequest(`a piece keeps only links ${s.key} holds; ${s.key} has no ${l.rel} ${l.target}. Link the piece after the split`);
        if (!kept.includes(held)) kept.push(held);
      }
      links.push(kept);
    }
    return { ...base, act: { ...act, into }, said: `${titled.said}${texts.map((t) => t.said).join('')}`, also: [], links, kind: { row: f.kind, members, at: { scope: s.scope, steward: s.owner } } };
  }
  const kept = await findItem(ctx, p, act.into);
  if (kept.item.id === s.id) throw badRequest(`${s.key} cannot merge into itself; into names the item that takes it in`);
  if (kept.kind.id !== f.kind.id) throw badRequest(`${s.key} merges only into an item of its own kind, ${f.kind.address}; ${kept.item.key} is ${kept.kind.address}`);
  if (!open(kept.item)) throw new HttpError(409, `${kept.item.key} is ${kept.item.state}, which is closed; ${s.key} merges only into open work`);
  return { ...base, also: [{ f: kept, members }], keptGround: await groundOf(ctx, kept.item) };
}

/** The states an approval leaves from: where work goes back to be shaped. */
const shapingStates = (def: KindDef): Set<string> => new Set(def.moves.filter((m) => m.approval).map((m) => m.from));

/** A parked state a move from `from` reaches: a duplicate one first for a merge (a move that needs a duplicates link), else the drop. */
function parkedFrom(def: KindDef, from: string, merge: boolean): string | undefined {
  const out = def.moves.filter((m) => m.from === from && stateOf(def, m.to)?.class === 'parked');
  const dup = merge ? out.find((m) => (m.needs ?? []).includes('link:duplicates')) : undefined;
  return (dup ?? out.find((m) => m.label === 'drop') ?? out.find((m) => !(m.needs ?? []).includes('link:duplicates')))?.to;
}

/**
 * How a reshape closes an item: a move to a parked state, or, where its
 * lifecycle draws none from an approved state, back to be shaped first and
 * then parked, as the owner would move it by hand.
 */
export function closePath(def: KindDef, s: Pick<ItemState, 'state' | 'key'>, merge = false): { readonly via?: string; readonly to: string } {
  const to = parkedFrom(def, s.state, merge);
  if (to) return { to };
  const via = def.moves.find((m) => m.from === s.state && shapingStates(def).has(m.to))?.to;
  const then = via ? parkedFrom(def, via, merge) : undefined;
  if (!via || !then) throw new HttpError(409, `${s.key}'s lifecycle draws no move from ${s.state} to a parked state, so a reshape cannot close it`);
  return { via, to: then };
}

/** A new item made by a reshape: the next key of its kind, at its first state. It is the type of the item it came `from` unless its own labels say. */
async function made(tx: Db, p: Principal, kind: NonNullable<Plan['kind']>, title: string, body: string | undefined, labels: Readonly<Record<string, LabelValue>>, from: ItemState['labels'], then: (id: string) => EventData[], proposal: string | undefined): Promise<{ events: Pending[]; key: string }> {
  const def = kind.row.definition;
  const { series, number: n, key } = await mint(tx, kind.row);
  const id = randomId();
  const kept = withRequired(def, labels, typeof from['type'] === 'string' ? from['type'] : undefined);
  const { state: start, tookOn } = startOf(def, await filedByTeam(tx, kind.row.workspace_id, p.userId));
  const bodyId = body?.trim() ? await saveBody(tx, p.orgId, id, body) : null;
  const named = (x: ItemState): Named[] => namedBy(def, x, kind.members);
  const created: EventData = { type: 'created', key, number: n, series, kindId: kind.row.id, workspaceId: kind.row.workspace_id, ref: null, title, state: start.id, class: start.class, ...(tookOn ? { tookOn } : {}), askerId: p.userId, labels: kept, revision: null, bodyId, owner: kind.at.steward, scope: kind.at.scope };
  return { key, events: [created, ...then(id)].map((data) => ({ id, data, named, ...(proposal ? { proposal } : {}) })) };
}

/** A title from a criterion's words: whole when it fits, else cut at a word, with the words whole in its body. */
function titleOf(text: string): { title: string; body?: string } {
  if (text.length <= WRITTEN_TITLE_MAX) return { title: text };
  const cut = text.slice(0, WRITTEN_TITLE_MAX - 3);
  return { title: `${cut.slice(0, cut.lastIndexOf(' ') > 40 ? cut.lastIndexOf(' ') : cut.length)}...`, body: text };
}

async function bodyText(tx: Db, s: ItemState): Promise<string> {
  return s.bodyId ? ((await tx.query<{ text: string }>('select text from item_bodies where id = $1', [s.bodyId]))[0]?.text ?? '') : '';
}

/** The notes of an item a merge carries over, oldest first, each with its newest words and who wrote it when. */
async function notesToCarry(tx: Db, id: string): Promise<{ text: string; said: Said }[]> {
  const rows = await tx.query<{ data: { text: string; said?: Said }; edited: string | null; actor_id: string | null; at: Date; name: string | null }>(
    `select e.data, ${EDITED('e')} as edited, e.actor_id, e.at, coalesce(u.email, u.display_name, u.subject) as name from item_events e left join users u on u.id = e.actor_id where e.item_id = $1 and e.type = 'noted' and ${UNRETRACTED('e')} order by e.position`,
    [id],
  );
  return rows.map((r) => ({ text: r.edited ?? r.data.text, said: r.data.said ?? { by: r.actor_id, name: r.name ?? 'a person', at: new Date(r.at).toISOString() } }));
}

/**
 * The places a split's pieces take in the plan that holds the item, right
 * after it: the plan keeps the work it held. A finished plan takes none,
 * and a running one takes them only from its owner's own hand, as it
 * takes any work (VAN-3211).
 */
async function placesFor(tx: Db, p: Principal, s: ItemState, n: number): Promise<{ plan: string; named: string; ranks: string[] } | undefined> {
  if (!s.plan) return undefined;
  await tx.query('select 1 from item_rows where id = $1 for update', [s.plan.id]);
  const plan = await stateById(tx, s.plan.id);
  if (!plan || plan.class === 'done' || plan.class === 'parked') return undefined;
  if (plan.class === 'in-progress' && (p.module || isAgent(p) || !isOwner(plan.owner, p))) return undefined;
  const next = await maybe<{ rank: string }>(tx, 'select plan_rank as rank from items where plan_id = $1 and id <> $2 and plan_rank collate "C" > $3 order by plan_rank collate "C" limit 1', [plan.id, s.id, s.plan.rank]);
  const ranks: string[] = [];
  for (let i = 0; i < n; i++) ranks.push(rankBetween(ranks[i - 1] ?? s.plan.rank, next?.rank ?? null));
  return { plan: plan.id, named: planName(plan), ranks };
}

/** The events a reshape makes, in a transaction, with `s` the acted-on item as it stands under its lock. */
export async function reshapeEvents(tx: Db, p: Principal, plan: Plan, s: ItemState, proposal?: string): Promise<{ events: Pending[]; line: string; made: string[] }> {
  const { act, f, members } = plan;
  const def = f.kind.definition;
  const tag = proposal ? { proposal } : {};
  const named = (d: KindDef, m: Members) => (x: ItemState): Named[] => namedBy(d, x, m);
  const on = (id: string, data: EventData, d = def, m = members): Pending => ({ id, data, named: named(d, m), ...tag });
  const park = (note: string, linked: ItemLink[] = []): Pending[] => {
    const path = closePath(def, s, act.do === 'merge');
    const hops = [...(path.via ? [path.via] : []), path.to];
    let at: ItemState = { ...s, links: [...s.links, ...linked] };
    return hops.map((to, i) => {
      const words = i < hops.length - 1 ? `${note}; back to be shaped first` : note;
      const gate = checkMove(def, at, to, f.caller, members, { note: words, ground: plan.ground });
      if (!gate.ok) throw new HttpError(409, `${s.key} cannot be closed by this ${act.do}: ${gate.why}`, { open: gate.open, say: gate.say });
      const moved = on(s.id, { type: 'moved', from: at.state, to, class: classOf(def, to)!, note: words });
      at = { ...at, state: to, class: classOf(def, to)! };
      return moved;
    });
  };
  const words = (base: string): string => (act.do !== 'promote' && act.note?.trim() ? `${base}: ${act.note.trim()}` : base);
  switch (act.do) {
    case 'promote': {
      const body = await bodyText(tx, s);
      const list = criteriaOf(body, s.ticks);
      const want = act.criterion;
      const c = typeof want === 'number' ? list[want - 1] : list.find((x) => x.text === criterionText(want));
      if (!c) throw badRequest(`${s.key} has no criterion ${act.criterion}; vantage_read ${s.key}#criteria lists them`);
      if (c.tick) throw new HttpError(409, `${s.key}'s criterion ${c.n} is met already, so there is no part to make of it`);
      const t = titleOf(c.text);
      const part = await made(tx, p, plan.kind!, t.title, t.body, {}, s.labels, () => [{ type: 'linked', rel: 'part-of', target: s.id }], proposal);
      const bodyId = await saveBody(tx, p.orgId, s.id, withoutCriterion(body, c.n));
      return { events: [on(s.id, { type: 'changed', bodyId }), ...part.events], line: `${s.key}'s criterion ${c.n} is now ${part.key}, a part of it`, made: [part.key] };
    }
    case 'demote': {
      const up = plan.also[0]!;
      const parent = (await stateById(tx, up.f.item.id, true))!;
      const bodyId = await saveBody(tx, p.orgId, parent.id, withCriterion(await bodyText(tx, parent), s.title));
      return { events: [...park(words(`became a criterion of ${parent.key}`)), on(parent.id, { type: 'changed', bodyId }, up.f.kind.definition, up.members)], line: `${s.key} is now a criterion of ${parent.key}: ${s.title}`, made: [] };
    }
    case 'split': {
      const events: Pending[] = [];
      const keys: string[] = [];
      const at = await placesFor(tx, p, s, act.into.length);
      for (const [i, piece] of act.into.entries()) {
        const links = plan.links![i]!;
        const m = await made(tx, p, plan.kind!, piece.title.trim(), piece.body, piece.labels ?? {}, s.labels, () => [{ type: 'split', from: s.id, key: s.key, links }, ...(at ? [{ type: 'planned' as const, plan: { id: at.plan, rank: at.ranks[i]! }, named: at.named }] : [])], proposal);
        events.push(...m.events);
        keys.push(m.key);
      }
      return { events: [...events, ...park(words(`split into ${keys.join(', ')}`))], line: `${s.key} split into ${keys.join(', ')}; it is closed, and each piece starts as new work${at ? `, in its place in ${at.named}` : ''}`, made: keys };
    }
    case 'merge': {
      const k = (await stateById(tx, plan.also[0]!.f.item.id, true))!;
      const carried = s.links.filter((l) => l.rel !== 'part-of' || !k.links.some((x) => x.rel === 'part-of')).filter((l) => !(l.rel === 'came-from' && l.target === k.id) && !k.links.some((x) => x.rel === l.rel && x.target === l.target));
      const notes = await notesToCarry(tx, s.id);
      const dup: ItemLink = { rel: 'duplicates', target: k.id };
      const out: Pending[] = [on(s.id, { type: 'linked', ...dup }), ...park(words(`merged into ${k.key}`), [dup]), on(k.id, { type: 'merged', from: s.id, key: s.key, links: carried, notes: notes.length }), ...notes.map((n) => on(k.id, { type: 'noted', text: n.text, said: n.said })), ...(rootOf(def) === 'request' ? askersMoved(def, s, k).map((data) => ({ ...on(k.id, data), fixed: true as const })) : [])];
      let again = '';
      if (approvedNow(def, k) || approvedNow(def, s)) {
        const back = openMoves(def, k, { ...f.caller, fenced: undefined }, members).find((o) => shapingStates(def).has(o.to))?.to;
        if (!shapingStates(def).has(k.state)) {
          const note = `took in ${s.key}, so it is approved again before it is built`;
          const gate = back ? checkMove(def, k, back, f.caller, members, { note, ground: plan.keptGround! }) : undefined;
          if (!back || !gate?.ok) throw new HttpError(409, `${k.key} is ${k.state} and approved; taking ${s.key} in sends it back to be shaped, and ${gate && !gate.ok ? gate.why : `no move back to be shaped is open to you from ${k.state}`}`);
          out.push(on(k.id, { type: 'moved', from: k.state, to: back, class: classOf(def, back)!, note }));
          again = `; it went back to ${back}, to be approved again`;
        }
      }
      return { events: out, line: `${s.key} merged into ${k.key}, with its ${notes.length} note${notes.length === 1 ? '' : 's'} and ${carried.length} link${carried.length === 1 ? '' : 's'}${again}`, made: [] };
    }
  }
}

/** Refuses a reshape the caller may not write: every item it changes, and the workspace a new item goes to. */
export async function requireWrites(ctx: AppContext, p: Principal, plan: Plan): Promise<void> {
  for (const x of [plan.f, ...plan.also.map((a) => a.f)]) requireAuthor(x);
  if (!plan.kind || plan.kind.row.id === plan.f.kind.id) return;
  const writes = (await accessibleWorkspaces(ctx.db, p)).some((w) => w.role === 'author' && w.id === plan.kind!.row.workspace_id);
  if (!writes) throw forbidden(`a new ${plan.kind.row.address} item needs the author role in the space that holds the kind`);
}

/** Reshapes an item in one act: promote a criterion, demote a part, split, or merge. */
export async function reshape(ctx: AppContext, p: Principal, ref: string, act: Reshape, key: string | undefined): Promise<WriteAnswer> {
  const f = await findItem(ctx, p, ref);
  const plan = await planReshape(ctx, p, f, act);
  await requireWrites(ctx, p, plan);
  return commit({ ctx, p, key }, f.item.id, async (tx, before) => {
    const r = await reshapeEvents(tx, p, plan, before!);
    return { events: r.events, line: `${r.line}${plan.said ?? ''}`, key: f.item.key, named: (x) => namedBy(f.kind.definition, x, plan.members) };
  });
}
