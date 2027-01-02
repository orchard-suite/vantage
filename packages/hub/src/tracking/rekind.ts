/**
 * An item becomes another kind (VAN-3144). A kind is a field of the item,
 * so in its own space the change is one event: the item stands in the new
 * kind's lifecycle, in the state of the same name, or else the first of
 * the same class, and its key stands. A kind of another space moves the
 * item there with its history, its links, and its parts' ties: it takes
 * the next key of that space, and every key it held still finds it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { requireFiles } from '../filers.ts';
import { badRequest } from '../http.ts';
import { requireWorkspaceById } from '../authz.ts';
import { auditCrossing, inSession, mayGo } from '../areas/area.ts';
import { inOwnSpace, workspaceById } from '../workspace-by-id.ts';
import { listAddress } from '../text/address.ts';
import { requireAuthor, type Found } from './access.ts';
import { membersOf, namedBy } from './gate.ts';
import { mint } from './codes.ts';
import { takesPart, type KindRow } from './kinds.ts';
import { checkLabels, withRequired } from './labels.ts';
import type { EventData, ItemState } from './state.ts';
import { arrivesNew, firstState, freshThere, maySendTo, sendsOn, sentLine } from './request-send-on.ts';
import { heldFor } from './reply-hold.ts';
import { isRequest } from './risk.ts';
import { spaceTags, tagEvent } from './tags.ts';
import { commit, type WriteAnswer } from './write.ts';

/** The state an item of one kind stands in when it becomes another: the same state, else the first of its class, else the kind's first. */
export function stateIn(kind: Pick<KindRow, 'address' | 'definition'>, state: string, cls: string): { id: string; class: KindRow['definition']['states'][number]['class'] } {
  const states = kind.definition.states;
  const s = states.find((x) => x.id === state) ?? states.find((x) => x.class === cls) ?? states[0];
  if (!s) throw badRequest(`${kind.address} has no lifecycle to stand in`);
  return { id: s.id, class: s.class };
}

/** The labels an item holds that a kind has no place for: a name it does not declare, or a value it does not take. */
function strayLabels(kind: Pick<KindRow, 'definition'>, labels: ItemState['labels']): string[] {
  return Object.entries(labels)
    .filter(([name, value]) => {
      try {
        checkLabels(kind.definition, { [name]: value });
        return false;
      } catch {
        return true;
      }
    })
    .map(([name]) => name);
}

/** The labels a kind requires that an item becoming it lacks, once the ones in `off` came off: the kind's last choice, which anyone may change. */
function filled(kind: Pick<KindRow, 'definition'>, labels: ItemState['labels'], off: readonly string[]): EventData[] {
  const kept = Object.fromEntries(Object.entries(labels).filter(([l]) => !off.includes(l)));
  const add = Object.fromEntries(Object.entries(withRequired(kind.definition, kept)).filter(([l]) => !(l in kept)));
  return Object.keys(add).length ? [{ type: 'changed', labels: add }] : [];
}

/** Changes an item's kind: an author of its space, to a kind of the same space, or of another space they write. `why` is kept with a move out of an area. */
export async function rekind(ctx: AppContext, p: Principal, f: Found, kind: KindRow, key: string | undefined, why?: string): Promise<WriteAnswer> {
  requireAuthor(f);
  const from = f.kind;
  if (from.series_id || kind.series_id) throw badRequest(`${f.item.key} keeps its kind: a kind that keeps numbers of its own, like a mirrored tracker's, neither gives nor takes items`);
  if (from.definition.owner || kind.definition.owner) throw badRequest(`${f.item.key} keeps its kind: an app keeps ${from.definition.owner ? 'its' : `${kind.definition.name}'s`} items, so the hub does not move them between kinds`);
  // What it is part of, and what is part of it, must still fit.
  const rows = await ctx.db.query<{ key: string; kind_id: string; definition: KindRow['definition']; child: boolean }>(
    `select i.key, k.id as kind_id, k.definition, false as child from item_rows i join item_kinds k on k.id = i.kind_id where i.id = $2 and i.org_id = $1
     union all
     select i.key, k.id as kind_id, k.definition, true as child from items i join item_kinds k on k.id = i.kind_id where i.parent_id = $3 and i.org_id = $1`,
    [p.orgId, f.item.links.find((l) => l.rel === 'part-of')?.target ?? '', f.item.id],
  );
  const parent = rows.find((r) => !r.child);
  if (parent && !takesPart(parent, kind)) throw badRequest(`${f.item.key} is part of ${parent.key}, whose kind takes no ${kind.definition.name} as a part; take it out of ${parent.key} first`);
  const misfit = rows.filter((r) => r.child && !takesPart(kind, { id: r.kind_id }));
  if (misfit.length) throw badRequest(`${kind.definition.name} takes no part of the kind of ${misfit.slice(0, 5).map((r) => r.key).join(', ')}; move ${misfit.length === 1 ? 'it' : 'them'} out of ${f.item.key} first`);
  // What becomes a request in a person's own space was asked by their manager, or it is not a request to them (VAN-3155 point 19).
  const own = isRequest(kind.definition) && (await inOwnSpace(ctx.db, kind.workspace_id));
  if (own && !(isRequest(from.definition) && kind.workspace_id === from.workspace_id)) await requireFiles(ctx.db, p, kind.workspace_id, { asker: f.item.askerId ?? '' });
  const members = await membersOf(ctx.db, p.orgId, kind.definition);
  // An item kept in an area of its space changes kind there; a kind of any other space takes the item along.
  if (kind.workspace_id !== from.workspace_id) return across(ctx, p, f, kind, members, key, why, own);
  return commit({ ctx, p, key }, f.item.id, async (_tx, before) => {
    const s = before!;
    const to = stateIn(kind, s.state, s.class);
    return {
      events: [{ id: s.id, data: { type: 'rekinded' as const, kindId: kind.id, from: from.id, state: to.id, class: to.class } }, ...filled(kind, s.labels, []).map((data) => ({ id: s.id, data }))],
      line: `${s.key} is now ${kind.definition.name} (${listAddress(kind.address)}), in ${to.id}; its key stands`,
      key: s.key,
      named: (x) => namedBy(kind.definition, x, members),
    };
  });
}

/** Moves an item to a kind of another space, in one act: its mover writes both spaces, or sends a request on to where it belongs, and the space it goes to is at its level or higher (VAN-2015). */
async function across(ctx: AppContext, p: Principal, f: Found, kind: KindRow, members: Awaited<ReturnType<typeof membersOf>>, key: string | undefined, why: string | undefined, own: boolean): Promise<WriteAnswer> {
  const here = (await workspaceById(ctx.db, f.item.workspaceId))!;
  // A request goes on to the space it belongs in, which its team need not write (VAN-3155 point 6).
  const on = sendsOn(f.item, f.kind, kind);
  const to = on ? (await workspaceById(ctx.db, kind.workspace_id))! : await requireWorkspaceById(ctx.db, p, kind.workspace_id, 'author');
  if (on) await maySendTo(ctx, p, to, f.item);
  const exit = await mayGo(ctx.db, p.orgId, { userId: p.userId, inSession: inSession(p), why }, { label: f.item.key }, here, to);
  const kept = new Set((await spaceTags(ctx.db, to.id)).map((t) => t.name));
  const answer = await commit({ ctx, p, key }, f.item.id, async (tx, before) => {
    const s = before!;
    const at = on && arrivesNew(f.kind.definition, s) ? firstState(kind.definition) : stateIn(kind, s.state, s.class);
    const m = await mint(tx, kind);
    const stray = strayLabels(kind, s.labels);
    const tagged = tagEvent(s.tags, s.tags.filter((t) => kept.has(t)));
    const serves = to.scope !== null && to.scope !== s.scope && (s.scope === null || s.scope === here.scope);
    const lost = [...stray, ...(tagged?.removed ?? []).map((t) => `tag ${t}`)];
    // Why an agent sent it on is not for someone outside to read before a person says it.
    const quiet = (await heldFor(tx, f.kind.definition, s, { p })) === 'outside';
    const events: EventData[] = [
      // What the new space has no place for comes off first, while the old kind still reads it; the history keeps each value.
      ...(stray.length ? [{ type: 'changed' as const, labels: Object.fromEntries(stray.map((l) => [l, null])) }] : []),
      ...(tagged ? [tagged] : []),
      // Its rank was among its old space's items, so it goes after the ranked ones until it is placed.
      ...(s.rank !== null ? [{ type: 'placed' as const, rank: null }] : []),
      // One that served its old space's scope, or none, serves the scope of the space it goes to; a scope set by hand stands.
      ...(serves ? [{ type: 'scoped' as const, scope: to.scope }] : []),
      ...(on ? [{ type: 'noted' as const, text: sentLine(here, to, m.key, quiet ? undefined : why), audience: 'public' as const }] : []),
      // Nobody but the person and their manager reads a request to the person.
      ...(own && s.open ? [{ type: 'opened' as const, open: false }] : []),
      { type: 'rekinded', kindId: kind.id, from: f.kind.id, state: at.id, class: at.class, workspaceId: to.id },
      { type: 'renumbered', series: m.series, number: m.number, key: m.key, from: s.key },
      // What a request's form asks there is its new team's to fill, never the hub's to guess.
      ...(on ? await freshThere(tx, p.orgId, own ? { ...s, open: false } : s, f.kind, kind) : filled(kind, s.labels, stray)),
    ];
    return {
      events: events.map((data) => ({ id: s.id, data, ...(data.type === 'noted' ? { fixed: true as const } : {}) })),
      line: `${s.key} ${on ? 'was sent on' : 'moved'} to ${listAddress(kind.address)} as ${m.key}, in ${at.id}; its old key still finds it${serves ? `; it serves ${to.scope} now` : ''}${lost.length ? `; ${to.slug} has no place for ${lost.join(', ')}, which its history keeps` : ''}`,
      key: m.key,
      named: (x) => namedBy(kind.definition, x, members),
    };
  });
  await auditCrossing(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, surface: p.surface }, exit, to.slug);
  return answer;
}
