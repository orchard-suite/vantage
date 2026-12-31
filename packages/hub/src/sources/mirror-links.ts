/**
 * The links between a mirror's items, as its tracker says them. Each
 * ticket's links are kept as the tracker last said them, so a link to a
 * ticket that arrives in a later batch is made when it arrives. A ticket's
 * parent makes its item `part-of` the parent's, at any depth, whatever kind
 * either is: the tracker says what sits under what. A ticket of another
 * project, a parent or any other, is the item another mirror of the same
 * site holds. A link is also settled from what is kept (`settleLinks`):
 * every run finds the items not yet part of their ticket's parent, or not
 * yet linked to another project's, so an item mirrored before the other
 * project was gains its links with no ticket read again. A tracker that
 * stops naming a ticket of a project that no longer mirrors here takes no
 * link away: that work is the hub's own now, and a tracker names no ticket
 * of a project it has archived.
 */
import type { Ticket } from '@vantage/connectors';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { membersOf, namedBy } from '../tracking/gate.ts';
import { kindById } from '../tracking/kinds.ts';
import { commit } from '../tracking/write.ts';
import { stateById } from '../tracking/store.ts';
import type { EventData, LinkRel } from '../tracking/state.ts';
import { isVersionRef, versionRef } from '../tracking/version-ref.ts';
import type { MirrorRow } from './mirror.ts';

/** The most items one run links from what is kept; the next run goes on. */
const SETTLE_MOST = 5_000;

/** The links a mirror keeps between items, read from the tracker's side of each ticket. */
const MIRRORED: readonly LinkRel[] = ['part-of', 'waits-on', 'duplicates', 'relates', 'toward'];

/** Whose links are made: the mirror, and who writes it. */
export interface Linking {
  readonly ctx: AppContext;
  readonly p: Principal;
  readonly m: MirrorRow;
}

/** The items mirrored from the same tracker site as `$1` (org), `$2` (tracker), and `$3` (site), in whichever space holds them: the mirror, or the team's space its work moved into (VAN-3209). */
export const SITE_ITEMS = `(select i.id, i.ref, i.workspace_id, i.parent_id from items i join workspaces sw on sw.id = i.workspace_id or sw.folded_into = i.workspace_id join workspace_mirrors sm on sm.workspace_id = sw.id where sm.org_id = $1 and sm.tracker = $2 and sm.site = $3 and i.ref is not null and (sw.folded_into is null or starts_with(i.ref, sm.project || '-')))`;
/** The items of `SITE_ITEMS` whose own project still mirrors here. */
const MIRRORING = `(select x.id from ${SITE_ITEMS} x join workspace_mirrors xm on xm.workspace_id = x.workspace_id and xm.live)`;
export const siteOf = (m: MirrorRow): readonly unknown[] => [m.org_id, m.tracker, m.site];

/** Keeps each ticket's links as the tracker last said them. A ticket has one parent, the first it names; any other reads as related. The versions it names are kept too: `toward` each it is to ship in, `relates` to each it was found in. */
export async function keepLinks(db: Db, workspaceId: string, tickets: readonly Ticket[]): Promise<void> {
  for (const t of tickets) {
    await db.query('delete from workspace_mirror_links where workspace_id = $1 and from_ref = $2', [workspaceId, t.key]);
    const parent = t.links.find((l) => l.type === 'subtask-of');
    const versions = [...(t.versions?.fixes ?? []).map((id) => ({ type: 'toward', key: versionRef(id) })), ...(t.versions?.affects ?? []).map((id) => ({ type: 'relates', key: versionRef(id) }))];
    for (const l of [...t.links.map((x) => (x.type === 'subtask-of' && x !== parent ? { type: 'relates', key: x.key } : x)), ...versions]) await db.query('insert into workspace_mirror_links (workspace_id, from_ref, type, to_ref) values ($1, $2, $3, $4) on conflict do nothing', [workspaceId, t.key, l.type, l.key]);
  }
}

/** Whether an item sits under another, at any depth. */
async function sitsUnder(db: Db, id: string, aboveId: string): Promise<boolean> {
  const up = await db.query<{ id: string }>('with recursive up(id) as (select $1::text union select i.parent_id from item_rows i join up on i.id = up.id where i.parent_id is not null) select id from up', [id]);
  return up.some((r) => r.id === aboveId);
}

/**
 * Makes the links of these items match what the tracker says: a parent is
 * `part-of`; a block is `waits-on`; a duplicate is `duplicates`; a pair that
 * relates is one link, from the lower key; a version is `toward` where the
 * ticket is to ship in it, and `relates` where it was found in it. A parent that still sits under
 * the item, since its own move is not read yet, waits for the next run.
 */
async function linkRefs({ ctx, p, m }: Linking, refs: readonly string[]): Promise<number> {
  const ws = m.workspace_id;
  const rows = await ctx.db.query<{ from_ref: string; type: string; to_ref: string }>('select from_ref, type, to_ref from workspace_mirror_links where workspace_id = $1 and from_ref = any($2::text[]) order by from_ref, type, to_ref', [ws, [...refs]]);
  const items = await ctx.db.query<{ id: string; ref: string }>('select id, ref from item_rows where workspace_id = $1 and ref is not null', [ws]);
  const byRef = new Map(items.map((i) => [i.ref, i.id]));
  const mine = new Set(items.map((i) => i.id));
  // A ticket this space does not hold may be an item of another mirror of the site.
  const away = [...new Set(rows.filter((l) => !isVersionRef(l.to_ref) && !byRef.has(l.to_ref)).map((l) => l.to_ref))];
  const abroad = new Map((away.length ? await ctx.db.query<{ id: string; ref: string }>(`select id, ref from ${SITE_ITEMS} s where ref = any($4::text[]) order by workspace_id desc`, [...siteOf(m), away]) : []).map((i) => [i.ref, i.id]));
  const linksOf = new Map<string, typeof rows>();
  for (const l of rows) linksOf.set(l.from_ref, [...(linksOf.get(l.from_ref) ?? []), l]);
  let linked = 0;
  for (const ref of refs) {
    const id = byRef.get(ref);
    const s = id ? await stateById(ctx.db, id) : undefined;
    const kind = s ? await kindById(ctx.db, s.kindId) : undefined;
    if (!s || !kind) continue;
    const parent = s.links.find((l) => l.rel === 'part-of')?.target;
    const want: { rel: LinkRel; target: string }[] = [];
    for (const l of linksOf.get(ref) ?? []) {
      const target = byRef.get(l.to_ref) ?? abroad.get(l.to_ref);
      if (!target || target === s.id) continue;
      if (l.type === 'subtask-of') {
        if (target !== parent && (await sitsUnder(ctx.db, target, s.id))) ctx.log.info('mirror.parent.waits', { workspaceId: ws, item: s.key, parent: l.to_ref });
        else if (!want.some((x) => x.rel === 'part-of')) want.push({ rel: 'part-of', target });
      } else if (l.type === 'depends-on') want.push({ rel: 'waits-on', target });
      else if (l.type === 'duplicates') want.push({ rel: 'duplicates', target });
      else if (l.type === 'toward') want.push({ rel: 'toward', target });
      else if (l.type === 'relates' && (isVersionRef(l.to_ref) || ref < l.to_ref)) want.push({ rel: 'relates', target });
    }
    const out = s.links.filter((l) => MIRRORED.includes(l.rel) && l.rel !== 'part-of' && !mine.has(l.target)).map((l) => l.target);
    const sited = new Set((out.length ? await ctx.db.query<{ id: string }>(`select id from ${MIRRORING} s where id = any($4::text[])`, [...siteOf(m), out]) : []).map((x) => x.id));
    const have = s.links.filter((l) => MIRRORED.includes(l.rel) && (mine.has(l.target) || (l.rel !== 'part-of' && sited.has(l.target))));
    // An item is part of one parent: a part-of another space holds goes when the tracker names a parent, or when it was the tracker's and is no more.
    const old = parent !== undefined && !mine.has(parent) ? parent : undefined;
    const theirs = old !== undefined && (want.some((x) => x.rel === 'part-of') || (await ctx.db.query(`select 1 from ${MIRRORING} s where id = $4`, [...siteOf(m), old])).length > 0);
    if (theirs) have.push({ rel: 'part-of', target: old! });
    const events: EventData[] = [
      ...have.filter((h) => !want.some((x) => x.rel === h.rel && x.target === h.target)).map((h) => ({ type: 'unlinked' as const, rel: h.rel, target: h.target })),
      ...want.filter((x, i) => !have.some((h) => h.rel === x.rel && h.target === x.target) && want.findIndex((y) => y.rel === x.rel && y.target === x.target) === i).map((x) => ({ type: 'linked' as const, rel: x.rel, target: x.target })),
    ];
    if (!events.length) continue;
    const members = await membersOf(ctx.db, m.org_id, kind.definition);
    await commit({ ctx, p, key: undefined, quiet: true }, s.id, async () => ({ events: events.map((data) => ({ id: s.id, data })), line: `linked ${s.key} as its tracker does`, key: s.key, named: (x) => namedBy(kind.definition, x, members) }));
    linked += events.filter((e) => e.type === 'linked').length;
  }
  return linked;
}

/** Makes the links of a batch's tickets, and of every item that names one of them, match what the tracker says; answers how many it made. */
export async function reconcileLinks(r: Linking, keys: readonly string[]): Promise<number> {
  const named = await r.ctx.db.query<{ from_ref: string }>('select distinct from_ref from workspace_mirror_links where workspace_id = $1 and to_ref = any($2::text[])', [r.m.workspace_id, [...keys]]);
  return linkRefs(r, [...new Set([...keys, ...named.map((x) => x.from_ref)])]);
}

/** Gives each item its place under its ticket's parent and its links to other projects' tickets, where the hub holds the other item and the link is not made; answers how many it made. */
export async function settleLinks(r: Linking): Promise<number> {
  const owed = await r.ctx.db.query<{ ref: string }>(
    `select l.from_ref as ref
       from workspace_mirror_links l join items c on c.workspace_id = l.workspace_id and c.ref = l.from_ref
       join ${SITE_ITEMS} s on s.ref = l.to_ref and s.id <> c.id
      where l.workspace_id = $4 and l.type = 'subtask-of'
      group by l.from_ref
     having not bool_or(s.id is not distinct from c.parent_id)
      union
     select l.from_ref
       from workspace_mirror_links l join items c on c.workspace_id = l.workspace_id and c.ref = l.from_ref
       join ${SITE_ITEMS} s on s.ref = l.to_ref and s.workspace_id <> l.workspace_id
      where l.workspace_id = $4 and (l.type in ('depends-on', 'duplicates') or (l.type = 'relates' and l.from_ref collate "C" < l.to_ref collate "C"))
      group by l.from_ref, l.type, l.to_ref
     having not bool_or(exists (select 1 from item_links k where k.item_id = c.id and k.target = s.id and k.rel = case l.type when 'depends-on' then 'waits-on' else l.type end))
      order by ref limit ${SETTLE_MOST}`,
    [...siteOf(r.m), r.m.workspace_id],
  );
  return owed.length ? linkRefs(r, owed.map((x) => x.ref)) : 0;
}
