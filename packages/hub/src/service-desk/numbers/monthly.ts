/**
 * The numbers of a person's desks, sent to them on the first of each month
 * once they ask (VAN-5108). Each is told only of the desks they stand on
 * that day, read as them, in the words their page has.
 */
import type { AppContext } from '../../context.ts';
import type { Db } from '../../db/db.ts';
import type { Principal } from '../../auth/principal.ts';
import { HttpError } from '../../http.ts';
import { personPrincipal } from '../../models/desk.ts';
import { notifyPerson, setChannels } from '../../notify/notify.ts';
import { listed } from '../playbook/words.ts';
import { desksOf } from '../roster.ts';
import { numbersDesks, type NumbersDesk } from './look.ts';
import { liveNumbersOf, numbersOf } from './numbers.ts';
import { DAYS, numbersHref, WHAT_WORDS, type Tile } from './shape.ts';

/** Whether a person has the numbers sent. */
export const monthlyOn = async (db: Db, userId: string): Promise<boolean> => (await db.query('select 1 from desk_monthly where user_id = $1', [userId])).length > 0;

/** The organizations somebody has them sent in. */
export const monthlyOrgs = async (db: Db): Promise<string[]> => (await db.query<{ id: string }>('select distinct org_id as id from desk_monthly')).map((r) => r.id);

/** Has the numbers sent to a person from now on, or no more. */
export async function setMonthly(ctx: AppContext, p: Principal, on: boolean): Promise<void> {
  if (!on) {
    await ctx.db.query('delete from desk_monthly where user_id = $1', [p.userId]);
    return;
  }
  if (!(await desksOf(ctx.db, p)).length) throw new HttpError(404, 'You do not stand on a service desk. The owner of its space says who reads its numbers.');
  await ctx.db.query('insert into desk_monthly (user_id, org_id) values ($1, $2) on conflict do nothing', [p.userId, p.orgId]);
  // To have them sent is to pick email for them (VAN-6003).
  await setChannels(ctx, p.userId, { numbers: 'email' });
}

/** One desk in a few lines: pure. */
export const deskLines = (name: string, tiles: readonly Tile[]): string => [name, ...tiles.map((t) => `${WHAT_WORDS[t.what]}: ${t.big}. ${t.line}.`)].join('\n');

async function deskText(ctx: AppContext, p: Principal, desk: NumbersDesk, now: number): Promise<string> {
  const numbers = await numbersOf(ctx, p.orgId, [desk], 0, now);
  // A catalog that does not answer costs the calls, never the rest.
  const calls = numbers.picks.includes('calls')
    ? await liveNumbersOf(ctx, p, [desk], 0, now).then(
        (l) => l.calls,
        (e: unknown) => void ctx.log.warn('desk.monthly.calls', { desk: desk.slug, err: e instanceof Error ? e.message : String(e) }),
      )
    : undefined;
  return deskLines(desk.name, numbers.picks.flatMap((w) => (w === 'calls' ? calls : numbers.tiles.find((t) => t.what === w)) ?? []));
}

/** Sends each person the numbers of their desks: once for a day, however often it runs. */
export async function sendMonthly(ctx: AppContext, orgId: string, day: string, now = Date.now()): Promise<number> {
  const people = await ctx.db.query<{ user_id: string }>('select user_id from desk_monthly where org_id = $1 order by user_id', [orgId]);
  let sent = 0;
  for (const { user_id: userId } of people) {
    const p = await personPrincipal(ctx.db, userId);
    const desks = p ? await desksOf(ctx.db, p) : [];
    if (!p || !desks.length) continue;
    const { all } = await numbersDesks(ctx, p, undefined);
    const lines: string[] = [];
    for (const d of all) lines.push(await deskText(ctx, p, d, now));
    const link = new URL(numbersHref(all[0]!.slug, { all: all.length > 1 }), ctx.config.PUBLIC_URL).href;
    const { row } = await notifyPerson(ctx, { orgId, workspaceId: null, userId, kind: 'numbers', title: `The numbers of ${listed(all.map((d) => d.name))}, last ${DAYS} days`, body: lines.join('\n\n'), link, once: `desk-numbers:${day}` });
    if (row) sent++;
  }
  ctx.log.info('desk.monthly', { orgId, day, people: people.length, sent });
  return sent;
}
