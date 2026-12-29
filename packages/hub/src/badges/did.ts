/**
 * What people do that no other record shows (VAN-5101): a deck presented,
 * a filter typed. The page they did it on says so here, once, by name. It
 * is a note about the person's own hand, so an agent, a token, or an admin
 * viewing as someone else notes nothing.
 */
import type { Db } from '../db/db.ts';
import { WORK_CHANNEL } from '../db/tell.ts';
import type { Principal } from '../auth/principal.ts';
import { addDeeds, someones } from './keep.ts';
import { want } from './people.ts';

/** Every deed a page may note. Each is a small act with nothing to gain but its first. */
export const DOOR_DEEDS = [
  'in-outlook',
  'in-word',
  'in-excel',
  'in-powerpoint',
  'in-teams',
  'mail-to-work',
  'one-stop',
  'whole-handful',
  'quick-question',
  'off-the-map',
  'compared',
  'power-search',
  'many-at-once',
  'presented',
] as const;
export type DoorDeed = (typeof DOOR_DEEDS)[number];

/** Whether the person did this themselves, signed in: never an agent, a token, a connector, or someone viewing as them. */
export const ownHand = (p: Principal): boolean => p.surface !== 'mcp' && !p.agent && !p.token && !p.connector && !p.module && !p.viewAs && (p.via === 'session' || p.via === 'proxy' || p.via === 'none');

/** Notes what a person did, and asks for their badges to be worked out. The same thing done to the same one again notes nothing. */
export async function noteDeeds(db: Db, userId: string, deeds: readonly { readonly deed: string; readonly thing: string }[]): Promise<void> {
  if (!deeds.length) return;
  const who = (await someones(db, [userId])).get(userId);
  const at = new Date();
  if (!who || !(await addDeeds(db, who, 'did', deeds.map((d) => ({ ...d, at }))))) return;
  await want(db, [{ user: userId, groups: [] }]);
  db.tell(WORK_CHANNEL, 'badges');
}
export const noteDeed = (db: Db, userId: string, deed: string, thing = 'once'): Promise<void> => noteDeeds(db, userId, [{ deed, thing }]);

/**
 * The end of a statement that opens a thing someone made: its maker is
 * credited once for each thing another person used, in the same trip.
 * `made` answers its `id`, `org_id`, and `maker`; `opener` is the
 * parameter that names who opened it, null when no one's own hand did.
 */
export const usedByOther = (deed: 'dashboard-opened' | 'view-opened', made: string, opener: string): string => `made as (${made}),
  fresh as (insert into badge_deeds (org_id, user_id, deed, thing, item, at, until, day, source)
    select m.org_id, m.maker, '${deed}', m.id, '', now(), null, (now() at time zone 'utc')::date, 'did' from made m where ${opener}::text is not null and m.maker <> ${opener}::text
    on conflict do nothing returning user_id)
  update badge_people set wanted_at = coalesce(wanted_at, now()) where user_id in (select user_id from fresh)`;
