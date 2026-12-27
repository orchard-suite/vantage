/**
 * A plan that worked is the template (VAN-0007): Start one like this copies
 * an item with parts, and every part under it, as new work. A copy keeps
 * what the plan says (titles, bodies with their criteria, labels, owners,
 * and the waits among its own parts) and nothing it lived through: no
 * history, notes, proof, ticks, or state. Each item links `came-from` the
 * one it copies. One anchor date, a start or an end, moves every date in
 * the copy by the same number of days. A space marks the plans it starts
 * from as its starters.
 */
import { mint } from './codes.ts';
import { tooLong, WRITTEN_TITLE_RULE } from '@vantage/model/too-long';
import { keepTitles } from '../writing/title.ts';
import { shapeOfKind } from '../writing/title-judge.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { audit } from '../audit.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { randomId } from '../crypto.ts';
import type { Db } from '../db/db.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { findItem, reachOf, requireAuthor, type Found } from './access.ts';
import { membersOf, namedBy, type Members } from './gate.ts';
import { filedByTeam, startOf } from './took-on.ts';
import { withRequired } from './labels.ts';
import type { EventData, ItemState, LabelValue } from './state.ts';
import { WRITTEN_TITLE_MAX } from './state.ts';
import { commit, saveBody, type Pending, type WriteAnswer } from './write.ts';
import { gatesNow, landsIn, saysYes } from './now-gate.ts';

/** The most items one copy makes. */
export const STAMP_MAX = 200;
/** The most new keys an answer names; the rest are one read away. */
const KEYS_SHOWN = 20;
const DAY = 86_400_000;

export interface StampInput {
  /** The copy's first date: the plan's earliest date moves here, and every other date by as much. */
  readonly start?: string | undefined;
  /** The copy's last date: the plan's latest date moves here, and every other date by as much. */
  readonly end?: string | undefined;
  /** The copy's title, in place of the plan's. */
  readonly title?: string | undefined;
  /** A note the copy carries from its first moment, in the same write: who stamped it and why. */
  readonly note?: string | undefined;
}

interface Node {
  readonly f: Found;
  readonly parent: string | null;
}

/** The plan under an item, the item first and each part after the item it is part of; dropped and discarded parts stay behind. */
export async function planUnder(ctx: AppContext, p: Principal, root: Found): Promise<{ nodes: Node[]; hidden: number }> {
  const rows = await ctx.db.query<{ id: string; key: string; parent: string | null }>(
    `with recursive t (id, key, parent, depth) as (
       select id, key, null::text, 0 from items where id = $1
       union all
       select i.id, i.key, t.id, t.depth + 1 from items i join item_links l on l.item_id = i.id and l.rel = 'part-of' join t on l.target = t.id
        where i.class <> 'parked' and t.depth < 12
     ) select id, key, parent from t order by depth, key`,
    [root.item.id],
  );
  if (rows.length > STAMP_MAX) throw badRequest(`${root.item.key} holds ${rows.length} items; Start one like this copies at most ${STAMP_MAX}`);
  const reach = await reachOf(ctx, p);
  const nodes: Node[] = [{ f: root, parent: null }];
  const seen = new Set([root.item.id]);
  let hidden = 0;
  for (const r of rows.slice(1)) {
    if (seen.has(r.id) || !r.parent || !seen.has(r.parent)) continue;
    const f = await findItem(ctx, p, r.key, reach).catch((err: unknown) => (err instanceof HttpError && err.status === 404 ? undefined : Promise.reject(err)));
    if (!f) {
      hidden++;
      continue;
    }
    seen.add(r.id);
    nodes.push({ f, parent: r.parent });
  }
  return { nodes, hidden };
}

/** The names of an item's labels that hold dates. */
const dateLabels = (f: Found): string[] => f.kind.definition.labels.filter((l) => l.type === 'date').map((l) => l.name);

/** How many days the anchor moves the plan: its earliest date to the start named, or its latest to the end. */
export function shiftOf(dates: readonly string[], input: Pick<StampInput, 'start' | 'end'>): number {
  const anchor = input.start ?? input.end;
  if (!anchor || !dates.length) return 0;
  const sorted = [...dates].sort();
  const from = input.start ? sorted[0]! : sorted[sorted.length - 1]!;
  return Math.round((Date.parse(anchor) - Date.parse(from)) / DAY);
}

const moved = (date: string, days: number): string => new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);

function checkInput(input: StampInput): void {
  if (input.start && input.end) throw badRequest('name one anchor: start or end; every other date moves with it');
  for (const d of [input.start, input.end]) if (d !== undefined && (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d)))) throw badRequest('an anchor is a date, as 2026-03-01');
  if (input.title !== undefined && !input.title.trim()) throw badRequest(WRITTEN_TITLE_RULE);
}

/** Refuses a copy the caller may not write: a new item of each kind needs the author role where the kind lives. */
async function requireKinds(ctx: AppContext, p: Principal, nodes: readonly Node[]): Promise<void> {
  const writes = new Set((await accessibleWorkspaces(ctx.db, p)).filter((w) => w.role === 'author').map((w) => w.id));
  for (const n of nodes) {
    if (n.f.locked) throw forbidden(n.f.locked);
    if (n.f.kind.definition.owner) throw badRequest(`${n.f.item.key} is kept by ${n.f.kind.definition.owner}, so a copy of it cannot be made here`);
    if (!writes.has(n.f.kind.workspace_id)) throw forbidden(`a copy makes new ${n.f.kind.address} items, which needs the author role in the space that holds the kind`);
  }
}

async function bodyText(tx: Db, s: ItemState): Promise<string | undefined> {
  return s.bodyId ? (await tx.query<{ text: string }>('select text from item_bodies where id = $1', [s.bodyId]))[0]?.text : undefined;
}

/** Starts a new plan like `ref`: the item and every part under it, as new work, linked back to where it came from. */
export async function stamp(ctx: AppContext, p: Principal, ref: string, given: StampInput, key: string | undefined): Promise<WriteAnswer> {
  checkInput(given);
  const root = await findItem(ctx, p, ref);
  const kept = await keepTitles(ctx, p, [given.title], shapeOfKind(root.kind.definition), (await bodyText(ctx.db, root.item)) ?? '');
  const input = { ...given, title: kept.titles[0] };
  if (input.title !== undefined && input.title.trim().length > WRITTEN_TITLE_MAX) throw badRequest(tooLong('title', input.title.trim().length, WRITTEN_TITLE_RULE));
  const { nodes, hidden } = await planUnder(ctx, p, root);
  if (nodes.length < 2) throw badRequest(`${root.item.key} has no parts, so it is no plan to copy; Start one like this copies an item with parts`);
  await requireKinds(ctx, p, nodes);
  const dates = nodes.flatMap((n) => dateLabels(n.f).map((l) => n.f.item.labels[l]).filter((v): v is string => typeof v === 'string'));
  const days = shiftOf(dates, input);
  const members = new Map<string, Members>();
  for (const n of nodes) if (!members.has(n.f.kind.id)) members.set(n.f.kind.id, await membersOf(ctx.db, p.orgId, n.f.kind.definition));
  const ids = new Map(nodes.map((n) => [n.f.item.id, randomId()]));
  return commit({ ctx, p, key, copy: true }, undefined, async (tx) => {
    const events: Pending[] = [];
    const keys: string[] = [];
    for (const { f, parent } of nodes) {
      const s = f.item;
      const def = f.kind.definition;
      const id = ids.get(s.id)!;
      const { series, number, key: itemKey } = await mint(tx, f.kind);
      keys.push(itemKey);
      const dated = new Set(dateLabels(f));
      const labels = withRequired(def, Object.fromEntries(Object.entries(s.labels).map(([k, v]) => [k, dated.has(k) && typeof v === 'string' && days ? moved(v, days) : v])));
      const text = await bodyText(tx, s);
      // A copy is new work: it passes the gate into now as any new item does (VAN-3164), and an outcome only its owner puts in now waits in next.
      landsIn(def, labels, text ?? undefined, parent !== null);
      if (labels['horizon'] === 'now' && parent === null && gatesNow(def) && !saysYes(p, s.owner)) labels['horizon'] = 'next';
      const bodyId = text?.trim() ? await saveBody(tx, p.orgId, id, text) : null;
      const { state: start, tookOn } = startOf(def, await filedByTeam(tx, f.kind.workspace_id, p.userId));
      const title = parent === null && input.title ? input.title.trim() : s.title;
      const m = members.get(f.kind.id)!;
      const data: EventData[] = [
        { type: 'created', key: itemKey, number, series, kindId: f.kind.id, workspaceId: f.kind.workspace_id, ref: null, title, state: start.id, class: start.class, ...(tookOn ? { tookOn } : {}), askerId: p.userId, ...(p.agent ? { askerAgent: p.agent.id } : {}), labels, revision: null, bodyId, owner: s.owner, scope: s.scope },
        // Each item links back to the one it copies, so a part sits on a line of copies: the same step run again, which forecasts from its own past.
        { type: 'linked', rel: 'came-from', target: s.id },
        ...(parent === null ? [] : [{ type: 'linked', rel: 'part-of', target: ids.get(parent)! } as const]),
        ...(parent === null && input.note ? [{ type: 'noted', text: input.note } as const] : []),
        // The waits among the plan's own parts come along; a wait on anything outside it is the old plan's, not this one's.
        ...s.links.filter((l) => l.rel === 'waits-on' && ids.has(l.target)).map((l): EventData => ({ type: 'linked', rel: 'waits-on', target: ids.get(l.target)! })),
      ];
      events.push(...data.map((d) => ({ id, data: d, named: (x: ItemState) => namedBy(def, x, m) })));
    }
    const shown = keys.slice(1, KEYS_SHOWN + 1);
    const more = keys.length - 1 > shown.length ? `, and ${keys.length - 1 - shown.length} more (vantage_read ${keys[0]}#parts lists them)` : '';
    const when = input.start || input.end ? (dates.length ? `; its dates moved ${days} day${Math.abs(days) === 1 ? '' : 's'}, so it ${input.start ? 'starts' : 'ends'} ${input.start ?? input.end}` : '; the plan holds no dates, so the anchor moved none') : '';
    const unseen = hidden ? `; ${hidden} part${hidden === 1 ? '' : 's'} you may not see stayed behind` : '';
    return { events, line: `${keys[0]} is a new plan like ${root.item.key}, with ${keys.length - 1} part${keys.length === 2 ? '' : 's'}: ${shown.join(', ')}${more}${when}${unseen}${kept.said}`, key: keys[0]!, named: (x) => namedBy(root.kind.definition, x, members.get(root.kind.id)!) };
  });
}

/** The plans a space starts from, as it marks them: item ids, in the order they were marked. */
export const startersOf = (settings: Readonly<Record<string, unknown>>): string[] => (Array.isArray(settings['starters']) ? settings['starters'].filter((x): x is string => typeof x === 'string') : []);

/** Marks an item with parts as a starter of its space, or takes the mark off: a person who writes the space does it. */
export async function markStarter(ctx: AppContext, p: Principal, ref: string, on: boolean): Promise<WriteAnswer> {
  const f = await findItem(ctx, p, ref);
  requireAuthor(f);
  const s = f.item;
  if (on && !(await ctx.db.query("select 1 from items i join item_links l on l.item_id = i.id and l.rel = 'part-of' where l.target = $1 limit 1", [s.id])).length) throw badRequest(`${s.key} has no parts, so it is no plan to start from`);
  const ws = (await ctx.db.query<{ settings: Record<string, unknown> }>('select settings from workspaces where id = $1', [s.workspaceId]))[0]!;
  const was = startersOf(ws.settings);
  const now = on ? [...new Set([...was, s.id])] : was.filter((x) => x !== s.id);
  if (now.length === was.length) return { status: 'unchanged', line: `${s.key} ${on ? 'is a starter already' : 'is no starter'}`, key: s.key };
  await ctx.db.query("update workspaces set settings = jsonb_set(settings, '{starters}', $2::jsonb) where id = $1", [s.workspaceId, JSON.stringify(now)]);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'workspace.update', surface: p.surface, target: `workspace:${s.workspaceId}`, details: { starter: s.key, on } });
  return { status: 'done', line: on ? `${s.key} is a starter: people who add work in its space can start a plan like it` : `${s.key} is no longer a starter`, key: s.key };
}

/** Each space's starters, live and not dropped, in the order it marked them: what create lists where people add work. One read for every space. */
export async function startersFor(db: Db, spaces: readonly { readonly id: string; readonly settings: Readonly<Record<string, unknown>> }[]): Promise<Map<string, { key: string; title: string }[]>> {
  const ids = spaces.flatMap((w) => startersOf(w.settings));
  const out = new Map<string, { key: string; title: string }[]>();
  if (!ids.length) return out;
  const rows = new Map((await db.query<{ id: string; workspace_id: string; key: string; title: string }>("select id, workspace_id, key, title from items where id = any($1::text[]) and class <> 'parked'", [ids])).map((r) => [r.id, r]));
  for (const w of spaces) {
    const list = startersOf(w.settings).map((id) => rows.get(id)).filter((r) => r?.workspace_id === w.id).map((r) => ({ key: r!.key, title: r!.title }));
    if (list.length) out.set(w.id, list);
  }
  return out;
}
