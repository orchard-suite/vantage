/**
 * Recent (VAN-5075 point 4): the work items, records, and documents a
 * person opened, and their own files (VAN-5028 point 12), newest first. Opening one again moves it to the top; it
 * is never kept twice. The hub keeps the list, so it follows the person
 * between devices, and reads it through the spaces they may open now, so
 * a thing they lost leaves the list on its own.
 */
import { qualifiedRef } from '@vantage/model';
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import type { DocumentForm } from '../documents/form.ts';
import { RECENT_KEPT, type RecentKind, type RecentThing } from './recent-model.ts';
import { itemHref } from './item-href.ts';
import { recordUrl } from '../decisions/read.ts';

/** Keeps that the person opened a thing, now: a thing already kept moves to the top, and the oldest past the cap go. One statement. */
export async function noteVisit(ctx: AppContext, orgId: string, userId: string, kind: RecentKind, id: string): Promise<void> {
  await ctx.db.query(
    `with opened as (
       insert into recent_visits (user_id, org_id, thing, thing_id) values ($1, $2, $3, $4)
       on conflict (user_id, thing, thing_id) do update set opened_at = now()
     )
     delete from recent_visits
      where user_id = $1 and not (thing = $3 and thing_id = $4)
        and (thing, thing_id) not in (
          select thing, thing_id from recent_visits
           where user_id = $1 and not (thing = $3 and thing_id = $4)
           order by opened_at desc limit $5)`,
    [userId, orgId, kind, id, RECENT_KEPT - 1],
  );
}

/** When the person last opened a thing before now, while its page is still being read; none on their first visit. */
export async function lastVisit(ctx: AppContext, userId: string, kind: RecentKind, id: string): Promise<string | undefined> {
  const row = await maybe<{ opened_at: Date }>(ctx.dbRead, 'select opened_at from recent_visits where user_id = $1 and thing = $2 and thing_id = $3', [userId, kind, id]);
  return row ? new Date(row.opened_at).toISOString() : undefined;
}

interface Row {
  readonly thing: RecentKind;
  readonly thing_id: string;
  readonly opened_at: Date;
  readonly label: string;
  readonly num: number | null;
  readonly title: string;
  readonly workspace_id: string | null;
  readonly slug: string | null;
  readonly form: DocumentForm | null;
}

/** A person's Recent, newest first, holding only what sits in a space they may open, and their own files unless `files` is false. One statement. */
export async function recentThings(ctx: AppContext, userId: string, workspaces: readonly AccessibleWorkspace[], files = true): Promise<RecentThing[]> {
  const rows = await ctx.dbRead.query<Row>(
    `select * from (
       select v.thing, v.thing_id, v.opened_at, i.key as label, null::int as num, i.title, i.workspace_id, null::text as slug, null::text as form
         from recent_visits v join items i on i.id = v.thing_id
        where v.user_id = $1 and v.thing = 'item' and i.workspace_id = any($2::text[])
       union all
       select v.thing, v.thing_id, v.opened_at, r.prefix, d.number, d.title, r.workspace_id, null, null
         from recent_visits v join decisions d on d.id = v.thing_id join decision_registries r on r.id = d.registry_id
        where v.user_id = $1 and v.thing = 'record' and r.workspace_id = any($2::text[])
       union all
       select v.thing, v.thing_id, v.opened_at, d.name, null, d.name, d.workspace_id, d.slug, d.form
         from recent_visits v join documents d on d.id = v.thing_id
        where v.user_id = $1 and v.thing = 'doc' and d.workspace_id = any($2::text[])
       union all
       select v.thing, v.thing_id, v.opened_at, f.name, null, f.name, null, null, null
         from recent_visits v join person_files f on f.user_id = v.user_id and f.file_id = v.thing_id
        where v.user_id = $1 and v.thing = 'file' and $4
     ) t order by opened_at desc limit $3`,
    [userId, workspaces.map((w) => w.id), RECENT_KEPT, files],
  );
  const slugOf = new Map(workspaces.map((w) => [w.id, w.slug]));
  return rows.map((r): RecentThing => {
    const at = r.opened_at.toISOString();
    if (r.thing === 'file') return { kind: 'file', id: r.thing_id, title: r.title, label: r.label, href: `/files/${encodeURIComponent(r.thing_id)}`, at };
    const space = slugOf.get(r.workspace_id!)!;
    const base = { id: r.thing_id, title: r.title, space, at };
    if (r.thing === 'item') return { ...base, kind: 'item', label: r.label, href: itemHref(space, r.label) };
    if (r.thing === 'record') {
      const ref = qualifiedRef(r.label, r.num!);
      return { ...base, kind: 'record', label: ref, href: recordUrl(space, ref) };
    }
    return { ...base, kind: 'doc', label: r.label, href: `/w/${encodeURIComponent(space)}/${encodeURIComponent(r.slug!)}`, form: r.form ?? 'diagram' };
  });
}
