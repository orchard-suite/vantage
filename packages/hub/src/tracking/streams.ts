/**
 * Initiatives (VAN-3165): an initiative counts with its parts, and
 * work under no initiative shares one line of its own, per kind. An initiative
 * starts at most its kind's `start_limit` items at a time; a paused item
 * counts until it ships, drops, or its owner sets it aside
 * (VAN-3164). A started item is one under way or paused with no open
 * part: an initiative with open parts is never the item, its parts are.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { personLabels } from '../auth/people.ts';
import { agentLabels } from '../auth/agents.ts';
import type { KindDef } from './kinds.ts';
import type { ItemState } from './state.ts';
import type { AppContext } from '../context.ts';
import { itemLink, titledLink } from '../text/links.ts';

/** An item (aliased `i`) is started: under way or paused, and no part of it is open. */
const STARTED_LEAF = "(i.class = 'in-progress' and not exists (select 1 from items c where c.parent_id = i.id and c.class in ('not-started', 'in-progress')))";

/** An initiative's top: its initiative, or none for work under no initiative. */
export interface StreamTop {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly workspace: string;
}

/** One started item, with who is on it: the people who hold it and the agent whose claim lives. */
export interface Started {
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly workspace: string;
  readonly kindId: string;
  readonly top: StreamTop | null;
  readonly holder?: string;
}

/** The initiative at the top of an item's initiative, or null when it is work under no initiative: no parent and no part. */
export async function streamTop(db: Db, itemId: string): Promise<StreamTop | null> {
  const top = await maybe<StreamTop & { parts: boolean }>(
    db,
    `with recursive up(id, parent_id) as (select id, parent_id from items where id = $1 union all select p.id, p.parent_id from items p join up on p.id = up.parent_id)
     select i.id, i.key, i.title, (select w.slug from workspaces w where w.id = i.workspace_id) as workspace, exists (select 1 from items c where c.parent_id = i.id) as parts
       from up join items i on i.id = up.id where up.parent_id is null`,
    [itemId],
  );
  return top && (top.id !== itemId || top.parts) ? { id: top.id, key: top.key, title: top.title, workspace: top.workspace } : null;
}

interface StartedRow {
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly workspace: string;
  readonly kind_id: string;
  readonly holders: string[];
  readonly claim_agent: string | null;
  readonly top_id: string | null;
  readonly top_key: string | null;
  readonly top_title: string | null;
  readonly top_workspace: string | null;
}

/** Who is on each started row, in words: the people who hold it, else the agent whose claim lives. */
async function withHolders(db: Db, rows: readonly StartedRow[]): Promise<Started[]> {
  const people = await personLabels(db, rows.flatMap((r) => r.holders));
  const agents = await agentLabels(db, rows.map((r) => r.claim_agent));
  return rows.map((r) => {
    const holder = r.holders.length ? r.holders.map((id) => people.get(id) ?? id).join(', ') : r.claim_agent ? agents.get(r.claim_agent) : undefined;
    const top = r.top_id ? { id: r.top_id, key: r.top_key!, title: r.top_title!, workspace: r.top_workspace! } : null;
    return { key: r.key, title: r.title, state: r.state, workspace: r.workspace, kindId: r.kind_id, top, ...(holder ? { holder } : {}) };
  });
}

const STARTED_COLUMNS = `i.key, i.title, i.state, i.kind_id, (select w.slug from workspaces w where w.id = i.workspace_id) as workspace, i.holders,
  case when i.claim_until > now() then i.claim_agent end as claim_agent`;

/** The started items of an initiative other than `beside`: under its initiative, or of its kind under no initiative. */
export async function startedIn(db: Db, orgId: string, top: StreamTop | null, kindId: string, beside: string): Promise<Started[]> {
  const rows = top
    ? await db.query<StartedRow>(
        `with recursive down(id) as (select id from items where parent_id = $2 union all select c.id from items c join down on c.parent_id = down.id)
         select ${STARTED_COLUMNS}, $2::text as top_id, $3::text as top_key, $4::text as top_title, $5::text as top_workspace
           from items i where i.org_id = $1 and i.id in (select id from down) and i.id <> $6 and ${STARTED_LEAF} order by i.key`,
        [orgId, top.id, top.key, top.title, top.workspace, beside],
      )
    : await db.query<StartedRow>(
        `select ${STARTED_COLUMNS}, null as top_id, null as top_key, null as top_title, null as top_workspace
           from items i where i.org_id = $1 and i.kind_id = $2 and i.parent_id is null and i.id <> $3 and ${STARTED_LEAF} order by i.key`,
        [orgId, kindId, beside],
      );
  return withHolders(db, rows);
}

/**
 * Why taking this item would start one past its initiative's limit, or
 * undefined when it may start: it is not yet started, it is no initiative
 * with open parts, its kind sets a limit, and its initiative already has that
 * many started items.
 */
export async function startWait(db: Db, ctx: Pick<AppContext, 'config'>, def: Pick<KindDef, 'startLimit'>, s: Pick<ItemState, 'id' | 'orgId' | 'kindId' | 'key' | 'class'>): Promise<string | undefined> {
  const limit = def.startLimit ?? 0;
  if (!limit || s.class !== 'not-started') return undefined;
  if (await maybe(db, "select 1 as x from items where parent_id = $1 and class in ('not-started', 'in-progress')", [s.id])) return undefined;
  const link = (x: Pick<Started, 'key' | 'title' | 'workspace'>): string => titledLink(x.key, x.title, itemLink(ctx, x.workspace, x.key));
  const top = await streamTop(db, s.id);
  const started = await startedIn(db, s.orgId, top, s.kindId, s.id);
  if (started.length < limit) return undefined;
  const stream = top ? `the initiative of ${link(top)}` : 'the initiative of work under no initiative';
  const items = started.map((x) => `${link(x)} (${x.holder ? `held by ${x.holder}` : 'nobody holds it'})`).join(', ');
  return `${s.key} waits: ${stream} starts ${limit} item${limit === 1 ? '' : 's'} at a time, and ${items} ${started.length === 1 ? 'is' : 'are'} started (VAN-3165). Finish ${started.length === 1 ? 'it' : 'one'}, or its owner sets it aside, and ${s.key} may start`;
}

/** Every started item of these kinds' initiatives, by initiative: each initiative in key order, then work under no initiative. */
export async function inFlight(db: Db, orgId: string, kindIds: readonly string[]): Promise<{ readonly top: StreamTop | null; readonly items: readonly Started[] }[]> {
  if (!kindIds.length) return [];
  const rows = await db.query<StartedRow>(
    `with recursive up(start, id, parent_id) as (
       select i.id, i.id, i.parent_id from items i where i.org_id = $1 and i.kind_id = any($2::text[]) and ${STARTED_LEAF}
       union all select up.start, p.id, p.parent_id from items p join up on p.id = up.parent_id)
     select ${STARTED_COLUMNS}, t.id as top_id, t.key as top_key, t.title as top_title, (select w.slug from workspaces w where w.id = t.workspace_id) as top_workspace
       from items i join up on up.start = i.id and up.parent_id is null left join items t on t.id = up.id and t.id <> i.id
      order by t.key nulls last, i.key`,
    [orgId, [...kindIds]],
  );
  const groups = new Map<string, { top: StreamTop | null; items: Started[] }>();
  for (const x of await withHolders(db, rows)) {
    const id = x.top?.id ?? '';
    const g = groups.get(id) ?? { top: x.top, items: [] };
    g.items.push(x);
    groups.set(id, g);
  }
  return [...groups.values()];
}

/** The board's first lines (VAN-3164): what is in flight, by initiative, each with who holds it or that nobody does. */
export async function inFlightLines(db: Db, ctx: Pick<AppContext, 'config'>, orgId: string, kindIds: readonly string[]): Promise<string[]> {
  const streams = await inFlight(db, orgId, kindIds);
  const link = (x: Pick<Started, 'key' | 'title' | 'workspace'>): string => titledLink(x.key, x.title, itemLink(ctx, x.workspace, x.key));
  const total = streams.reduce((n, g) => n + g.items.length, 0);
  if (!total) return ['in flight: nothing; no initiative has an item started'];
  return [
    `in flight, by initiative (${total}):`,
    ...streams.flatMap((g) => [`  ${g.top ? link(g.top) : 'work under no initiative'}:`, ...g.items.map((x) => `    ${link(x)}  ${x.state}  ${x.holder ? `held by ${x.holder}` : 'nobody holds it'}`)]),
  ];
}
