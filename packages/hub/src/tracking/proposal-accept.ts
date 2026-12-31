/**
 * Accepting a proposal (VAN-3028): its owner accepts all of it, or the
 * changes they name by id, in one act. A person does; an agent never
 * does. Each accepted change lands as the ordinary event a put, a link, or
 * a move would make, naming the proposal, and the proposal moves to its
 * accepted state, in one transaction. A stale proposal is accepted as it
 * reads now, and a change that can no longer be made is left out
 * (VAN-3177); of a plan's refresh, so is one whose item moved since it was
 * read (VAN-3211). A change of a space's setup (VAN-3179) lands first, as
 * the accepting lead's own save.
 */
import type { LifecycleMove } from '@vantage/model';
import { mint } from './codes.ts';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { randomId } from '../crypto.ts';
import { requireAuthor, type Found } from './access.ts';
import { classOf, stateOf, type KindDef } from './kinds.ts';
import { filedByTeam, startOf } from './took-on.ts';
import { attests, checkMove, membersOf, namedBy, passes, type Members } from './gate.ts';
import { gradeOfMove } from './grade.ts';
import { checkDates } from './dates.ts';
import { placement, rankBetween } from './rank.ts';
import { planName, planned } from './plans.ts';
import { defaultsFor } from './owner.ts';
import { bodyOf } from './read.ts';
import { groundOf } from './ground.ts';
import { stateById, type Named } from './store.ts';
import { withRequired } from './labels.ts';
import type { EventData, ItemState, LabelValue } from './state.ts';
import { againstOf, changedIds, closingBar, closingGate, madeName, movedSince, parseProposal, readChanges, staleKeys, type Resolved } from './proposal.ts';
import { arrangeEvents, checkedEvent } from './plan-refresh.ts';
import { requireWrites, reshapeEvents } from './reshape.ts';
import { applySetup, isSetup } from './setup-change.ts';
import { applyPageChange } from '../pages/change.ts';
import { against, commit, placedEvents, saveBody, type Pending, type WriteAnswer } from './write.ts';

/** The state a proposal is accepted to: the move out of where it stands to a done state. */
export function acceptState(def: KindDef, item: Pick<ItemState, 'state' | 'key'>): string {
  const to = def.moves.find((m) => m.from === item.state && stateOf(def, m.to)?.class === 'done')?.to;
  if (!to) throw new HttpError(409, `${item.key} is ${item.state}; nothing accepts it from there`);
  return to;
}

/** The people each kind's roles resolve to, once per kind. */
async function membersByKind(db: Db, orgId: string, defs: readonly KindDef[]): Promise<Map<string, Members>> {
  const out = new Map<string, Members>();
  for (const d of defs) if (!out.has(d.name)) out.set(d.name, await membersOf(db, orgId, d));
  return out;
}

/** The move a drop or a report makes, let through by the gate as its item stands in the transaction, or the refusal thrown. */
function closing(r: Resolved, s: ItemState, members: Members): LifecycleMove {
  const gate = closingGate(r, s, members)!;
  if (gate.ok) return gate.move;
  const bar = closingBar(r, gate);
  throw new HttpError(409, `change ${r.change.id}: ${bar.why}`, { open: gate.open, say: `Nothing changed. ${bar.say}` });
}

/** The events one accepted change makes, from the item as it stands in the transaction. */
export async function eventsOf(tx: Db, r: Resolved, s: ItemState, labels: Record<string, LabelValue>, members: Members, proposal: string): Promise<Pending[]> {
  const c = r.change;
  const f = r.target!;
  const def = f.kind.definition;
  const named = (x: ItemState): Named[] => namedBy(def, x, members);
  const e = (data: EventData): Pending => ({ id: s.id, data, proposal, named });
  switch (c.do) {
    case 'label': {
      const name = c.label;
      const to = c.to;
      if ((labels[name] ?? null) === to) return [];
      if (to === null) delete labels[name];
      else labels[name] = to;
      checkDates(def, labels);
      return [e({ type: 'changed', labels: { [name]: to } })];
    }
    case 'order':
      return placedEvents(s.id, await placement(tx, f.kind, s, c.place)).map((x) => ({ ...x, proposal, named }));
    case 'link': {
      const target = r.linked;
      if (target === undefined) return [];
      const has = s.links.some((l) => l.rel === c.rel && l.target === target);
      if (c.remove) return has ? [e({ type: 'unlinked', rel: c.rel, target })] : [];
      if (has) return [];
      const old = c.rel === 'part-of' ? s.links.find((l) => l.rel === 'part-of') : undefined;
      return [...(old ? [e({ type: 'unlinked', rel: 'part-of', target: old.target })] : []), e({ type: 'linked', rel: c.rel, target, ...(c.why && c.rel === 'waits-on' ? { why: c.why } : {}) })];
    }
    case 'drop': {
      if (s.state === r.to) return [];
      closing(r, s, members);
      return [e({ type: 'moved', from: s.state, to: r.to!, class: classOf(def, r.to!)!, note: c.note?.trim() || `dropped by a proposal` })];
    }
    case 'report': {
      if (s.class === 'done') return [];
      const linked = (r.proofs ?? []).filter((t) => !s.links.some((l) => l.rel === 'proof' && l.target === t)).map((target) => e({ type: 'linked', rel: 'proof', target }));
      const open = r.ground!.open;
      const move = closing(r, s, members);
      const into = classOf(def, r.to!)!;
      return [...linked, e({ type: 'moved', from: s.state, to: r.to!, class: into, note: c.note.trim(), ...(attests(def, move) ? { submits: { userId: f.caller.userId, agentId: null } } : {}), ...(into === 'done' ? { grade: gradeOfMove(move) } : {}), ...(open.length && passes(def, move) ? { open } : {}) })];
    }
    // A plan change lands in the accepting act itself, which knows the plans it makes (acceptProposal), and so does a plan's order.
    case 'plan':
    case 'arrange':
    case 'create':
    case 'promote':
    case 'demote':
    case 'split':
    case 'merge':
    case 'kind':
    case 'board':
    case 'query':
    case 'dashboard':
    case 'page':
      return [];
  }
}

/** What the plan gate reads of an item that joins one. */
type Joining = Parameters<typeof planned>[4];

/** The events a new item from a proposal makes: the next key of its kind, its scope's defaults, its parent, and the plan it joins. */
async function created(tx: Db, p: Principal, r: Resolved, members: Members, proposal: string, parent: string | undefined, at: { scope: string | null; owner: ItemState['owner'] }, join: (s: Joining, def: KindDef) => Promise<EventData[]>): Promise<{ events: Pending[]; key: string; id: string }> {
  const c = r.change;
  if (c.do !== 'create') return { events: [], key: '', id: '' };
  const kind = r.kind!;
  const def = kind.definition;
  const { series, number: n, key } = await mint(tx, kind);
  const id = randomId();
  // A proposal is checked for these when it is made; one from before the kind required them still lands.
  const labels = withRequired(def, c.labels ?? {});
  checkDates(def, labels);
  const { state: start, tookOn } = startOf(def, await filedByTeam(tx, kind.workspace_id, p.userId));
  const bodyId = c.body !== undefined && !def.owner ? await saveBody(tx, p.orgId, id, c.body) : null;
  const named = (x: ItemState): Named[] => namedBy(def, x, members);
  const joins = await join({ id, key, workspaceId: kind.workspace_id, links: parent ? [{ rel: 'part-of', target: parent }] : [], plan: null }, def);
  return {
    key,
    id,
    events: [
      { id, proposal, named, data: { type: 'created', key, number: n, series, kindId: kind.id, workspaceId: kind.workspace_id, ref: null, title: c.title.trim(), state: start.id, class: start.class, ...(tookOn ? { tookOn } : {}), askerId: p.userId, labels, revision: null, bodyId, owner: at.owner, scope: at.scope } },
      ...(parent ? [{ id, proposal, named, data: { type: 'linked' as const, rel: 'part-of' as const, target: parent } }] : []),
      ...joins.map((data) => ({ id, proposal, named, data })),
    ],
  };
}

/** The event that puts an item in a plan as the accepting person: a plan this proposal makes, last in it, or an open plan by the gate a put meets (plans.ts). */
async function planEvents(tx: Db, ctx: AppContext, p: Principal, r: Resolved, plansMade: ReadonlyMap<string, { id: string; key: string; title: string }>, tail: Map<string, string>, members: Members, proposal: string): Promise<Pending[]> {
  const c = r.change;
  if (c.do !== 'plan') return [];
  const def = r.target!.kind.definition;
  const s = (await stateById(tx, r.target!.item.id, true))!;
  const named = (x: ItemState): Named[] => namedBy(def, x, members);
  const out: { id: string; data: EventData }[] = [];
  const fresh = r.planning?.to?.made ? plansMade.get(r.planning.to.made) : undefined;
  if (r.planning?.to?.made && !fresh) throw badRequest(`change ${c.id} puts ${s.key} in the plan change ${r.planning.to.made} makes; accept that change with it`);
  if (fresh) {
    const rank = rankBetween(tail.get(fresh.id) ?? '', null);
    tail.set(fresh.id, rank);
    const was = s.plan ? await stateById(tx, s.plan.id) : undefined;
    out.push({ id: s.id, data: { type: 'planned', plan: { id: fresh.id, rank }, named: planName(fresh), ...(was ? { was: planName(was) } : {}) } });
  } else await planned(tx, ctx, p, def, s, { plan: r.planning?.to?.key ?? null, place: c.place, tail }, out);
  return out.map((e) => ({ ...e, proposal, named }));
}

/** Accepts all of a proposal, or the changes `chosen` names, in one act. */
export async function acceptProposal(ctx: AppContext, p: Principal, f: Found, input: { to?: string | undefined; accept?: true | readonly string[] | undefined; note?: string | undefined }, key: string | undefined): Promise<WriteAnswer> {
  if (p.module || isAgent(p)) throw forbidden(`accepting ${f.item.key} is a person's act; an agent never accepts a proposal, so its owner accepts it themselves (VAN-3028)`);
  const def = f.kind.definition;
  const to = input.to || acceptState(def, f.item);
  const block = parseProposal(await bodyOf(ctx, f.item));
  // The whole proposal is judged against the plan now, though only some of it is accepted. A change that can no longer be made is left out.
  const { resolved: all, gone } = await readChanges(ctx, p, block);
  const everything = input.accept === undefined || input.accept === true;
  const ids = everything ? all.map((r) => r.change.id) : [...new Set(input.accept as readonly string[])];
  const unknown = ids.filter((id) => !block.changes.some((c) => c.id === id));
  if (unknown.length) throw badRequest(`${f.item.key} has no change ${unknown.join(', ')}; its changes: ${block.changes.map((c) => c.id).join(', ')}`);
  // A refresh leaves out what can no longer be made and says so, whichever rows were ticked (VAN-3211); any other proposal refuses a change named by hand that cannot.
  const over = gone.filter((g) => everything || ids.includes(g.id));
  if (over.length && (everything ? !all.length : !block.refresh || over.length === ids.length)) throw new HttpError(409, `${f.item.key} was not accepted: ${over.map((g) => `change ${g.id}: ${g.why}`).join('; ')}`, { say: `Nothing changed. ${over.map((g) => g.say ?? g.why).join(' ')}` });
  if (!ids.length) throw badRequest('accept names at least one change; to accept none, decline it with a note');
  const picked = all.filter((r) => ids.includes(r.change.id));
  // A refresh was weighed on work that was free to start again once the read ended, so what moved since is left as it is (VAN-3211).
  const moved = block.refresh ? await movedSince(ctx.db, await againstOf(ctx.db, f.item.id), picked) : new Map<string, string>();
  const resolved = picked.filter((r) => !moved.has(r.change.id));
  const left = [...new Set([...moved.values(), ...(block.refresh ? over.map((g) => (g.say ?? g.why).replace(/\.$/, '')) : [])])];
  if (!resolved.length) throw new HttpError(409, `nothing was applied: ${left.join(', ')}. Refresh the plan to weigh it again`);
  const taken = resolved.map((r) => r.change.id);
  // The person who accepts writes every item a change touches, as the put, link, or move it makes would need.
  const writes = new Set((await accessibleWorkspaces(ctx.db, p)).filter((w) => w.role === 'author').map((w) => w.id));
  for (const r of resolved) {
    if (r.target) requireAuthor(r.target);
    if (r.reshape) await requireWrites(ctx, p, r.reshape);
    if (r.kind && !writes.has(r.kind.workspace_id)) throw forbidden(`change ${r.change.id}: a new ${r.kind.address} item needs the author role in the space that holds the kind`);
  }
  const members = await membersByKind(ctx.db, p.orgId, [def, ...resolved.flatMap((r) => [r.target?.kind.definition, r.kind?.definition].filter((d): d is KindDef => !!d))]);
  const parents = new Map<string, string>();
  for (const r of resolved) {
    if (r.change.do !== 'create' || !r.change.parent) continue;
    const parent = (await maybe<{ id: string; parts: string[] }>(ctx.db, "select i.id, coalesce(k.definition -> 'partIds', '[]'::jsonb) as parts from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and i.key = $2", [p.orgId, r.change.parent.trim().toUpperCase()]))!;
    if (!parent.parts.includes(r.kind!.id)) throw badRequest(`change ${r.change.id}: a ${r.kind!.address} item cannot be part of ${r.change.parent}`);
    parents.set(r.change.id, parent.id);
  }
  const defaults = new Map<string, { scope: string | null; owner: ItemState['owner'] }>();
  for (const r of resolved) if (r.kind) defaults.set(r.change.id, await defaultsFor(ctx.db, p.orgId, r.kind.workspace_id, null, p.userId));
  const ground = await groundOf(ctx, f.item);
  const checked = await checkedEvent(ctx, p, block, f.item.id);
  // A change of setup or of a page lands as the accepting person's own save, once the gate lets them accept; a refused one moves nothing (VAN-3179).
  const landed: string[] = [];
  const setups = resolved.filter((r) => r.setup || r.page);
  if (setups.length) {
    const pre = checkMove(def, f.item, to, f.caller, members.get(def.name)!, { note: input.note, ground });
    if (!pre.ok) throw new HttpError(409, `${f.item.key} was not accepted: ${pre.why}`, { open: pre.open, say: pre.say });
    for (const r of setups) if (isSetup(r.change)) landed.push(await applySetup(ctx, p, r.change, r.setup!.space, f.item.key));
      else if (r.page) landed.push(await applyPageChange(ctx, p, r.change.id, r.page, f.item.key));
  }
  return commit({ ctx, p, key }, f.item.id, async (tx, before) => {
    const s = before!;
    const gate = checkMove(def, s, to, f.caller, members.get(def.name)!, { note: input.note, ground });
    if (!gate.ok) throw new HttpError(409, `${s.key} was not accepted: ${gate.why}`, { open: gate.open, say: gate.say });
    // A stale proposal is accepted as it reads now (VAN-3177): the owner judged each change against the plan now, so that plan becomes its footing.
    const stale = await staleKeys(tx, await againstOf(tx, s.id), all);
    const events: Pending[] = stale.length ? [{ id: s.id, data: await against(tx, changedIds(all)) }] : [];
    const states = new Map<string, ItemState>();
    const labels = new Map<string, Record<string, LabelValue>>();
    const made: string[] = [];
    // The plans this proposal makes, by the change that makes each, and the last rank each plan took in this act (VAN-3211).
    const plansMade = new Map<string, { id: string; key: string; title: string }>();
    // Every item it makes, by the name the proposal gives it: a create's id, or a split's id and the piece.
    const madeBy = new Map<string, { id: string; key: string }>();
    const tail = new Map<string, string>();
    for (const r of resolved) {
      // A change of setup or of a page landed before this transaction, as the person's own save.
      if (r.setup || r.page || r.change.do === 'arrange') continue;
      if (r.reshape) {
        const x = await reshapeEvents(tx, p, r.reshape, (await stateById(tx, r.target!.item.id, true))!, s.id);
        events.push(...x.events);
        made.push(...x.made);
        for (const [i, k] of x.made.entries()) madeBy.set(`${r.change.id}.${i + 1}`, { key: k, id: x.events.find((e) => e.data.type === 'created' && e.data.key === k)!.id });
        continue;
      }
      if (r.change.do === 'create') {
        const c = await created(tx, p, r, members.get(r.kind!.address)!, s.id, parents.get(r.change.id), defaults.get(r.change.id)!, async (item, on) => {
          const out: { id: string; data: EventData }[] = [];
          if (r.joins) await planned(tx, ctx, p, on, item, { plan: r.joins.key, tail }, out);
          return out.map((e) => e.data);
        });
        events.push(...c.events);
        made.push(c.key);
        madeBy.set(r.change.id, c);
        plansMade.set(r.change.id, { id: c.id, key: c.key, title: r.change.title.trim() });
        continue;
      }
      if (r.change.do === 'plan') {
        events.push(...(await planEvents(tx, ctx, p, r, plansMade, tail, members.get(r.target!.kind.definition.name)!, s.id)));
        continue;
      }
      const target = r.made && madeBy.get(madeName(r.made));
      if (r.made && !target) throw badRequest(`change ${r.change.id} waits on the item change ${r.made.change} makes; accept that change with it`);
      const id = r.target!.item.id;
      if (!states.has(id)) states.set(id, (await stateById(tx, id, true))!);
      if (!labels.has(id)) labels.set(id, { ...states.get(id)!.labels });
      events.push(...(await eventsOf(tx, target ? { ...r, linked: target.id } : r, states.get(id)!, labels.get(id)!, members.get(r.target!.kind.definition.name)!, s.id)));
    }
    // A plan's order comes last: it places what the rest added, and passes over what the rest took out.
    for (const r of resolved) if (r.change.do === 'arrange') events.push(...(await arrangeEvents(tx, r.target!, r.change.items.map((k) => madeBy.get(k.trim())?.key ?? k), events, s.id)));
    events.push(...checked);
    const words = `accepted ${taken.length} of ${block.changes.length} change${block.changes.length === 1 ? '' : 's'} (${taken.join(', ')})${stale.length ? ` as it reads now, after ${stale.join(', ')} moved` : ''}${over.length ? `; left out ${over.map((g) => `${g.id} (${g.why})`).join(', ')}` : ''}${moved.size ? `; left as they are: ${[...new Set(moved.values())].join(', ')}` : ''}`;
    // The owner's acceptance is a person's approval (VAN-3079).
    events.push({ id: s.id, data: { type: 'moved', from: s.state, to, class: classOf(def, to)!, note: input.note?.trim() || words, accepted: taken, ...(classOf(def, to) === 'done' ? { grade: 'approved' as const } : {}) } });
    return { events, line: `${s.key} ${words}; each landed as its own event naming ${s.key}${made.length ? `, and made ${made.join(', ')}` : ''}${landed.length ? `; ${landed.join('; ')}` : ''}`, key: s.key, named: (x) => namedBy(def, x, members.get(def.name)!) };
  }).then((a) => (left.length ? { ...a, left } : a));
}
