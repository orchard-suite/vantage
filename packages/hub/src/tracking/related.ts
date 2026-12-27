/**
 * An item's place among the others, read once for its page and its card
 * (VAN-5011): its parts in any workspace, its parent chain to the top, and
 * its links in both directions, grouped by relation. A thing the reader may
 * not open is counted, never named. Every entry carries the address of its
 * page, so a person and an agent follow the same links.
 */
import { lookOf, type Look } from './look.ts';
import type { Grade } from './grade.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { reachOf, visibleWhere, type Found, type Reach } from './access.ts';
import { stateOf, type KindDef } from './kinds.ts';
import { dayOf } from '../day.ts';
import { ownerKey, ownerLabels } from './owner.ts';
import { forecastOf } from '../forecast/plan.ts';
import { documentLink, itemLink, recordLink } from '../text/links.ts';
import { commitText, isCarrierTarget, isCommitTarget, isReleaseTarget, isVerifiedTarget, parseCommitTarget } from './commit-target.ts';
import { linkText } from './links.ts';
import { isTicketTarget, ticketShown } from './tickets.ts';
import { loadStored, type ImportMap } from '../documents/model.ts';
import type { ItemState, LinkRel } from './state.ts';
import { workspaceById } from '../workspace-by-id.ts';

/** How far up a parent chain is followed; a deeper one is cut at the top. */
const CHAIN_MAX = 12;

/** One part as its parent's page and card list it. */
export interface PartRow {
  readonly key: string;
  readonly title: string;
  readonly url: string;
  readonly workspace: string;
  readonly stateText: string;
  readonly class: ItemState['class'];
  /** What its ring adds to its class (look.ts). */
  readonly look: Look;
  readonly owner: string | null;
  /** The first person working on it, when someone is. */
  readonly holder?: string;
  readonly forecast?: { readonly p50: string; readonly p85: string };
  /** The open part with the latest 85% date: the one its parent finishes with. */
  readonly setsDate?: true;
}

/** A thing a link names, in the words people use, with its page when it has one. */
export interface LinkTarget {
  readonly text: string;
  readonly url?: string;
  readonly title?: string;
  /** For an item: the state it stands in, in its kind's words, and its class. */
  readonly state?: { readonly text: string; readonly cls: ItemState['class']; /** For an item set aside: the day it was. */ readonly since?: string };
}

/** The links of one relation, in one direction. */
export interface LinkGroup {
  readonly label: string;
  readonly targets: readonly LinkTarget[];
}

export interface Related {
  readonly workspace: string;
  /** From the top down to the item's own parent, each with the state it stands in; the reader sees each one. */
  readonly chain: readonly { readonly key: string; readonly title: string; readonly url: string; readonly workspace: string; readonly state: NonNullable<LinkTarget['state']> }[];
  readonly parts: readonly PartRow[];
  /** Every part the reader may see, past the page. */
  readonly partsTotal: number;
  readonly partsDone: number;
  /** Parts in an area of a space the reader is not cleared for: each shows by its state alone, never its key or title (VAN-2033). */
  readonly partsSealed: readonly { readonly stateText: string; readonly class: ItemState['class'] }[];
  /** Every other part the reader may not see. */
  readonly partsHidden: number;
  readonly links: readonly LinkGroup[];
  /** Links whose other end the reader may not see. */
  readonly linksHidden: number;
}

/** A relation's name, read from this item outward and from the other item in. Part-of is the chain and the parts, never a link here. */
const OUT: Partial<Record<LinkRel, string>> = {
  'waits-on': 'Waits on',
  relates: 'Relates to',
  duplicates: 'Duplicates',
  toward: 'Toward',
  'came-from': 'Came from',
  threatens: 'Threatens',
  became: 'Became',
  follows: 'Carries on',
  decision: 'Decisions',
  box: 'Boxes',
  view: 'Views',
  adds: 'Adds',
  changes: 'Changes',
  retires: 'Retires',
  proof: 'Proof',
};
const IN: Partial<Record<LinkRel, string>> = {
  'waits-on': 'Frees',
  relates: 'Relates to',
  duplicates: 'Duplicated by',
  toward: 'Worked toward by',
  'came-from': 'Led to',
  threatens: 'Threatened by',
  became: 'Came of',
  follows: 'Carried on by',
  proof: 'Proves',
};
/** The order groups read in: what holds it, what it holds, then what it is about and what proves it. */
const ORDER = ['Waits on', 'Frees', 'Relates to', 'Duplicates', 'Duplicated by', 'Toward', 'Worked toward by', 'Came from', 'Led to', 'Threatens', 'Threatened by', 'Became', 'Came of', 'Carries on', 'Carried on by', 'Decisions', 'Boxes', 'Views', 'Adds', 'Changes', 'Retires', 'Proof', 'Proves'];

interface ItemRow {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly class: ItemState['class'];
  readonly workspace: string;
  readonly definition: KindDef;
  readonly owner_kind: 'user' | 'team' | null;
  readonly owner_id: string | null;
  readonly holders: readonly string[];
  readonly grade: Grade | null;
  readonly state_since: Date;
}

const ITEM_COLUMNS = `i.id, i.key, i.title, i.state, i.class, w.slug as workspace, k.definition, i.owner_kind, i.owner_id, i.holders, i.grade, i.state_since`;
const ITEM_FROM = 'items i join workspaces w on w.id = i.workspace_id join item_kinds k on k.id = i.kind_id';

/** An item's state in its kind's words, with its class. */
const stateWords = (r: ItemRow): NonNullable<LinkTarget['state']> => ({ text: stateOf(r.definition, r.state)?.text ?? r.state, cls: r.class, ...(r.class === 'parked' ? { since: dayOf(r.state_since) } : {}) });

/** The items among these ids the reader may see. */
async function seenItems(ctx: AppContext, reach: Reach, orgId: string, ids: readonly string[]): Promise<Map<string, ItemRow>> {
  if (!ids.length) return new Map();
  const vis = visibleWhere(reach, 3);
  const rows = await ctx.dbRead.query<ItemRow>(`select ${ITEM_COLUMNS} from ${ITEM_FROM} where i.org_id = $1 and i.id = any($2::text[]) and ${vis.sql}`, [orgId, [...ids], ...vis.params]);
  return new Map(rows.map((r) => [r.id, r]));
}

/** The chain of parents above an item, top first, stopping below the first one the reader may not see. */
async function chainOf(ctx: AppContext, reach: Reach, item: ItemState): Promise<Related['chain']> {
  const vis = visibleWhere(reach, 3);
  // One read walks up and reads each parent with whether the reader may see it.
  const up = await ctx.dbRead.query<ItemRow & { depth: number; seen: boolean }>(
    `with recursive up(id, depth) as (select parent_id, 1 from items where id = $2 and parent_id is not null
       union all select i.parent_id, up.depth + 1 from items i join up on i.id = up.id where i.parent_id is not null and up.depth < ${CHAIN_MAX})
     select ${ITEM_COLUMNS}, up.depth, (${vis.sql}) as seen from up join ${ITEM_FROM} on i.id = up.id where i.org_id = $1 order by up.depth`,
    [item.orgId, item.id, ...vis.params],
  );
  const chain: Related['chain'][number][] = [];
  for (const [n, r] of up.entries()) {
    // A parent missing from the read, or one the reader may not see, ends the chain.
    if (r.depth !== n + 1 || !r.seen) break;
    chain.push({ key: r.key, title: r.title, url: itemLink(ctx, r.workspace, r.key), workspace: r.workspace, state: stateWords(r) });
  }
  return chain.reverse();
}

/** What the other end of each link is, for this reader: an item, a record, a box or view, or a commit. */
async function targetsOf(ctx: AppContext, p: Principal, reach: Reach, itemId: string, links: readonly { rel: LinkRel; target: string }[]): Promise<{ targets: (LinkTarget | undefined)[]; hidden: number }> {
  const itemIds = links.filter((l) => !l.target.includes(':') && !l.target.includes('#') && l.rel !== 'decision').map((l) => l.target);
  const items = await seenItems(ctx, reach, p.orgId, itemIds);
  // A discarded item the reader may see is named as discarded, never counted as hidden (VAN-3109).
  const vis = visibleWhere(reach, 2);
  const discarded = new Set(itemIds.length ? (await ctx.dbRead.query<{ id: string }>(`select i.id from item_rows i where i.id = any($1::text[]) and i.discarded is not null and ${vis.sql}`, [itemIds, ...vis.params])).map((r) => r.id) : []);
  const open = new Map((await accessibleWorkspaces(ctx.db, p)).map((w) => [w.id, w.slug]));
  const recIds = links.filter((l) => l.rel === 'decision' || l.target.startsWith('record:')).map((l) => l.target.replace(/^record:/, ''));
  const records = recIds.length ? await ctx.dbRead.query<{ id: string; prefix: string; number: number; title: string; workspace_id: string }>('select d.id, g.prefix, d.number, d.title, g.workspace_id from decisions d join decision_registries g on g.id = d.registry_id where d.id = any($1::text[])', [recIds]) : [];
  const recById = new Map(records.map((r) => [r.id, r]));
  const docIds = links.filter((l) => l.target.includes('#') && !l.target.includes(':')).map((l) => l.target.split('#')[0]!);
  const docs = docIds.length ? await ctx.dbRead.query<{ id: string; slug: string; workspace_id: string; yaml: string | null; imports: ImportMap | null }>('select d.id, d.slug, d.workspace_id, v.yaml, v.imports from documents d left join versions v on v.id = d.head_version_id where d.id = any($1::text[])', [docIds]) : [];
  const docById = new Map(docs.map((d) => [d.id, d]));
  // What each linked document holds now: a box or view deleted since the link was made is marked gone, never dropped.
  const holds = new Map(docs.map((d) => {
    const model = d.yaml === null ? undefined : loadStored(d.yaml, d.imports ?? {}).model;
    return [d.id, { boxes: new Set(model?.nodes.keys()), views: new Set(model?.views.map((v) => v.id)) }];
  }));
  let hidden = 0;
  const targets = await Promise.all(
    links.map(async (l): Promise<LinkTarget | undefined> => {
      const t = l.target;
      if (isCommitTarget(t)) {
        const c = parseCommitTarget(t);
        return { text: commitText(t), ...(c ? { url: `https://${c.repository}/commit/${c.sha}` } : {}) };
      }
      const rec = recById.get(t.replace(/^record:/, ''));
      if (rec) {
        const slug = open.get(rec.workspace_id);
        const ref = `${rec.prefix}-${String(rec.number).padStart(4, '0')}`;
        if (!slug) return void hidden++;
        return { text: ref, url: recordLink(ctx, slug, ref), title: rec.title };
      }
      const it = items.get(t);
      if (it) return { text: it.key, url: itemLink(ctx, it.workspace, it.key), title: it.title, state: stateWords(it) };
      const [docId, id] = t.split('#');
      const doc = docId ? docById.get(docId) : undefined;
      if (doc && id && !t.includes(':')) {
        const slug = open.get(doc.workspace_id);
        if (!slug) return void hidden++;
        const held = holds.get(doc.id);
        const view = l.rel === 'view';
        if (held && !(view ? held.views : held.boxes).has(id)) return { text: `${slug}/${doc.slug}#${id} (${view ? 'view' : 'box'} deleted)`, url: documentLink(ctx, slug, doc.slug) };
        return { text: `${slug}/${doc.slug}#${id}`, url: `${documentLink(ctx, slug, doc.slug)}#${encodeURIComponent(id)}` };
      }
      if (discarded.has(t)) return { text: await linkText(ctx, l.rel, t) };
      if (!t.includes(':') && !t.includes('#')) return void hidden++;
      // A ticket: named in the hub's words, with its title, its page there, and where it stands, as its connector last read it.
      if (isTicketTarget(t)) return { text: await linkText(ctx, l.rel, t), ...(await ticketShown(ctx.dbRead, itemId, l.rel, t)) };
      // An incident: named in the hub's words, with no page of its own here.
      return { text: await linkText(ctx, l.rel, t) };
    }),
  );
  return { targets, hidden };
}

function grouped(entries: readonly { label: string; target: LinkTarget }[]): LinkGroup[] {
  const by = new Map<string, LinkTarget[]>();
  for (const e of entries) {
    const list = by.get(e.label) ?? [];
    if (!list.some((x) => x.text === e.target.text)) list.push(e.target);
    by.set(e.label, list);
  }
  return ORDER.filter((l) => by.has(l)).map((label) => ({ label, targets: by.get(label)! }));
}

/** An item's parts, parent chain, and links both ways, as this reader may see them; `limit` caps the parts listed. */
export async function relatedOf(ctx: AppContext, p: Principal, f: Found, limit: number): Promise<Related> {
  const { item } = f;
  const reach = await reachOf(ctx, p);
  const vis = visibleWhere(reach, 3);
  const [ws, chain, partsRead, linked] = await Promise.all([
    workspaceById(ctx.dbRead, item.workspaceId),
    chainOf(ctx, reach, item),
    // One read takes the parts the reader sees and, by their state alone, those in an area of a space the reader is not cleared for.
    ctx.dbRead.query<ItemRow & { seen: boolean }>(`select ${ITEM_COLUMNS}, (${vis.sql}) as seen from ${ITEM_FROM} where i.org_id = $1 and i.id in (select l.item_id from item_links l where l.rel = 'part-of' and l.target = $2) and ((${vis.sql}) or (w.area_of is not null and w.owner_user_id is null)) order by i.key`, [item.orgId, item.id, ...vis.params]),
    // The links in, each with its item as the reader may see it, and beside them how many parts there are in all: parts are every item linked part-of this one, as a goal is part of several goals (VAN-3104) and work's one link is its parent.
    ctx.dbRead.query<{ parts: number } & Partial<ItemRow & { rel: LinkRel; link_from: string; seen: boolean }>>(
      `select c.n as parts, x.* from (select count(*)::int as n from item_links where rel = 'part-of' and target = $2) c
         left join lateral (select l.rel, l.item_id as link_from, ${ITEM_COLUMNS}, coalesce(${vis.sql}, false) as seen from item_links l left join (${ITEM_FROM}) on i.id = l.item_id and i.org_id = $1 where l.target = $2 and l.rel <> 'part-of') x on true`,
      [item.orgId, item.id, ...vis.params],
    ),
  ]);
  const partsAll = linked[0]?.parts ?? 0;
  const incoming = linked.flatMap((l) => (l.link_from && l.rel ? [{ rel: l.rel, row: l.seen && l.id ? (l as ItemRow) : undefined }] : []));
  const partRows = partsRead.filter((r) => r.seen);
  const sealedRows = partsRead.filter((r) => !r.seen);
  const fc = await forecastOf(ctx.db, item.orgId);
  const owners = await ownerLabels(ctx.dbRead, [...partRows.map((r) => (r.owner_kind && r.owner_id ? { kind: r.owner_kind, id: r.owner_id } : null)), ...partRows.flatMap((r) => r.holders.map((id) => ({ kind: 'user' as const, id })))]);
  const rows: PartRow[] = partRows.map((r) => {
    const x = fc.items[r.id];
    const holder = r.holders.map((id) => owners.get(`user:${id}`)).find(Boolean);
    return {
      key: r.key,
      title: r.title,
      url: itemLink(ctx, r.workspace, r.key),
      workspace: r.workspace,
      stateText: stateOf(r.definition, r.state)?.text ?? r.state,
      class: r.class,
      look: lookOf({ class: r.class, grade: r.grade, live: r.holders.length > 0 }),
      owner: r.owner_kind && r.owner_id ? (owners.get(ownerKey({ kind: r.owner_kind, id: r.owner_id })) ?? 'a person') : null,
      ...(holder ? { holder } : {}),
      ...(x ? { forecast: { p50: x.p50, p85: x.p85 } } : {}),
    };
  });
  // The part the parent finishes with: the open one whose 85% date is last.
  const open = rows.filter((r) => r.forecast && (r.class === 'not-started' || r.class === 'in-progress'));
  const last = open.reduce<PartRow | undefined>((a, b) => (!a || b.forecast!.p85 > a.forecast!.p85 || (b.forecast!.p85 === a.forecast!.p85 && b.forecast!.p50 > a.forecast!.p50) ? b : a), undefined);
  const parts = rows.map((r) => (r === last ? { ...r, setsDate: true as const } : r));
  const outgoing = item.links.filter((l) => OUT[l.rel] && !isReleaseTarget(l.target) && !isCarrierTarget(l.target) && !isVerifiedTarget(l.target));
  const out = await targetsOf(ctx, p, reach, item.id, outgoing);
  const entries = [
    ...outgoing.flatMap((l, i) => (out.targets[i] ? [{ label: OUT[l.rel]!, target: out.targets[i]! }] : [])),
    ...incoming.flatMap(({ rel, row: r }) => (r && IN[rel] ? [{ label: IN[rel]!, target: { text: r.key, url: itemLink(ctx, r.workspace, r.key), title: r.title, state: stateWords(r) } }] : [])),
  ];
  return {
    workspace: ws?.slug ?? '',
    chain,
    parts: parts.slice(0, limit),
    partsTotal: rows.length,
    partsDone: rows.filter((r) => r.class === 'done').length,
    partsSealed: sealedRows.map((r) => ({ stateText: stateOf(r.definition, r.state)?.text ?? r.state, class: r.class })),
    partsHidden: partsAll - rows.length - sealedRows.length,
    links: grouped(entries),
    linksHidden: out.hidden + incoming.filter((l) => IN[l.rel] && !l.row).length,
  };
}
