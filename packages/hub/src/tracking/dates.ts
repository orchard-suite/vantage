/**
 * An item's plan in time. `start` and `end` are date labels the roadmap
 * item and its kin carry; `promised` stays a date someone promised. A
 * parent's span is worked out from its parts when it is read, the earliest
 * start to the latest end of every item under it, and never stored as the
 * parent's own labels.
 */
import type { Db } from '../db/db.ts';
import { badRequest } from '../http.ts';
import type { KindDef } from './kinds.ts';
import type { LabelValue } from './state.ts';

/** A span worked out from an item's parts: either end may be unknown when no part gives it. */
export interface Span {
  readonly start: string | null;
  readonly end: string | null;
  readonly parts: number;
}

/** Refuses labels that end, or fall due, before the item starts, when the kind has both. */
export function checkDates(def: KindDef, labels: Readonly<Record<string, LabelValue>>): void {
  const has = (n: string): boolean => def.labels.some((l) => l.name === n && l.type === 'date');
  const start = labels['start'];
  if (!has('start') || typeof start !== 'string') return;
  for (const [name, words] of [['end', 'ends'], ['due', 'is due']] as const) {
    const v = labels[name];
    if (has(name) && typeof v === 'string' && v < start) throw badRequest(`${name} ${v} is before start ${start}; an item ${words} on or after the day it starts`);
  }
}

const DATE = "'^\\d{4}-\\d{2}-\\d{2}$'";

/**
 * The SQL for the span of the item whose id is `idSql`, as json {start, end, parts}, or null when it has no parts. Most items have none, so the walk down starts only under one that does.
 * It asks for one part, by the index on the parent: written as `exists`, a list planned to hold many rows reads every item of the hub first, to test the few it shows.
 */
export function spanSql(idSql: string): string {
  return `case when (select c.id from items c where c.parent_id = ${idSql} limit 1) is not null then (with recursive d(id, labels) as (select c.id, c.labels from items c where c.parent_id = ${idSql} union select c.id, c.labels from items c join d on c.parent_id = d.id)
     select case when count(*) = 0 then null else jsonb_build_object('start', min(d.labels ->> 'start') filter (where d.labels ->> 'start' ~ ${DATE}), 'end', max(d.labels ->> 'end') filter (where d.labels ->> 'end' ~ ${DATE}), 'parts', count(*)) end from d) end`;
}

/** A span as the query answered it, kept only when a part gives it a date. */
export function spanFrom(raw: Span | null): Span | undefined {
  if (!raw || (raw.start === null && raw.end === null)) return undefined;
  return { start: raw.start, end: raw.end, parts: Number(raw.parts) };
}

/** What a parent's open parts say of its days (VAN-3140): the earliest day one that waits on the date starts, and the latest day one is due. */
export interface PartDays {
  readonly start?: string;
  readonly due?: string;
}

/**
 * What an item's parts say of its days, in one read of the parts at any
 * depth: the span every part gives it, and the days its open parts roll up
 * to (VAN-3140), the earliest day one that waits on the date starts and the
 * latest day one is due.
 */
export async function daysUnder(db: Db, itemId: string): Promise<{ span: Span | undefined; partDays: PartDays | undefined }> {
  const open = "i.class not in ('done', 'parked')";
  const row = (await db.query<{ span: Span | null; start: string | null; due: string | null }>(
    `with recursive d(id) as (select c.id from items c where c.parent_id = $1 union select c.id from items c join d on c.parent_id = d.id)
     select case when count(*) = 0 then null else jsonb_build_object('start', min(i.labels ->> 'start') filter (where i.labels ->> 'start' ~ ${DATE}), 'end', max(i.labels ->> 'end') filter (where i.labels ->> 'end' ~ ${DATE}), 'parts', count(*)) end as span,
            min(i.labels ->> 'start') filter (where i.labels ->> 'start' ~ ${DATE} and i.labels ->> 'start' > hub_today() and i.class = 'not-started' and i.began is null) as start,
            max(i.labels ->> 'due') filter (where i.labels ->> 'due' ~ ${DATE} and ${open}) as due
       from items i where i.id in (select id from d)`,
    [itemId],
  ))[0];
  const partDays = row?.start || row?.due ? { ...(row.start ? { start: row.start } : {}), ...(row.due ? { due: row.due } : {}) } : undefined;
  return { span: spanFrom(row?.span ?? null), partDays };
}

/** A parent's part days in one line: `the first waiting part starts 2026-12-11; the last part is due 2026-12-20`. */
export function partDaysText(d: PartDays): string {
  return [d.start ? `the first waiting part starts ${d.start}` : '', d.due ? `the last part is due ${d.due}` : ''].filter(Boolean).join('; ');
}

/** A span in one line: `2026-01-05 to 2026-03-20, from 3 parts`. */
export function spanText(s: Span): string {
  return `${s.start ?? 'no start'} to ${s.end ?? 'no end'}, from ${s.parts} part${s.parts === 1 ? '' : 's'}`;
}

/**
 * The latest state change among an item's parts and the items it names as
 * proof, and with `toward` the items that count toward it. Each is found by
 * its own index; an OR across them reads every item in the hub for every
 * row, which a page of a hundred rows pays a hundred times.
 */
export function proofAtSql(idSql: string, toward: boolean): string {
  const parts = [
    `select c.state_since as s from items c where c.parent_id = ${idSql}`,
    `select c.state_since from item_links l join items c on c.id = l.target where l.item_id = ${idSql} and l.rel = 'proof'`,
    ...(toward ? [`select c.state_since from item_links l join items c on c.id = l.item_id where l.target = ${idSql} and l.rel = 'toward'`] : []),
  ];
  return `(select max(s) from (${parts.join(' union all ')}) parts)`;
}
