/** What the title judge read, kept once for each title, with the first line under it and the rule it was read by, so nothing is read twice and a change to any of the three is read again (VAN-3150). */
import type { Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { TITLE_RULE } from './title-judge.ts';

/** Why the reader keeps a title it wrote itself, as passed. */
export const MENDED_WHY = 'written by the cold reader to pass';

const WHY_MAX = 600;

/** SQL for the first line of a text, as a short mark of it. */
export const OPENED = (text: string): string => `md5(split_part(ltrim(coalesce(${text}, ''), E' \\n\\r\\t'), E'\\n', 1))`;

/** Keeps a verdict on one title. Answers whether these words were never read before. */
export async function keepRead(db: Db, r: { readonly orgId: string; readonly id: string; readonly title: string; readonly opened: string; readonly pass: boolean; readonly why: string }): Promise<boolean> {
  const [row] = await db.query<{ fresh: boolean }>(
    `insert into title_reads (id, org_id, target_id, title, pass, why, rule, opening) values ($1, $2, $3, $4, $5, $6, $7, $8)
     on conflict (target_id, title) do update set pass = excluded.pass, why = excluded.why, rule = excluded.rule, opening = excluded.opening, at = now() returning (xmax = 0) as fresh`,
    [`tread_${randomId()}`, r.orgId, r.id, r.title, r.pass, r.why.slice(0, WHY_MAX), TITLE_RULE, r.opened],
  );
  return row?.fresh === true;
}

/** Keeps that the door read an item's title and passed it, so the reader does not read it again. */
export async function keepDoorRead(db: Db, orgId: string, key: string, title: string): Promise<void> {
  const [row] = await db.query<{ id: string; opened: string }>(`select t.id, ${OPENED('b.text')} as opened from items t left join item_bodies b on b.id = t.body_id where t.org_id = $1 and t.key = $2 and t.title = $3`, [orgId, key, title]);
  if (row) await keepRead(db, { orgId, id: row.id, title, opened: row.opened, pass: true, why: 'passed as it was written' });
}
