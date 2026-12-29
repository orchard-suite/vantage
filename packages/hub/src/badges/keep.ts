/**
 * Keeping what people did (VAN-5102): the deeds worked out for a person or
 * an item are compared with the ones kept, and only what differs is
 * written, so a pass that finds nothing new writes nothing. A deed read
 * whole each time leaves when it is no longer true; one noted at the door
 * or worked out once only comes.
 */
import type { Db } from '../db/db.ts';
import { clockIn, timeZone } from '../day.ts';
import { knownZone } from '../prefs/model.ts';
import { ITEM_DEEDS } from './item-deeds.ts';
import { groupSql, type Group } from './person-deeds.ts';

export interface Kept {
  readonly deed: string;
  readonly thing: string;
  readonly at: Date;
  readonly item?: string;
  readonly until?: Date | null;
  /** The day it fell on, when that is not the day of `at`. */
  readonly day?: string;
}

interface Row extends Kept {
  readonly user: string;
}

export interface Someone {
  readonly id: string;
  readonly orgId: string;
  /** Where they are, for the day a deed fell on. */
  readonly zone: string;
}

/** The people named, each with the zone their days are told in; one that is gone is left out. */
export async function someones(db: Db, ids: readonly string[]): Promise<Map<string, Someone>> {
  if (!ids.length) return new Map();
  const rows = await db.query<{ id: string; org_id: string; zone: string | null }>(
    "select u.id, u.org_id, coalesce(p.value, o.value) #>> '{}' as zone from users u left join person_prefs p on p.user_id = u.id and p.name = 'time.zone' left join org_prefs o on o.org_id = u.org_id and o.name = 'time.zone' where u.id = any($1::text[])",
    [[...new Set(ids)]],
  );
  return new Map(rows.map((r) => [r.id, { id: r.id, orgId: r.org_id, zone: r.zone && knownZone(r.zone) ? r.zone : timeZone() }]));
}

const keyOf = (r: { user: string; deed: string; thing: string; item?: string }): string => `${r.user}\n${r.deed}\n${r.thing}\n${r.item ?? ''}`;

async function write(db: Db, source: string, rows: readonly Row[], people: ReadonlyMap<string, Someone>, clash: string): Promise<string[]> {
  const named = rows.flatMap((r) => {
    const who = people.get(r.user);
    return who ? [{ ...r, orgId: who.orgId, day: r.day ?? clockIn(who.zone, r.at).day }] : [];
  });
  if (!named.length) return [];
  const wrote = await db.query<{ user_id: string }>(
    `insert into badge_deeds (org_id, user_id, deed, thing, item, at, until, day, source)
       select x.*, $9 from unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::timestamptz[], $7::timestamptz[], $8::date[]) as x
       on conflict (user_id, deed, thing, item, source) do ${clash} returning user_id`,
    [named.map((r) => r.orgId), named.map((r) => r.user), named.map((r) => r.deed), named.map((r) => r.thing), named.map((r) => r.item ?? ''), named.map((r) => r.at), named.map((r) => r.until ?? null), named.map((r) => r.day), source],
  );
  return [...new Set(wrote.map((r) => r.user_id))];
}

/** Makes what is kept under `source`, as `where` narrows it, exactly `next`; answers who changed. */
async function replace(db: Db, source: string, where: string, param: unknown, next: readonly Row[]): Promise<string[]> {
  const held = await db.query<{ user_id: string; deed: string; thing: string; item: string; at: Date; until: Date | null }>(`select user_id, deed, thing, item, at, until from badge_deeds where source = $1 and ${where}`, [source, param]);
  const old = new Map(held.map((h) => [keyOf({ ...h, user: h.user_id }), h]));
  const fresh: Row[] = [];
  for (const n of next) {
    const k = keyOf(n);
    const h = old.get(k);
    old.delete(k);
    // A day is told once: only a deed whose moment moved is told again.
    if (!h || h.at.getTime() !== n.at.getTime() || (h.until?.getTime() ?? 0) !== (n.until?.getTime() ?? 0)) fresh.push(n);
  }
  const gone = [...old.values()];
  if (gone.length) {
    await db.query('delete from badge_deeds d using unnest($2::text[], $3::text[], $4::text[], $5::text[]) as x(u, deed, thing, item) where d.source = $1 and d.user_id = x.u and d.deed = x.deed and d.thing = x.thing and d.item = x.item', [
      source,
      gone.map((g) => g.user_id),
      gone.map((g) => g.deed),
      gone.map((g) => g.thing),
      gone.map((g) => g.item),
    ]);
  }
  const people = await someones(db, fresh.map((f) => f.user));
  const wrote = await write(db, source, fresh, people, 'update set at = excluded.at, until = excluded.until, day = excluded.day');
  return [...new Set([...wrote, ...gone.map((g) => g.user_id)])];
}

/** Reads these items' deeds again; answers whose changed. */
export async function keepItems(db: Db, ids: readonly string[]): Promise<string[]> {
  if (!ids.length) return [];
  const rows = await db.query<{ uid: string; deed: string; thing: string; item: string; at: Date; until: Date | null }>(ITEM_DEEDS, [ids]);
  return replace(db, 'items', 'item = any($2::text[])', ids, rows.map((r) => ({ user: r.uid, deed: r.deed, thing: r.thing, item: r.item, at: r.at, until: r.until })));
}

/** Reads one group of a person's deeds again; answers whether any changed. */
export async function keepGroup(db: Db, who: Someone, email: string, group: Group): Promise<boolean> {
  const rows = await db.query<Kept>(groupSql(group), [who.orgId, who.id, email]);
  return (await replace(db, group.name, 'user_id = $2', who.id, rows.map((r) => ({ ...r, user: who.id })))).length > 0;
}

/** Adds deeds that only ever come; one already kept stays as it was. Answers whether any was new. */
export async function addDeeds(db: Db, who: Someone, source: string, deeds: readonly Kept[]): Promise<boolean> {
  const once = new Map(deeds.map((d) => [keyOf({ ...d, user: who.id }), { ...d, user: who.id }]));
  return (await write(db, source, [...once.values()], new Map([[who.id, who]]), 'nothing')).length > 0;
}
