/**
 * What the AI gateway counted that no agent reported (VAN-3081, ORC-4016),
 * kept in the database so every reader of the hub's AI spend adds up to
 * the gateway's count. Each read of a month sets each person's gateway
 * count beside what their agents had reported by the time of that read,
 * and keeps the difference on the days it stands on. An app's key is no
 * person's spend and is left out.
 *
 * A read that fails changes nothing: the last good count stays, and
 * `gatewayAsOf` says how old it is.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { addressesIn, peopleByAddress } from '../auth/people.ts';
import { addMonths, dayStartOf, monthKey, monthStart, timeZone } from '../day.ts';
import { HOMES } from '../proving/org.ts';
import { gatewayRead, type GatewayKey } from './gateway.ts';

/** How many months back spend is read from the gateway; those before last month once a day, for a late report. */
const MONTHS_BACK = 12;
const AGAIN_MS = 24 * 3_600_000;
/** Tally reads the gateway each hour, so a count older than this missed a read. */
const LATE_MS = 2 * 3_600_000;

/**
 * What of a month's gateway count nobody reported, by day. The month's gap
 * is exact: what the gateway counted less what was reported, never under
 * zero. It stands on the days the gateway counted more, since a report may
 * come a day after its use.
 */
export function unreported(used: ReadonlyMap<string, number>, reported: ReadonlyMap<string, number>): Map<string, number> {
  const sum = (m: ReadonlyMap<string, number>): number => [...m.values()].reduce((a, b) => a + b, 0);
  const gap = sum(used) - sum(reported);
  const over = [...used].flatMap(([day, usd]) => (usd > (reported.get(day) ?? 0) ? [[day, usd - (reported.get(day) ?? 0)] as const] : []));
  const all = over.reduce((n, [, usd]) => n + usd, 0);
  return new Map(gap > 0 ? over.map(([day, usd]) => [day, (gap * usd) / all]) : []);
}

/** Each person's days at the gateway: by their id, or by the address the gateway knows them by where the hub knows nobody. */
async function byPerson(db: Db, orgId: string, keys: readonly GatewayKey[]): Promise<Map<string, { user: string | null; days: Map<string, number> }>> {
  const theirs = keys.flatMap((k) => { const [address] = addressesIn([k.person]); return address ? [{ address, days: k.days }] : []; });
  const known = await peopleByAddress(db, orgId, theirs.map((k) => k.address));
  // An address the hub does not know may be one of several the catalog lists for someone it does.
  const listed = new Map((await db.query<{ address: string; user_id: string }>('select address, user_id from person_places where org_id = $1 and user_id is not null and address = any($2::text[])', [orgId, theirs.map((k) => k.address)])).map((r) => [r.address, r.user_id]));
  const out = new Map<string, { user: string | null; days: Map<string, number> }>();
  for (const k of theirs) {
    const user = known.get(k.address) ?? listed.get(k.address) ?? null;
    const at = out.get(user ?? k.address) ?? { user, days: new Map<string, number>() };
    for (const [day, usd] of k.days) at.days.set(day, (at.days.get(day) ?? 0) + usd);
    out.set(user ?? k.address, at);
  }
  return out;
}

/** Reads one month and keeps what of it nobody reported; answers whether the gateway could be read. */
async function readMonth(ctx: AppContext, orgId: string, month: Date, now: Date): Promise<boolean> {
  const key = monthKey(month);
  const got = await gatewayRead(ctx, key, +now);
  if (got.state !== 'read' || got.error !== undefined) return false;
  const end = addMonths(month, 1);
  const people = await byPerson(ctx.db, orgId, got.keys);
  const reported = await ctx.db.query<{ who: string; day: string; usd: string }>(
    `select r.user_id as who, to_char(s.at at time zone $5, 'YYYY-MM-DD') as day, sum(s.spent) as usd
       from run_spend s join runs r on r.org_id = s.org_id and r.id = s.run
      where s.org_id = $1 and s.at >= $2 and s.at < $3 and r.agent_id is not null and r.user_id = any($4::text[]) and s.paid is distinct from 'subscription' group by 1, 2`,
    [orgId, month, got.read < end ? got.read : end, [...people.keys()], timeZone()],
  );
  const rows = [...people].flatMap(([who, p]) => [...unreported(p.days, new Map(reported.filter((r) => r.who === who).map((r) => [r.day, Number(r.usd)])))].map(([day, usd]) => ({ who, user: p.user, day, usd: Math.round(usd * 1e6) / 1e6 })));
  await ctx.db.transaction(async (tx) => {
    await tx.query('delete from gateway_unreported where org_id = $1 and month = $2', [orgId, key]);
    await tx.query(
      `insert into gateway_unreported (org_id, month, who, user_id, day, at, usd) select $1, $2, * from unnest($3::text[], $4::text[], $5::date[], $6::timestamptz[], $7::numeric[])
         on conflict (org_id, who, day) do update set month = excluded.month, user_id = excluded.user_id, at = excluded.at, usd = excluded.usd`,
      [orgId, key, rows.map((r) => r.who), rows.map((r) => r.user), rows.map((r) => r.day), rows.map((r) => dayStartOf(r.day)), rows.map((r) => r.usd)],
    );
    await tx.query('insert into gateway_reads (org_id, month, read_at, checked_at) values ($1, $2, $3, $4) on conflict (org_id, month) do update set read_at = excluded.read_at, checked_at = excluded.checked_at', [orgId, key, got.read, now]);
  });
  return true;
}

/** Reads this month and the last, and each older month not read in a day. */
export async function readGatewaySpend(ctx: AppContext, orgId: string, now = new Date()): Promise<{ readonly months: number }> {
  const checked = new Map((await ctx.db.query<{ month: string; checked_at: Date }>('select month, checked_at from gateway_reads where org_id = $1', [orgId])).map((r) => [r.month, r.checked_at]));
  let months = 0;
  for (let back = 0; back <= MONTHS_BACK; back++) {
    const month = addMonths(monthStart(now), -back);
    const last = checked.get(monthKey(month));
    if (back > 1 && last && +now - +last < AGAIN_MS) continue;
    if (await readMonth(ctx, orgId, month, now)) months++;
    // A gateway that cannot be read now is read at the next pass.
    else if (back === 0) break;
  }
  return { months };
}

/** The organizations whose gateway is read: every one, where the hub can reach Tally. */
export async function gatewayOrgs(ctx: AppContext): Promise<string[]> {
  return ctx.config.TALLY_URL ? (await ctx.db.query<{ id: string }>(HOMES)).map((o) => o.id) : [];
}

/** When the gateway was last read, where a read is late; nothing while its count is fresh, or with no gateway. */
export async function gatewayAsOf(db: Db, orgId: string, now = Date.now()): Promise<Date | undefined> {
  const at = (await maybe<{ at: Date | null }>(db, 'select max(read_at) as at from gateway_reads where org_id = $1', [orgId]))?.at;
  return at && now - +at > LATE_MS ? at : undefined;
}
