/**
 * The reads behind an approved item's footing (VAN-3111): what an approval
 * pins, the one rule that says the footing moved, and what moved, for the
 * card, the page, and a refused claim. Finding a change costs no model
 * call (VAN-0007): it is links and versions.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces } from '../authz.ts';
import type { Db } from '../db/db.ts';
import { bindingOf } from '../standards/inherit.ts';
import { scopeKey, scopeName } from '../standards/model.ts';
import { editionOf, hasStandards } from '../standards/repo.ts';
import { documentLink, itemLink, recordLink, standardLink } from '../text/links.ts';
import type { Footing, Judged, Pin, Pinned } from './footing.ts';
import { parentOf, type ItemState } from './state.ts';
import { STALE } from './sql-rules.ts';
import { releaseName } from './shipped.ts';
import { workspaceById } from '../workspace-by-id.ts';

/** The rels whose boxes an item rests on. */
const BOX_RELS = ['adds', 'changes', 'retires'];

/** How far up the tree a pin reads: deeper than any plan, and a loop ends. */
const CHAIN_MAX = 32;

/** What the item rests on now, each with its version: the pin an approval keeps. */
export async function pinOf(db: Db, orgId: string, item: Pick<ItemState, 'id' | 'links' | 'workspaceId' | 'scope'>): Promise<Pin> {
  const parent = parentOf(item);
  const items = parent
    ? await db.query<{ id: string; v: string | null }>(
        `with recursive up(id, parent_id, body_id, depth) as (
           select id, parent_id, body_id, 1 from items where id = $1 and org_id = $2
           union all select i.id, i.parent_id, i.body_id, up.depth + 1 from items i join up on i.id = up.parent_id where up.depth < $3 and i.org_id = $2)
         select id, body_id as v from up order by depth`,
        [parent, orgId, CHAIN_MAX],
      )
    : [];
  // The open items it waits on, each by the plan it had (VAN-3204): an approval may rest on their plans before they are built.
  const waited = item.links.filter((l) => l.rel === 'waits-on').map((l) => l.target);
  const before = waited.length
    ? await db.query<{ id: string; v: string | null }>("select id, body_id as v from items where org_id = $1 and id = any($2::text[]) and class not in ('done', 'parked') and not (id = any($3::text[])) order by id", [orgId, [...new Set(waited)], items.map((i) => i.id)])
    : [];
  const linkers = [item.id, ...items.map((i) => i.id)];
  const records = await db.query<{ id: string; v: string | null }>("select distinct d.id, d.substance as v from item_links l join decisions d on d.id = l.target where l.rel = 'decision' and l.item_id = any($1::text[]) order by d.id", [linkers]);
  const targets = item.links.filter((l) => BOX_RELS.includes(l.rel)).map((l) => l.target);
  const boxes = targets.length
    ? await db.query<{ id: string; v: string | null }>("select t.id, t.hash as v from things t where t.org_id = $1 and t.kind = 'box' and t.deleted_at is null and (t.home_id || '#' || t.name) = any($2::text[]) order by t.id", [orgId, [...new Set(targets)]])
    : [];
  return { items: [...items, ...before].map(pinned), records: records.map(pinned), boxes: boxes.map(pinned), standard: await standardPin(db, orgId, item) };
}

const pinned = (r: { id: string; v: string | null }): Pinned => ({ id: r.id, v: r.v });

/** The edition that binds the item's scope; 0 when none is published yet, so the first one counts. Null where the organization keeps no standards. */
async function standardPin(db: Db, orgId: string, item: Pick<ItemState, 'workspaceId' | 'scope'>): Promise<Pin['standard']> {
  if (!(await hasStandards(db, orgId))) return null;
  const scope = scopeKey(item.scope ?? scopeName(await bindingOf(db, orgId, item.workspaceId)));
  return { scope, v: (await editionOf(db, orgId, scope))?.version ?? 0 };
}

/** Whether one item is stale now. */
export async function isStale(db: Db, itemId: string): Promise<boolean> {
  return (await db.query(`select 1 as x from item_rows i join item_kinds k on k.id = i.kind_id where i.id = $1 and ${STALE}`, [itemId])).length > 0;
}

/** One thing that moved under an item: its name, its link, what changed, and the version a verdict that it still holds would judge. */
export interface Moved {
  readonly name: string;
  readonly url: string | null;
  readonly change: string;
  readonly now: Judged;
  /** For a release: the boxes it shipped code under, and the items or commits that did. */
  readonly code?: { readonly boxes: readonly string[]; readonly by: readonly string[] };
}

/** The longest list of moved things a card or a refusal names; the rest are counted. */
export const MOVED_MAX = 8;

/** What moved under a stale item, for a reader who opens the given workspaces; what they cannot open is counted, never named. */
export async function movedUnder(ctx: Pick<AppContext, 'db' | 'config'>, item: { readonly id: string; readonly orgId: string; readonly workspaceId: string; readonly footing: Footing | null }, open: ReadonlySet<string>): Promise<{ moved: Moved[]; hidden: number }> {
  const f = item.footing;
  if (!f || !(await isStale(ctx.db, item.id))) return { moved: [], hidden: 0 };
  const out: Moved[] = [];
  let hidden = 0;
  const seen = (ws: string): boolean => open.has(ws) || (hidden++, false);
  for (const r of await ctx.db.query<{ id: string; key: string; ws: string; ws_id: string; v: string | null }>("select u.id, u.key, w.slug as ws, w.id as ws_id, u.body_id as v from jsonb_to_recordset($1::jsonb) f(id text, v text) join items u on u.id = f.id join workspaces w on w.id = u.workspace_id where u.body_id is distinct from f.v", [JSON.stringify(f.items)])) {
    if (seen(r.ws_id)) out.push({ name: r.key, url: itemLink(ctx, r.ws, r.key), change: 'its text changed since the approval', now: { items: [{ id: r.id, v: r.v }] } });
  }
  for (const r of await ctx.db.query<{ id: string; ref: string; ws: string; ws_id: string; v: string | null; status: string; message: string | null }>(
    `select d.id, g.prefix || '-' || lpad(d.number::text, 4, '0') as ref, w.slug as ws, w.id as ws_id, d.substance as v, d.status,
       (select r.message from decision_revisions r where r.decision_id = d.id and r.created_at > $2::timestamptz order by r.created_at desc limit 1) as message
     from jsonb_to_recordset($1::jsonb) f(id text, v text) join decisions d on d.id = f.id join decision_registries g on g.id = d.registry_id join workspaces w on w.id = g.workspace_id where d.substance is distinct from f.v`,
    [JSON.stringify(f.records), f.at],
  )) {
    if (seen(r.ws_id)) out.push({ name: r.ref, url: recordLink(ctx, r.ws, r.ref), change: r.status === 'accepted' ? `changed: ${r.message || 'refined'}` : `is ${r.status} now${r.message ? `: ${r.message}` : ''}`, now: { records: [{ id: r.id, v: r.v }] } });
  }
  for (const r of await ctx.db.query<{ id: string; box: string; doc: string; ws: string; ws_id: string; v: string | null; gone: boolean }>(
    "select t.id, t.name as box, d.slug as doc, w.slug as ws, w.id as ws_id, t.hash as v, t.deleted_at is not null as gone from jsonb_to_recordset($1::jsonb) f(id text, v text) join things t on t.id = f.id join documents d on d.id = t.home_id join workspaces w on w.id = d.workspace_id where t.deleted_at is not null or t.hash is distinct from f.v",
    [JSON.stringify(f.boxes)],
  )) {
    if (seen(r.ws_id)) out.push({ name: `${r.ws}/${r.doc} box ${r.box}`, url: documentLink(ctx, r.ws, r.doc), change: r.gone ? 'is gone from its document' : 'says something new', now: { boxes: [{ id: r.id, v: r.v }] } });
  }
  // Each release that shipped code under a pinned box, by commits that do not name the item, one entry per release (VAN-0007).
  const shipments = await ctx.db.query<{ repository: string; tag: string; ws: string; ws_id: string; box: string; doc: string; items: string[]; sha: string }>(
    `select s.repository, s.tag, w.slug as ws, w.id as ws_id, t.name as box, d.slug as doc, s.items, s.sha
       from jsonb_to_recordset($1::jsonb) f(id text, v text) join box_shipments s on s.thing_id = f.id join things t on t.id = f.id join documents d on d.id = t.home_id join workspaces w on w.id = d.workspace_id
      where s.at > $2::timestamptz and not exists (select 1 from item_keys x where x.item_id = $3 and x.key = any(s.items)) and not $4::jsonb ? (s.repository || '@' || s.tag)
      order by s.at, s.sha, t.name`,
    [JSON.stringify(f.boxes), f.at, item.id, JSON.stringify(f.shipped ?? [])],
  );
  const releases = new Map<string, { boxes: Set<string>; by: Set<string>; open: boolean }>();
  for (const r of shipments) {
    const name = releaseName(r.repository, r.tag);
    const x = releases.get(name) ?? releases.set(name, { boxes: new Set(), by: new Set(), open: false }).get(name)!;
    if (!open.has(r.ws_id)) continue;
    x.open = true;
    x.boxes.add(`${r.ws}/${r.doc} box ${r.box}`);
    for (const k of r.items.length ? r.items : [`commit ${r.sha.slice(0, 7)}`]) x.by.add(k);
  }
  for (const [name, x] of releases) {
    if (x.open) out.push({ name, url: null, change: `shipped code under ${[...x.boxes].join(', ')} with ${[...x.by].join(', ')}`, now: { shipped: [name] }, code: { boxes: [...x.boxes], by: [...x.by] } });
    else hidden++;
  }
  if (f.standard) {
    const rows = await ctx.db.query<{ version: number; changes: { what: string; change: string; ref: string }[] }>(`select version, changes from standard_editions where org_id = $1 and scope = $2 and state = 'published' and version > $3 and changes @> '[{"what":"line"}]'::jsonb order by version`, [item.orgId, f.standard.scope, f.standard.v]);
    if (rows.length) {
      const last = (await ctx.db.query<{ version: number }>("select max(version) as version from standard_editions where org_id = $1 and scope = $2 and state = 'published'", [item.orgId, f.standard.scope]))[0]!.version;
      const lines = [...new Set(rows.flatMap((e) => e.changes.filter((c) => c.what === 'line').map((c) => `${c.ref} ${c.change}`)))];
      const ws = (await workspaceById(ctx.db, item.workspaceId))?.slug;
      out.push({ name: `standard/${scopeName(f.standard.scope)}@${last}`, url: ws ? standardLink(ctx, ws) : null, change: `lines moved since edition ${f.standard.v}: ${lines.join(', ')}`, now: { standard: { scope: f.standard.scope, v: last } } });
    }
  }
  for (const r of await ctx.db.query<{ id: string; ref: string; ws: string; ws_id: string; v: string | null; seam: string; beside: string }>(
    `select distinct on (r.id) r.id, g.prefix || '-' || lpad(r.number::text, 4, '0') as ref, w.slug as ws, w.id as ws_id, r.substance as v, b.name as seam, pg.prefix || '-' || lpad(p.number::text, 4, '0') as beside
     from jsonb_to_recordset($1::jsonb) f(id text, v text) join decisions p on p.id = f.id join decision_registries pg on pg.id = p.registry_id
       join spine_seams a on a.decision_id = f.id join spine_seams b on b.workspace_id = a.workspace_id and b.n = a.n
       join decisions r on r.id = b.decision_id join decision_registries g on g.id = r.registry_id join workspaces w on w.id = g.workspace_id
     where r.status = 'accepted' and r.accepted_at > $2::timestamptz and not $1::jsonb @> jsonb_build_array(jsonb_build_object('id', r.id))
       and not exists (select 1 from item_links il where il.item_id = $3 and il.rel = 'decision' and il.target = r.id)
     order by r.id, b.n`,
    [JSON.stringify(f.records), f.at, item.id],
  )) {
    if (seen(r.ws_id)) out.push({ name: r.ref, url: recordLink(ctx, r.ws, r.ref), change: `was accepted on the seam ${r.seam}, beside ${r.beside}`, now: { records: [{ id: r.id, v: r.v }] } });
  }
  return { moved: out, hidden };
}

/** What moved under a stale item, as its card carries it: each thing named with its link and what changed, capped, the rest counted. */
export interface StaleCard {
  readonly moved: readonly Omit<Moved, 'now'>[];
  /** How many more moved than the card names; `#footing` lists them all. */
  readonly more: number;
  /** How many moved where the reader cannot open. */
  readonly hidden: number;
}

/** The card's part of what moved. */
export const staleCard = (m: { readonly moved: readonly Moved[]; readonly hidden: number }): StaleCard => ({
  moved: m.moved.slice(0, MOVED_MAX).map(({ name, url, change }) => ({ name, url, change })),
  more: Math.max(0, m.moved.length - MOVED_MAX),
  hidden: m.hidden,
});

/** What moved, as lines a text card or a refusal shows. */
/** What moved under a stale item, as its card says it, among what the reader may open. */
export async function staleOfItem(ctx: AppContext, p: Principal, item: ItemState): Promise<{ stale?: StaleCard }> {
  if (!item.footing) return {};
  const m = await movedUnder(ctx, item, new Set((await accessibleWorkspaces(ctx.db, p)).map((w) => w.id)));
  return m.moved.length || m.hidden ? { stale: staleCard(m) } : {};
}

export function movedLines(s: StaleCard, key: string): string[] {
  const lines = s.moved.map((x) => `${x.name} ${x.change}${x.url ? ` ${x.url}` : ''}`);
  if (s.more) lines.push(`${s.more} more moved; vantage_read ${key}#footing lists them all`);
  if (s.hidden) lines.push(`${s.hidden} more moved where you cannot open`);
  return lines;
}
