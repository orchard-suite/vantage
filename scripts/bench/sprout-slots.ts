#!/usr/bin/env bun
/**
 * Sprout's slots under load (VAN-5033). Starts a hub in the deployed
 * shape on the Postgres server it is given: `web` and `worker` as
 * processes of their own, and beside them copies of the engine, each a
 * process whose sessions are stand-ins that hold real memory and work a
 * core (`sprout-slots/engine.ts`). It reads the hub's pages for a while
 * with nothing running, then sends more turns than there are slots, from
 * several people, and reads the same pages while they run.
 *
 * It fails unless every turn ran, every slot was filled and never one
 * more, no person ran more turns at once than one may, each waiting turn
 * was told it waits, every person got a turn in the first round, and the
 * pages answered every read, about as fast as with nothing running.
 *
 *   bun scripts/bench/sprout-slots.ts --server postgres://postgres:pw@localhost:5432/postgres \
 *     [--engines 2] [--slots 4] [--person 2] [--people 6] [--conversations 3] \
 *     [--turn-ms 4000] [--session-mb 250] [--idle-seconds 8] [--json out.json]
 *
 * Times here are this machine's.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Subprocess } from 'bun';
import { DEFAULT_ORG } from '../../packages/hub/src/auth/authenticate.ts';
import { ensureUser } from '../../packages/hub/src/auth/identity.ts';
import { connectPostgres } from '../../packages/hub/src/db/postgres.ts';
import { silentLogger } from '../../packages/hub/src/log.ts';
import { holdLine } from '../../packages/hub/src/sprout/slots.ts';
import { createConversation, enqueue } from '../../packages/hub/src/sprout/store.ts';
import { startHub } from './hub-process.ts';

const args = process.argv.slice(2);
const opt = (name: string, fallback?: string): string => {
  const i = args.indexOf(`--${name}`);
  const v = i >= 0 ? args[i + 1] : fallback;
  if (v === undefined) throw new Error(`--${name} is needed`);
  return v;
};
const num = (name: string, fallback: number): number => Number(opt(name, String(fallback)));
const engines = num('engines', 2);
const slots = num('slots', 4);
const perPerson = num('person', 2);
const people = num('people', 6);
const conversations = num('conversations', 3);
const turnMs = num('turn-ms', 4000);
const sessionMb = num('session-mb', 250);
const idleSeconds = num('idle-seconds', 8);
const capacity = engines * slots;
const turns = people * conversations;
if (turns <= capacity) throw new Error(`${turns} turns never fill ${capacity} slots; raise --people or --conversations`);

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const pct = (sorted: readonly number[], p: number): number => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length * p) / 100))] ?? Number.NaN;
const sorted = (xs: readonly number[]): number[] => [...xs].sort((a, b) => a - b);

const hub = await startHub(opt('server'), { LOG_LEVEL: 'warn', AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'bench', SPROUT_PERSON_SESSIONS: String(perPerson) });
const copies: Subprocess<'ignore', 'pipe', 'inherit'>[] = [];
const db = connectPostgres(hub.databaseUrl, silentLogger, { max: 4 });
let failed = false;
try {
  for (let i = 0; i < engines; i++) {
    copies.push(
      Bun.spawn([process.execPath, join(import.meta.dir, 'sprout-slots', 'engine.ts')], {
        env: { ...process.env, ...hub.env, AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'bench', LOG_LEVEL: 'warn', SPROUT_SLOTS: String(slots), SPROUT_PERSON_SESSIONS: String(perPerson), BENCH_SESSION_MB: String(sessionMb), BENCH_TURN_MS: String(turnMs) },
        stdin: 'ignore',
        stdout: 'pipe',
        stderr: 'inherit',
      }),
    );
  }
  // Each copy says `ready` once it listens for work.
  await Promise.all(copies.map(async (c) => void (await c.stdout.getReader().read())));

  /** The pages a person reads while Sprout works, read over and over by four readers. */
  const PAGES = ['/healthz', '/sprout', '/api/sprout/conversations'];
  let phase: 'idle' | 'full' | 'off' = 'idle';
  const reads = { idle: [] as number[], full: [] as number[] };
  const failures = { idle: 0, full: 0 };
  const readers = Array.from({ length: 4 }, async (_, r) => {
    for (let i = r; phase !== 'off'; i++) {
      const now = phase;
      const started = performance.now();
      const ok = await fetch(`${hub.url}${PAGES[i % PAGES.length]}`).then(async (res) => (await res.arrayBuffer(), res.ok), () => false);
      if (ok) reads[now].push(performance.now() - started);
      else failures[now]++;
      await sleep(25);
    }
  });
  await sleep(idleSeconds * 1000);

  // Every person's conversations, each with one message, all at once.
  const owners = await Promise.all(Array.from({ length: people }, async (_, i) => (await ensureUser(db, silentLogger, DEFAULT_ORG, { subject: `person-${i}`, email: `person-${i}@example.com`, name: `Person ${i}` })).user.id));
  const made = await Promise.all(owners.flatMap((userId) => Array.from({ length: conversations }, () => createConversation(db, { orgId: DEFAULT_ORG, userId }, ''))));
  phase = 'full';
  const sent = performance.now();
  // The line is held while they are sent, so the engine sees every message at the same moment and the first round is the line's own order.
  await db.transaction(async (tx) => {
    await holdLine(tx);
    await Promise.all(made.map((c) => enqueue(db, c.id, 'Fill a slot.', undefined)));
  });

  /** What ran at each look: turns in all, the most on one copy, the most by one person, and turns ended. */
  const RUNNING = 'turn_at is not null and runner_until >= now()';
  const most = { running: 0, copy: 0, person: 0 };
  let full = 0;
  let looks = 0;
  let peakRss = 0;
  for (;;) {
    const [look] = await db.query<{ running: number; copy: number; person: number; ended: number }>(
      `select (select count(*) from sprout_conversations where ${RUNNING})::int as running,
              (select coalesce(max(n), 0) from (select count(*) as n from sprout_conversations where ${RUNNING} group by runner) r)::int as copy,
              (select coalesce(max(n), 0) from (select count(*) as n from sprout_conversations where ${RUNNING} group by user_id) p)::int as person,
              (select count(*) from sprout_events where body->>'kind' = 'turn.ended')::int as ended`,
    );
    if (!look) throw new Error('the hub answered no look');
    most.running = Math.max(most.running, look.running);
    most.copy = Math.max(most.copy, look.copy);
    most.person = Math.max(most.person, look.person);
    looks++;
    if (look.running === capacity) full++;
    if (looks % 10 === 0) peakRss = Math.max(peakRss, ...(await treeRss(copies.map((c) => c.pid))));
    if (look.ended >= turns) break;
    if (performance.now() - sent > (turns / capacity + 4) * turnMs + 60_000) throw new Error(`only ${look.ended} of ${turns} turns ended`);
    await sleep(100);
  }
  const drained = (performance.now() - sent) / 1000;
  phase = 'off';
  await Promise.all(readers);

  const told = await db.query<{ why: string; n: number }>("select body->>'why' as why, count(*)::int as n from sprout_events where body->>'kind' = 'queue.waiting' group by 1");
  const waits = await db.query<{ user_id: string; wait: number }>(
    `select c.user_id, extract(epoch from min(e.at) filter (where e.body->>'kind' = 'turn.started') - min(e.at) filter (where e.body->>'kind' = 'queued'))::float8 as wait
       from sprout_events e join sprout_conversations c on c.id = e.conversation_id group by c.id, c.user_id`,
  );
  const outcomes = await db.query<{ outcome: string; n: number }>("select body->>'outcome' as outcome, count(*)::int as n from sprout_events where body->>'kind' = 'turn.ended' group by 1");
  const firstWait = new Map<string, number>();
  for (const w of waits) firstWait.set(w.user_id, Math.min(firstWait.get(w.user_id) ?? Infinity, w.wait));
  const slowestFirst = Math.max(...firstWait.values());
  const waited = sorted(waits.map((w) => w.wait));
  const idle = sorted(reads.idle);
  const busy = sorted(reads.full);
  const notices = told.reduce((n, t) => n + t.n, 0);
  const completed = outcomes.find((o) => o.outcome === 'done')?.n ?? 0;
  const bound = Math.max(250, 5 * pct(idle, 95));

  const ms = (x: number): string => `${x.toFixed(0)} ms`;
  console.log(`${engines} engine copies of ${slots} slots (${capacity} in all), ${perPerson} turns a person; ${people} people sent ${turns} turns of ${turnMs} ms, sessions of ${sessionMb} MB`);
  console.log(`  turns completed          ${completed} of ${turns}, in ${drained.toFixed(1)} s`);
  console.log(`  most turns at once       ${most.running} (slots: ${capacity}); full in ${full} of ${looks} looks`);
  console.log(`  most on one copy         ${most.copy} (slots: ${slots})`);
  console.log(`  most by one person       ${most.person} (may run: ${perPerson})`);
  console.log(`  turns told they wait     ${notices} (${told.map((t) => `${t.why} ${t.n}`).join(', ') || 'none'})`);
  console.log(`  wait for a turn          p50 ${waited.length ? pct(waited, 50).toFixed(1) : '-'} s, longest ${waited.length ? waited[waited.length - 1]!.toFixed(1) : '-'} s`);
  console.log(`  a person's first turn    slowest started after ${slowestFirst.toFixed(1)} s`);
  console.log(`  memory of one copy       ${(peakRss / 1024).toFixed(0)} MB at its peak, sessions included`);
  console.log(`  pages, nothing running   ${idle.length} reads, p50 ${ms(pct(idle, 50))}, p95 ${ms(pct(idle, 95))}, slowest ${ms(idle[idle.length - 1] ?? Number.NaN)}, failed ${failures.idle}`);
  console.log(`  pages, every slot full   ${busy.length} reads, p50 ${ms(pct(busy, 50))}, p95 ${ms(pct(busy, 95))}, slowest ${ms(busy[busy.length - 1] ?? Number.NaN)}, failed ${failures.full}`);

  const checks: [string, boolean][] = [
    [`every turn completed (${completed} of ${turns})`, completed === turns],
    [`every slot was filled, and never one more (${most.running} of ${capacity})`, most.running === capacity],
    [`no copy ran more turns than it has slots (${most.copy} of ${slots})`, most.copy <= slots],
    [`no person ran more turns at once than one may (${most.person} of ${perPerson})`, most.person <= perPerson],
    [`turns that waited were told so (${notices})`, notices > 0],
    [`every person got a turn in the first round (slowest ${slowestFirst.toFixed(1)} s)`, people > capacity || slowestFirst < turnMs / 1000],
    [`the pages answered every read (${failures.idle + failures.full} failed)`, failures.idle + failures.full === 0],
    [`the pages stayed fast with every slot full (p95 ${ms(pct(busy, 95))}, bound ${ms(bound)})`, pct(busy, 95) <= bound],
  ];
  for (const [what, ok] of checks) {
    console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}`);
    if (!ok) failed = true;
  }
  if (args.includes('--json')) {
    const out = { engines, slots, capacity, perPerson, people, turns, turnMs, sessionMb, completed, drainedSeconds: drained, most, fullLooks: full, looks, notices: told, waitP50: pct(waited, 50), waitMax: waited[waited.length - 1], slowestFirst, peakRssMb: peakRss / 1024, pages: { idle: { reads: idle.length, p50: pct(idle, 50), p95: pct(idle, 95), max: idle[idle.length - 1], failed: failures.idle }, full: { reads: busy.length, p50: pct(busy, 50), p95: pct(busy, 95), max: busy[busy.length - 1], failed: failures.full } }, checks: checks.map(([what, ok]) => ({ what, ok })) };
    writeFileSync(opt('json'), `${JSON.stringify(out, null, 2)}\n`);
  }
} finally {
  for (const c of copies) c.kill('SIGTERM');
  await Promise.all(copies.map((c) => c.exited));
  await db.close();
  await hub.stop();
}
process.exit(failed ? 1 : 0);

/** The memory each process holds with everything it started, in kilobytes. */
async function treeRss(roots: readonly number[]): Promise<number[]> {
  const rows = (await new Response(Bun.spawn(['ps', '-axo', 'pid=,ppid=,rss=']).stdout).text())
    .trim()
    .split('\n')
    .map((l) => l.trim().split(/\s+/).map(Number) as [number, number, number]);
  const under = (pid: number): number => rows.filter((r) => r[0] === pid).reduce((n, r) => n + r[2], 0) + rows.filter((r) => r[1] === pid).reduce((n, r) => n + under(r[0]), 0);
  return roots.map(under);
}
