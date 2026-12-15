/**
 * Wakes as text (ORC-1021, ORC-1027): `wakes` answers what became of the
 * last seven days of wakes, as markdown an agent reads a section at a time
 * (`wakes#by-machine-and-app`, `wakes#failed-or-never-landed`,
 * `wakes#cannot-be-woken`). A person reads their own; a reader of the
 * Health room reads every person's.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { can } from '../roles.ts';
import { sha256 } from '../crypto.ts';
import { WAKE_HOLD_MINUTES } from './wake-shape.ts';

export const WAKES_ADDRESS = 'wakes';
const DAYS = 7;
const LISTED = 30;

/** A wake with no turn this long after it landed never started one. */
const NO_TURN = `(w.outcome = 'landed' and w.outcome_at < now() - make_interval(mins => ${WAKE_HOLD_MINUTES}))`;

interface Rate {
  readonly machine: string | null;
  readonly app: string | null;
  readonly woke: number;
  readonly turned: number;
  readonly landed: number;
  readonly failed: number;
  readonly missed: number;
  readonly unwakeable: number;
  readonly waiting: number;
}

interface Failed {
  readonly item_key: string;
  readonly machine: string | null;
  readonly app: string | null;
  readonly woke_at: Date;
  readonly outcome: string | null;
  readonly reason: string | null;
  readonly person: string;
}

interface Wakes {
  readonly everyone: boolean;
  readonly rates: readonly Rate[];
  readonly failed: readonly Failed[];
  readonly failedAll: number;
  readonly cannot: readonly { readonly machine: string; readonly person: string }[];
}

async function wakesOf(ctx: AppContext, p: Principal): Promise<Wakes> {
  const everyone = can(p, 'health', 'read');
  const args = [p.orgId, everyone ? null : p.userId];
  const mine = '($2::text is null or w.user_id = $2)';
  const recent = `w.org_id = $1 and ${mine} and w.woke_at > now() - make_interval(days => ${DAYS})`;
  const n = (cond: string) => `count(*) filter (where ${cond})::int`;
  const rates = await ctx.db.query<Rate>(
    `select w.machine, w.app, count(*)::int as woke, ${n("w.outcome = 'turn'")} as turned, ${n("w.outcome = 'landed'")} as landed,
            ${n("w.outcome in ('failed', 'no-session', 'app-gone')")} as failed, ${n("w.outcome = 'missed'")} as missed,
            ${n("w.outcome = 'no-listener'")} as unwakeable, ${n('w.outcome is null')} as waiting
       from wake_outcomes w where ${recent} group by w.machine, w.app order by count(*) desc, w.machine, w.app`,
    args,
  );
  const failing = `${recent} and (w.outcome in ('failed', 'no-session', 'app-gone', 'missed', 'no-listener') or ${NO_TURN})`;
  const failed = await ctx.db.query<Failed>(
    `select w.item_key, w.machine, w.app, w.woke_at, w.outcome, w.reason, coalesce(u.display_name, 'a person') as person
       from wake_outcomes w join users u on u.id = w.user_id where ${failing} order by w.woke_at desc limit ${LISTED}`,
    args,
  );
  const failedAll = failed.length < LISTED ? failed.length : ((await ctx.db.query<{ n: number }>(`select count(*)::int as n from wake_outcomes w where ${failing}`, args))[0]?.n ?? 0);
  const cannot = await ctx.db.query<{ machine: string; person: string }>(
    `select distinct r.seat ->> 'machine' as machine, coalesce(u.display_name, 'a person') as person
       from runs r join users u on u.id = r.user_id
      where r.org_id = $1 and ($2::text is null or r.user_id = $2) and r.started_at > now() - make_interval(days => 30) and r.seat ->> 'machine' is not null
        and not exists (select 1 from listeners l where l.org_id = r.org_id and l.user_id = r.user_id and l.machine = r.seat ->> 'machine')
      order by 1, 2`,
    args,
  );
  return { everyone, rates, failed, failedAll, cannot };
}

const pct = (a: number, b: number): string => (b ? `${Math.round((a / b) * 100)}%` : 'none');

function why(f: Failed): string {
  if (f.outcome === 'landed') return 'landed, and no turn ran';
  if (f.outcome === 'no-listener') return `cannot be woken: ${f.reason ?? 'no listener'}`;
  return `${f.outcome}${f.reason ? `: ${f.reason}` : ''}`;
}

export function wakesText(w: Wakes): string {
  const woke = w.rates.reduce((s, r) => s + r.woke, 0);
  const turned = w.rates.reduce((s, r) => s + r.turned, 0);
  const L: string[] = [`# Wakes, the last ${DAYS} days`, '', `${w.everyone ? "Every person's wakes" : 'Your own wakes'}: ${turned} of ${woke} started a turn (${pct(turned, woke)}).`, ''];
  L.push('## By machine and app', '');
  if (!w.rates.length) L.push('No wakes.');
  else {
    L.push('| Machine | App | Woke | A turn ran | Landed, no turn yet | Failed | Missed | Cannot be woken | Waiting | Success |', '|---|---|---|---|---|---|---|---|---|---|');
    for (const r of w.rates) L.push(`| ${r.machine ?? 'none'} | ${r.app ?? 'none'} | ${r.woke} | ${r.turned} | ${r.landed} | ${r.failed} | ${r.missed} | ${r.unwakeable} | ${r.waiting} | ${pct(r.turned, r.woke)} |`);
  }
  L.push('', '## Failed or never landed', '');
  if (!w.failed.length) L.push('None.');
  for (const f of w.failed) L.push(`- ${f.item_key} on ${f.machine ?? 'no machine'}, ${f.app ?? 'no app'}, ${f.woke_at.toISOString()}${w.everyone ? `, ${f.person}` : ''}: ${why(f)}`);
  if (w.failedAll > w.failed.length) L.push(`- ${w.failedAll - w.failed.length} more past the newest ${LISTED}.`);
  L.push('', '## Cannot be woken', '', 'Machines a session ran on in the last 30 days with no listener: a wake for one reaches nothing.', '');
  L.push(...(w.cannot.length ? w.cannot.map((c) => `- ${c.machine}${w.everyone ? `, ${c.person}` : ''}`) : ['None.']));
  return `${L.join('\n')}\n`;
}

export async function wakesThing(ctx: AppContext, p: Principal): Promise<{ address: string; version: string; text: string }> {
  const text = wakesText(await wakesOf(ctx, p));
  return { address: WAKES_ADDRESS, version: (await sha256(text)).slice(0, 16), text };
}

export async function wakesOutline(ctx: AppContext, p: Principal): Promise<string[]> {
  const w = await wakesOf(ctx, p);
  const woke = w.rates.reduce((s, r) => s + r.woke, 0);
  const turned = w.rates.reduce((s, r) => s + r.turned, 0);
  return [
    `${WAKES_ADDRESS}  what became of the last ${DAYS} days of wakes: ${turned} of ${woke} started a turn; vantage_read ${WAKES_ADDRESS}#<section>`,
    `${WAKES_ADDRESS}#by-machine-and-app  ${w.rates.length}`,
    `${WAKES_ADDRESS}#failed-or-never-landed  ${w.failedAll}`,
    `${WAKES_ADDRESS}#cannot-be-woken  ${w.cannot.length}`,
  ];
}
