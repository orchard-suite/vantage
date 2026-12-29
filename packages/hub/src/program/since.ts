/**
 * What changed in a program since the caller last read it (VAN-0003). The
 * hub keeps a bookmark per person, per agent acting for them, and per
 * scope: a position in the change feed. `program/<scope>#since` answers the
 * item events after it in the scope's tree, by item, with the status
 * editions published and the decision records written or changed since,
 * and moves the bookmark to what it answered. The card only counts them,
 * and moves nothing.
 */
import { TIME_SEEN, timeSeenBy } from '../tracking/time-seen.ts';
import { qualifiedRef } from '@vantage/model';
import { accessibleWorkspaces, readerOf } from '../authz.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { noteDeed } from '../badges/did.ts';
import { dayOf } from '../day.ts';
import { reachOf, visibleWhere } from '../tracking/access.ts';
import { scopeArgs, scopeSql, scopeTree } from '../tracking/owner.ts';
import type { EventData } from '../tracking/state.ts';
import { clip } from '../tracking/notices.ts';
import { feedHead } from '../tracking/feed.ts';
import { KEPT, underIds } from '../tracking/item-facts.ts';

/** A first read, with no bookmark yet, looks back this far. */
export const FIRST_LOOK_DAYS = 7;
/** The most events one read of the change takes; past it the bookmark stops there and the next read goes on. */
export const SINCE_EVENTS = 200;
/** The most items it names; the rest are counted. */
export const SINCE_ITEMS = 40;
/** Below this many items, a tree's change is read by its items, not by walking the feed. */
const FEW_ITEMS = 1000;

export interface Bookmark {
  readonly position: number;
  readonly readAt: Date;
}

const agentOf = (p: Principal): string => p.agent?.id ?? '';

export async function bookmarkOf(ctx: AppContext, p: Principal, scope: string): Promise<Bookmark | undefined> {
  const r = await maybe<{ position: string | number; read_at: Date }>(ctx.db, 'select position, read_at from program_bookmarks where org_id = $1 and user_id = $2 and agent_id = $3 and scope = $4', [p.orgId, p.userId, agentOf(p), scope]);
  return r ? { position: Number(r.position), readAt: new Date(r.read_at) } : undefined;
}

async function setBookmark(ctx: AppContext, p: Principal, scope: string, position: number, at: Date): Promise<void> {
  await ctx.db.query(
    `insert into program_bookmarks (org_id, user_id, agent_id, scope, position, read_at) values ($1, $2, $3, $4, $5, $6)
       on conflict (org_id, user_id, agent_id, scope) do update set position = excluded.position, read_at = excluded.read_at`,
    [p.orgId, p.userId, agentOf(p), scope, position, at],
  );
}

interface Changed {
  readonly position: string | number;
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly data: EventData;
}

/** The item events after `from` and up to `head`, in the scope's tree the caller may see, oldest first. */
async function changedAfter(ctx: AppContext, p: Principal, scope: string, from: { position: number } | { at: Date }, limit: number, head: number): Promise<Changed[]> {
  const vis = visibleWhere(await reachOf(ctx, p), 5);
  const n = 5 + vis.params.length;
  const after = 'position' in from ? 'e.position > $2' : 'e.at > $2';
  const read = (under: string) =>
    `select e.position, i.key, i.title, i.state, e.data from item_events e cross join lateral (select * from items i where i.id = e.item_id offset 0) i where e.org_id = $1 and ${after} and e.position <= $4 and ${under} and ${TIME_SEEN('e', 3)} and ${vis.sql} order by e.position limit ${limit}`;
  // A tree of few items reads its items' events by their index; a larger one walks the feed, where its events come often enough that the walk soon finds them. Until the facts are kept, the walk tests each event's item.
  const few = `array_length(${underIds('$1', `$${n}::text[]`, `array[$${n + 1}::text]`, FEW_ITEMS)}, 1) < ${FEW_ITEMS}`;
  const sql = `select * from ((${read(`${KEPT} and coalesce(${few}, true) and e.item_id = any(${underIds('$1', `$${n}::text[]`, `array[$${n + 1}::text]`)})`)}) union all (${read(`not (${KEPT} and coalesce(${few}, true)) and ${scopeSql(1, n)}`)})) x order by position limit ${limit}`;
  return ctx.dbRead.query<Changed>(
    sql,
    [p.orgId, 'position' in from ? from.position : from.at, await timeSeenBy(ctx.dbRead, readerOf(p)), head, ...vis.params, ...scopeArgs(await scopeTree(ctx.db, p.orgId, scope))],
  );
}

interface RecordRow {
  readonly prefix: string;
  readonly number: number;
  readonly title: string;
  readonly status: string;
  readonly updated_at: Date;
}

/** The decision records written or changed after `since`, in the registries of the scope's tree's workspaces the caller may open, oldest first. */
async function recordsAfter(ctx: AppContext, p: Principal, scope: string, since: Date): Promise<RecordRow[]> {
  const open = (await accessibleWorkspaces(ctx.db, p)).map((w) => w.id);
  return ctx.dbRead.query<RecordRow>(
    `select r.prefix, d.number, d.title, d.status, d.updated_at from decisions d join decision_registries r on r.id = d.registry_id join workspaces w on w.id = r.workspace_id
      where d.org_id = $1 and d.updated_at > $3 and w.id = any($4::text[]) and w.scope = any($2::text[]) order by d.updated_at limit ${SINCE_ITEMS + 1}`,
    [p.orgId, (await scopeTree(ctx.db, p.orgId, scope)).under, since, open],
  );
}

/** How much changed since the bookmark, for the card's line; it moves nothing. */
export async function sinceLine(ctx: AppContext, p: Principal, scope: string): Promise<string> {
  const mark = await bookmarkOf(ctx, p, scope);
  const rows = await changedAfter(ctx, p, scope, mark ?? { at: new Date(Date.now() - FIRST_LOOK_DAYS * 86_400_000) }, SINCE_EVENTS + 1, await feedHead(ctx.db, p.orgId));
  const items = new Set(rows.map((r) => r.key)).size;
  const n = rows.length > SINCE_EVENTS ? `more than ${SINCE_EVENTS}` : String(rows.length);
  const when = mark ? `since you last read it ${dayOf(mark.readAt)}` : `in the last ${FIRST_LOOK_DAYS} days (you have not read it yet)`;
  const records = (await recordsAfter(ctx, p, scope, mark?.readAt ?? new Date(Date.now() - FIRST_LOOK_DAYS * 86_400_000))).length;
  const recorded = records ? `${records > SINCE_ITEMS ? `more than ${SINCE_ITEMS}` : records} decision record${records === 1 ? '' : 's'} written or changed` : '';
  if (!rows.length) return recorded ? `${recorded} ${when}.` : `Nothing changed ${when}.`;
  return `${n} change${rows.length === 1 ? '' : 's'} on ${items} item${items === 1 ? '' : 's'}${recorded ? `, and ${recorded},` : ''} ${when}.`;
}

/** One event in a few words. */
function said(d: EventData): string {
  switch (d.type) {
    case 'moved':
    case 'restated':
      return `moved to ${d.to}`;
    case 'linked':
      return `linked ${d.rel}`;
    case 'changed':
      return `changed ${Object.keys(d).filter((k) => k !== 'type').join(', ')}`;
    default:
      return d.type;
  }
}

/** The change since the bookmark, by item, and the bookmark moved to what it answered. */
export async function readSince(ctx: AppContext, p: Principal, scope: string, now = new Date()): Promise<string> {
  const mark = await bookmarkOf(ctx, p, scope);
  // The bookmark never passes an event that has yet to commit (VAN-3120).
  const head = await feedHead(ctx.db, p.orgId);
  const rows = await changedAfter(ctx, p, scope, mark ?? { at: new Date(now.getTime() - FIRST_LOOK_DAYS * 86_400_000) }, SINCE_EVENTS, head);
  const full = rows.length === SINCE_EVENTS;
  // A read that took every change moves the bookmark to the feed's head, past events outside the scope too.
  const to = full ? Number(rows[rows.length - 1]!.position) : head;
  const byItem = new Map<string, { title: string; state: string; said: string[] }>();
  for (const r of rows) {
    const x = byItem.get(r.key) ?? byItem.set(r.key, { title: r.title, state: r.state, said: [] }).get(r.key)!;
    const w = said(r.data);
    if (x.said[x.said.length - 1] !== w) x.said.push(w);
  }
  const since = mark ? `since ${dayOf(mark.readAt)} (feed ${mark.position})` : `in the last ${FIRST_LOOK_DAYS} days, your first read`;
  const lines = [`program/${scope}#since: ${rows.length} change${rows.length === 1 ? '' : 's'} on ${byItem.size} item${byItem.size === 1 ? '' : 's'} ${since}`];
  const items = [...byItem].reverse();
  for (const [key, x] of items.slice(0, SINCE_ITEMS)) lines.push(`- ${key} ${clip(x.title, 80)} (now ${x.state}): ${clip(x.said.join(', '), 120)}`);
  if (items.length > SINCE_ITEMS) lines.push(`${items.length - SINCE_ITEMS} more items changed. more: vantage_read <KEY>#history for one of them`);
  const from = mark?.readAt ?? new Date(now.getTime() - FIRST_LOOK_DAYS * 86_400_000);
  const editions = await ctx.dbRead.query<{ scope: string; number: number; published_at: Date }>(`select scope, number, published_at from status_editions where org_id = $1 and state = 'published' and published_at > $3 and scope = any($2::text[]) order by published_at`, [p.orgId, (await scopeTree(ctx.db, p.orgId, scope)).under, from]);
  for (const e of editions) lines.push(`- status/${e.scope}@${e.number} published ${dayOf(e.published_at)}`);
  const records = await recordsAfter(ctx, p, scope, from);
  for (const d of records.slice(0, SINCE_ITEMS)) lines.push(`- record ${qualifiedRef(d.prefix, d.number)} ${clip(d.title, 80)} (now ${d.status}): written or changed ${dayOf(d.updated_at)}. more: vantage_read ${qualifiedRef(d.prefix, d.number)}#decision`);
  if (records.length > SINCE_ITEMS) lines.push(`More records changed. more: vantage_outline ${records[0]!.prefix}`);
  if (!rows.length && !editions.length && !records.length) lines.push('Nothing changed.');
  if (full) lines.push(`More changed than one read takes. The bookmark stops at feed ${to}; read program/${scope}#since again for the rest.`);
  else lines.push(`Your bookmark is now at feed ${to}; the next read of #since answers only what changes after it.`);
  await setBookmark(ctx, p, scope, to, now);
  // A person's own agent, off the hub, catching them up.
  if (p.agent && !p.conversation && !p.background) await noteDeed(ctx.db, p.userId, 'field-office');
  return lines.join('\n');
}
