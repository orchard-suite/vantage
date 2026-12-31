/**
 * The preview hub's pulse (VAN-5067 point 4): a second process that holds
 * open pages for some of the shop's people, so the count of people here
 * passes the few it is left out for; two busy days of every agent's events,
 * so the hour in the top bar and the card's day have a shape; and only the
 * newest chats still moving, since the seed wrote all of them just now.
 */
import type { TestApp } from '../packages/hub/src/testing.ts';
import { keepPulse } from '../packages/hub/src/day/pulse.ts';
import { minuteOf } from '../packages/hub/src/day/pulse-model.ts';

/** How often the people here say so again, well inside the time a process may go quiet. */
const RENEW_MS = 10_000;
const DAYS = 2;
const PEOPLE = 38;
const CHATS = 9;

export async function seedPulse(t: TestApp, orgId: string, by: string): Promise<void> {
  const now = minuteOf(Date.now());
  const counts = new Map<number, number>();
  for (let m = now - DAYS * 24 * 60; m <= now; m++) {
    // The day swells toward its middle and rests at night; the minutes inside it come in bursts.
    const day = 0.55 - 0.45 * Math.cos((((m / 60 + 18) % 24) / 24) * 2 * Math.PI);
    const burst = 1 + 0.6 * Math.sin(m / 5) + 0.4 * Math.sin(m / 1.7);
    const n = Math.round(60 * day * Math.max(0.1, burst));
    if (n > 0) counts.set(m, n);
  }
  await keepPulse(t.ctx.db, { orgId, userId: by }, { run: 'run-floor' }, counts);
  await t.ctx.db.query(
    `update sprout_conversation_rows set updated_at = updated_at - interval '6 minutes'
      where org_id = $1 and state <> 'working' and id not in (select id from sprout_conversation_rows where org_id = $1 order by updated_at desc limit $2)`,
    [orgId, CHATS],
  );
  const here = (): Promise<unknown> =>
    t.ctx.db.query(
      `insert into hub_here (process, org_id, users) select 'preview-floor', $1, array(select id from users where org_id = $1 order by created_at limit $2)
       on conflict (org_id, process) do update set users = excluded.users, at = now()`,
      [orgId, PEOPLE],
    );
  // The floor keeps working while the preview runs, so the bar moves as a busy hub's does.
  // One that stands still keeps the bars it has: how far they grew would say how long ago it started.
  const works = (): Promise<void> => keepPulse(t.ctx.db, { orgId, userId: by }, { run: 'run-floor' }, new Map([[minuteOf(Date.now()), 12]]));
  await here();
  setInterval(() => void Promise.all([here(), ...(process.env['PREVIEW_STANDS'] ? [] : [works()])]).catch(() => undefined), RENEW_MS).unref?.();
}
