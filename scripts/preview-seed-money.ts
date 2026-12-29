/**
 * The preview hub's Money room: nine people and four apps on the AI
 * gateway this month, as Tally answers for them, and their agent runs.
 * Ada reports most days from the 12th; Cy runs agents and never sends a
 * cost; the rest run no agents through the hub. PREVIEW_TALLY picks how
 * Tally answers: `stale` (it last read the gateway three hours ago),
 * `down` (it does not answer), or `off` (the hub reads no gateway).
 */
import type { TestApp } from '../packages/hub/src/testing.ts';
import { dayOf } from '../packages/hub/src/day.ts';

type Headers = Record<string, string>;
type Call = (headers: Headers, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;
type Agent = (run: string) => Headers;

const TALLY = 'https://tally.example.com';
const mode = process.env['PREVIEW_TALLY'] ?? '';

export const MONEY_ENV: Record<string, string> = mode === 'off' ? {} : { TALLY_URL: TALLY, TALLY_TOKEN: 'preview-tally' };

/** Each key: its name, whose (a fixture person) or none for an app, its month's dollars, and how its use falls over the days. */
const KEYS: readonly (readonly [key: string, who: string | null, usd: number, shape: 'busy' | 'steady' | 'late' | 'early' | 'few'])[] = [
  ['dev--ada--max', 'ada', 3112, 'busy'],
  ['dev--bob--pro', 'bob', 860, 'steady'],
  ['dev--cy--max', 'cy', 683, 'late'],
  ['dev--dee--standard', 'dee', 253, 'steady'],
  ['app--100--platform--beacon--agents', null, 231, 'steady'],
  ['dev--eve--pro', 'eve', 109, 'early'],
  ['app--100--platform--comet--analysis', null, 79, 'few'],
  ['dev--fay--standard', 'fay', 67, 'few'],
  ['dev--gus--standard', 'gus', 13, 'few'],
  ['dev--hal--standard', 'hal', 6, 'few'],
  ['enterprise--ledger-api-prod', null, 6, 'steady'],
  ['app--100--platform--vantage--sprout', null, 4, 'few'],
  ['dev--sam--standard', 'sam', 0.55, 'few'],
];

/** A day's weight in a shape: a number from the key and the day, so the preview draws the same every time. */
function weight(key: string, day: number, n: number, shape: string): number {
  const seed = [...`${key}:${day}`].reduce((s, c) => (s * 31 + c.charCodeAt(0)) % 2147483647, 7);
  const h = Math.abs(Math.sin(seed) * 10000) % 1;
  const weekend = [0, 6].includes(new Date(Date.UTC(2026, 11, day)).getUTCDay()) ? 0.25 : 1;
  const tilt = shape === 'late' ? day / n : shape === 'early' ? 1 - day / (n + 1) : 1;
  const gate = shape === 'few' ? (h > 0.55 ? 1 : 0) : 1;
  return (0.2 + h) * weekend * tilt * gate;
}

function keysFor(month: string, today: string): unknown[] {
  const n = today.startsWith(month) ? Number(today.slice(8)) : 28;
  return KEYS.map(([key, who, usd, shape]) => {
    const w = Array.from({ length: n }, (_, i) => weight(key, i + 1, n, shape));
    const sum = w.reduce((s, x) => s + x, 0) || 1;
    const days = w.flatMap((x, i) => (x > 0 ? [{ day: `${month}-${String(i + 1).padStart(2, '0')}`, tokens: Math.round(x * 1e6), cost: (usd * x) / sum, unpriced: 0 }] : []));
    return { key, product: key.split('--').at(-1), ...(who ? { person: `${who}@example.com` } : {}), tokens: 0, cost: usd, unpriced: 0, days };
  });
}

export function moneyEndpoint(next: typeof fetch): typeof fetch {
  return Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (!url.startsWith(`${TALLY}/v1/gateway/keys`)) return next(input, init);
      if (mode === 'down') return new Response('unavailable', { status: 503 });
      const month = new URL(url).searchParams.get('month') ?? dayOf().slice(0, 7);
      const read = new Date(Date.now() - (mode === 'stale' ? 3 * 3_600_000 : 12 * 60_000));
      return Response.json({ month, read: read.toISOString(), keys: keysFor(month, dayOf()) });
    },
    { preconnect: () => undefined },
  );
}

/** Ada's runs each day this month, and how many sent a cost; Cy's runs, none of them priced. */
const ADA: Readonly<Record<number, readonly [runs: number, priced: number, usd: number]>> = { 1: [4, 0, 0], 2: [3, 0, 0], 3: [2, 0, 0], 4: [3, 0, 0], 5: [1, 0, 0], 8: [3, 0, 0], 9: [5, 0, 0], 10: [3, 0, 0], 11: [4, 0, 0], 12: [2, 1, 0.12], 13: [3, 2, 228.1], 14: [4, 3, 317.31], 15: [5, 4, 724.74], 16: [6, 3, 172.11], 17: [2, 1, 2.03] };
const CY: readonly number[] = [3, 7, 10, 11, 11, 16];

/** Nine people on the gateway, each a member with their address; Ada's and Cy's agent runs on their days. */
export async function seedMoney(t: TestApp, call: Call, people: Readonly<Record<string, { readonly id: string }>>, agents: { readonly ada: Agent; readonly cy: Agent }, spaces: Building): Promise<void> {
  for (const [who, p] of Object.entries(people)) await t.ctx.db.query('update users set email = $2 where id = $1', [p.id, `${who}@example.com`]);
  const today = Number(dayOf().slice(8));
  const month = dayOf().slice(0, 7);
  const at = (day: number, hour: number) => `${month}-${String(day).padStart(2, '0')} ${String(9 + hour).padStart(2, '0')}:00 America/Chicago`;
  const run = async (agent: Agent, id: string, day: number, hour: number, usd: number) => {
    const h = agent(id);
    await call(h, 'POST', '/runs/beat', {});
    if (usd > 0) {
      await call(h, 'POST', `/runs/${id}/spend`, { usage: [{ model: 'claude-sonnet-4-5', input: 1000, cacheWrite: 0, cacheRead: 0, output: 100 }] });
      await t.ctx.db.query('update run_spend set at = $2::timestamptz, usd = $3 where run = $1', [id, at(day, hour), usd]);
    }
    await t.ctx.db.query('update runs set started_at = $2::timestamptz, last_at = $2::timestamptz where id = $1', [id, at(day, hour)]);
  };
  for (const [d, [runs, priced, usd]] of Object.entries(ADA)) {
    const day = Number(d);
    if (day > today) continue;
    for (let i = 0; i < runs; i++) await run(agents.ada, `money-ada-${day}-${i}`, day, i, i < priced ? usd / priced : 0);
  }
  for (const [i, day] of CY.entries()) if (day <= today) await run(agents.cy, `money-cy-${i}`, day, i, 0);
  const { ada, bob, cy, dee } = people;
  await seedBuilding(t, call, [ada!, bob!, cy!, dee!], spaces);
}

/** What builders spent in each space over twelve weeks, the first the busiest and at its limit for today, what four people spent talking beside it, and the limits an admin set. */
async function seedBuilding(t: TestApp, call: Call, people: readonly { readonly id: string }[], spaces: Building): Promise<void> {
  await t.ctx.db.query("update run_spend set spent = usd, kind = 'talking' where run like 'money-%'");
  const place = async (kind: 'building' | 'talking', space: string | null, usd: number, today: number, tag: string): Promise<void> => {
    for (let back = 0; back < 84; back++) {
      const spent = back === 0 ? today : Math.round(usd * weight(tag, back, 84, 'early') * 200) / 100;
      const id = `build-${tag}-${back}`;
      const who = people[Math.floor((back + tag.length) * 1.7) % people.length]!.id;
      await t.ctx.db.query('insert into runs (org_id, id, user_id, agent_id, started_at, last_at, events) select org_id, $1, $3, agent_id, now() - $2 * interval \'1 day\', now() - $2 * interval \'1 day\', 0 from runs where agent_id is not null order by id limit 1', [id, back, who]);
      await t.ctx.db.query("insert into run_spend (org_id, run, at, usage, tokens, usd, spent, kind, workspace_id) select r.org_id, r.id, r.started_at, '[]'::jsonb, 1100, $2, $2, $4, (select w.id from workspaces w where w.org_id = r.org_id and w.slug = $3) from runs r where r.id = $1", [id, spent, space, kind]);
    }
  };
  await place('building', spaces.busy, 95, 200, 'busy');
  await place('building', spaces.calm, 40, 22, 'calm');
  await place('building', null, 6, 2, 'none');
  for (const tag of ['chat', 'plan-chat', 'late-chat']) await place('talking', null, 14, 3, tag);
  await call(spaces.admin, 'PUT', '/admin/limits', { spaces: [{ space: '*', day: 50, month: 500 }, { space: spaces.busy, day: 200, month: 4000 }, { space: spaces.calm, day: 100, month: 2000 }] });
}

/** The two spaces builders work in, and an admin's own sign-in. */
export interface Building {
  readonly busy: string;
  readonly calm: string;
  readonly admin: Headers;
}
