/**
 * The solved tickets whoever runs a desk reads (VAN-3223): its Playbook says
 * how many each week, and opening one that somebody else had is reading it.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { dayOf, instantOf } from '../day.ts';
import type { Owner } from '../tracking/owner-shape.ts';
import { itemHref } from '../web/item-href.ts';
import { bookOf, standsOf } from './playbook/book.ts';
import { desksOf, type MyDesk } from './roster.ts';
import { capital, countWord, type Need } from './team-shape.ts';

const DAY_MS = 86_400_000;

/** Keeps that whoever runs the desk read a solved ticket; nothing for anyone else, and nothing for one of their own. */
export async function keepRead(ctx: AppContext, p: Principal, item: { readonly id: string; readonly workspaceId: string; readonly owner: Owner | null }): Promise<void> {
  if (item.owner?.kind === 'user' && item.owner.id === p.userId) return;
  if (!(await desksOf(ctx.dbRead, p)).some((d) => d.id === item.workspaceId && d.standing === 'manager')) return;
  await ctx.db.query('insert into desk_reads (item_id, user_id, org_id, workspace_id) values ($1, $2, $3, $4) on conflict do nothing', [item.id, p.userId, p.orgId, item.workspaceId]);
}

/** The first instant of the week a moment is in, from its Monday. */
export function weekStart(now: number): number {
  const day = Date.parse(`${dayOf(now)}T00:00:00Z`);
  return +instantOf(day - ((new Date(day).getUTCDay() + 6) % 7) * DAY_MS);
}

/** What is left to read this week, and one to start with; none once enough was read, or while nothing was solved to read. */
export async function readNeed(db: Db, p: Principal, desk: MyDesk, now: number): Promise<Need[]> {
  const want = Number(standsOf(await bookOf(db, p.orgId, { id: desk.id, desk: true })).find((s) => s.q.id === 'read')?.answer.pick[0] ?? 0);
  if (!want) return [];
  const since = new Date(weekStart(now));
  const [row] = await db.query<{ read: number; left: number; key: string | null; title: string | null }>(
    `with r as (select count(*)::int as n from desk_reads where workspace_id = $1 and user_id = $2 and at >= $3),
          s as (select i.key, i.title, i.updated_at from items i join item_kinds k on k.id = i.kind_id
                 where i.org_id = $4 and i.workspace_id = $1 and k.root = 'request' and i.class = 'done' and i.updated_at >= $3::timestamptz - interval '7 days' and not (i.owner_kind = 'user' and i.owner_id = $2)
                   and not exists (select 1 from desk_reads x where x.item_id = i.id and x.user_id = $2))
     select r.n as read, (select count(*)::int from s) as left, o.key, o.title from r left join lateral (select key, title from s order by updated_at desc limit 1) o on true`,
    [desk.id, p.userId, since, p.orgId],
  );
  const left = Math.min(want - (row?.read ?? 0), row?.left ?? 0);
  if (!row?.key || left <= 0) return [];
  return [{ id: 'read', title: `${capital(countWord(left))} solved ${left === 1 ? 'ticket' : 'tickets'} left to read this week`, line: `Start with "${row.title}"`, act: { label: 'Read it', href: itemHref(desk.slug, row.key) } }];
}
