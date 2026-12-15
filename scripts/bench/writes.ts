/**
 * Item writes at the suite's three sizes (ORC-1009; VAN-3120). Starts a
 * hub in the deployed shape on the Postgres server it is given, then, for
 * each size, has its agents note on items at the size's held rate of
 * changes a second: each agent on an item of its own, and one write in
 * twenty on an item a crowd shares. A reader pages the feed the whole
 * time; at the end it must have seen every event once, in order. Reports
 * the rate the hub held and how long a write took.
 *
 *   bun scripts/bench/writes.ts --server postgres://postgres:pw@localhost:5432/postgres \
 *     [--size small|medium|large|all] [--seconds 20] [--writers 400] [--root <checkout>] [--json out.json]
 *
 * One bench process drives at most `--writers` agents at once, and one
 * web process takes them, so the large size shows where one copy stops
 * holding, not what the large deployed shape holds. `--root` runs the hub
 * from another checkout, such as the last release, to compare two builds.
 */
import { writeFileSync } from 'node:fs';
import { connectPostgres } from '../../packages/hub/src/db/postgres.ts';
import { silentLogger } from '../../packages/hub/src/log.ts';
import { startHub } from './hub-process.ts';
import { Person } from '../scenario/door.ts';

const args = process.argv.slice(2);
const opt = (name: string, fallback?: string): string => {
  const i = args.indexOf(`--${name}`);
  const v = i >= 0 ? args[i + 1] : fallback;
  if (v === undefined) throw new Error(`--${name} is needed`);
  return v;
};
const log = (line: string): void => console.error(`${new Date().toISOString().slice(11, 19)} ${line}`);

/** ORC-1009's sizes: agents at the peak and changes a second, held. */
const SIZES = { small: { agents: 200, rate: 70 }, medium: { agents: 2_000, rate: 700 }, large: { agents: 20_000, rate: 7_000 } } as const;
type Size = keyof typeof SIZES;
const which = opt('size', 'all');
const sizes: Size[] = which === 'all' ? ['small', 'medium', 'large'] : [which as Size];
const SECONDS = Number(opt('seconds', '20'));
const WRITERS = Number(opt('writers', '400'));
/** One write in this many goes to the item a crowd shares. */
const SHARED_EVERY = 20;
const CROWD = 50;

const KIND = `title: Bench work
kind: { prefix: BW, name: Bench work, base: work-item }
views: []
`;

interface Result {
  readonly size: Size;
  readonly agents: number;
  readonly writers: number;
  readonly offered: number;
  readonly held: number;
  readonly writes: number;
  readonly failed: number;
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
  readonly max: number;
  readonly feed: { readonly seen: number; readonly logged: number; readonly inOrder: boolean };
  readonly errors: readonly string[];
}

const pct = (sorted: readonly number[], p: number): number => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length * p) / 100))] ?? Number.NaN;

const hub = await startHub(opt('server'), { AUTH_MODE: 'proxy', LOG_LEVEL: 'warn' }, args.includes('--root') ? opt('root') : undefined);
const db = connectPostgres(hub.databaseUrl, silentLogger, { max: 2 });
const results: Result[] = [];
try {
  const lead = new Person(hub.url, 'lead@example.com');
  await lead.call('POST', '/workspaces', { name: 'Bench', slug: 'bench' });
  await lead.call('POST', '/workspaces/bench/documents', { yaml: KIND });
  for (const size of sizes) results.push(await run(size, lead));
} finally {
  await db.close();
  await hub.stop();
}

const n = (x: number): string => (Number.isFinite(x) ? `${Math.round(x)}`.padStart(7) : '      -');
console.log(`\n${'size'.padEnd(8)} ${'writers'.padStart(7)} ${'offered'.padStart(7)} ${'held/s'.padStart(7)} ${'writes'.padStart(7)} ${'failed'.padStart(7)} ${'p50 ms'.padStart(7)} ${'p95 ms'.padStart(7)} ${'p99 ms'.padStart(7)} ${'max ms'.padStart(7)}  feed`);
for (const r of results) {
  const feed = r.feed.inOrder && r.feed.seen === r.feed.logged ? 'every event once, in order' : `SEEN ${r.feed.seen} OF ${r.feed.logged}${r.feed.inOrder ? '' : ', OUT OF ORDER'}`;
  console.log(`${r.size.padEnd(8)} ${n(r.writers)} ${n(r.offered)} ${n(r.held)} ${n(r.writes)} ${n(r.failed)} ${n(r.p50)} ${n(r.p95)} ${n(r.p99)} ${n(r.max)}  ${feed}`);
  for (const e of r.errors) console.log(`         ${e}`);
}
if (args.includes('--json')) writeFileSync(opt('json'), JSON.stringify({ seconds: SECONDS, results }, null, 2));
process.exit(results.every((r) => r.feed.inOrder && r.feed.seen === r.feed.logged) ? 0 : 1);

async function run(size: Size, lead: Person): Promise<Result> {
  const { agents, rate } = SIZES[size];
  const writers = Math.min(agents, WRITERS);
  log(`${size}: ${writers} writers at ${rate} a second for ${SECONDS} s`);
  // Each writer's own item, and one shared item for every crowd of writers.
  const own = await made(lead, writers, `${size} own`);
  const shared = await made(lead, Math.ceil(writers / CROWD), `${size} shared`);
  const start = Number((await db.query<{ p: string | null }>('select max(position) as p from item_events'))[0]?.p ?? 0);

  let writing = true;
  const seen: number[] = [];
  const reader = (async () => {
    let after = start;
    for (;;) {
      const drained = !writing;
      const r = await lead.call<{ changes: { position: number }[]; next: number }>('GET', `/changes?after=${after}&limit=500`);
      for (const c of r.changes) seen.push(c.position);
      after = r.next;
      if (drained && !r.changes.length) break;
      if (!r.changes.length) await Bun.sleep(50);
    }
  })();

  const took: number[] = [];
  const errors = new Map<string, number>();
  const interval = (writers / rate) * 1000;
  const t0 = performance.now();
  const end = t0 + SECONDS * 1000;
  await Promise.all(
    Array.from({ length: writers }, async (_, w) => {
      const agent = new Person(hub.url, 'lead@example.com', `${size}-writer-${w}`);
      // Spread the writers' first writes across one interval.
      let next = t0 + (interval * w) / writers;
      for (let i = 0; ; i++) {
        // A writer that falls behind stops on time, never catches up past the end.
        const now = performance.now();
        if (next >= end || now >= end) return;
        if (next > now) await Bun.sleep(next - now);
        next += interval;
        const item = i % SHARED_EVERY === SHARED_EVERY - 1 ? shared[Math.floor(w / CROWD)]! : own[w]!;
        const began = performance.now();
        try {
          const [res] = await agent.batch([{ verb: 'note', item, text: `note ${i} from writer ${w}` }]);
          if (res?.status !== 'done') throw new Error(res?.line ?? 'no answer');
          took.push(performance.now() - began);
        } catch (err) {
          const why = (err as Error).message.replace(/bench-[^ ]+/g, '').slice(0, 160);
          errors.set(why, (errors.get(why) ?? 0) + 1);
        }
      }
    }),
  );
  const seconds = (performance.now() - t0) / 1000;
  writing = false;
  await reader;
  const logged = (await db.query<{ position: string }>('select position from item_events where position > $1 order by position', [start])).map((r) => Number(r.position));
  const inOrder = seen.every((p, i) => i === 0 || p > seen[i - 1]!) && seen.length === logged.length && seen.every((p, i) => p === logged[i]);
  took.sort((a, b) => a - b);
  const failed = [...errors.values()].reduce((a, b) => a + b, 0);
  const r: Result = {
    size,
    agents,
    writers,
    offered: rate,
    held: took.length / seconds,
    writes: took.length,
    failed,
    p50: pct(took, 50),
    p95: pct(took, 95),
    p99: pct(took, 99),
    max: took[took.length - 1] ?? Number.NaN,
    feed: { seen: seen.length, logged: logged.length, inOrder },
    errors: [...errors].map(([why, count]) => `${count} x ${why}`),
  };
  log(`${size}: held ${Math.round(r.held)} a second, p95 ${Math.round(r.p95)} ms, ${failed} failed`);
  return r;
}

/** Files `count` items and answers their keys. */
async function made(lead: Person, count: number, title: string): Promise<string[]> {
  const answers = await lead.batch(Array.from({ length: count }, (_, i) => ({ verb: 'put', kind: 'BW', title: `${title} ${i}` })));
  return answers.map((a) => {
    if (!a.key) throw new Error(`an item was not filed: ${a.line}`);
    return a.key;
  });
}
