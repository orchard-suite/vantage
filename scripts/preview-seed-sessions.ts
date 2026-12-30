/**
 * The preview hub's sessions (VAN-3169): what Agents draws beside the runs
 * that hold items, and what it leaves out. Three conversations of Ada's
 * that claimed nothing (one still open, one that ended, one that only
 * wrote notes and a link) have no lane. Notes from a run at work are its
 * marks. The jobs no person started sit apart: a routine through the
 * night and the day, and one run under a delegation. Each conversation's
 * pulse fills its hours: bursts of tool calls with quiet stretches between.
 */
import type { TestApp } from '../packages/hub/src/testing.ts';
import { keepPulse } from '../packages/hub/src/day/pulse.ts';
import { minuteOf } from '../packages/hub/src/day/pulse-model.ts';

type Headers = Record<string, string>;
type Call = (headers: Headers, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;
type Agent = (run: string) => Headers;

/** Each session: its run, what its person first asked, the hours ago it opened, and the hours ago it ended (0 while open). */
const ASKED: readonly (readonly [string, string, number, number])[] = [
  ['sess-ask', 'Why did the nightly import skip the Globex orders?', 1.2, 0],
  ['sess-read', 'Walk me through how the Desk groups what waits', 7, 6.4],
  ['sess-notes', 'Check the cache numbers against the last release', 4.2, 3],
];

/** The runs that hold items: the hours ago each began to work and stopped, its busy stretches inside its line. */
const WORKED: readonly (readonly [string, readonly (readonly [number, number])[]])[] = [
  ['run-early', [[17, 15.6], [15.1, 14.1]]],
  ['run-stopped', [[5.5, 3.2]]],
  ['run-held', [[4.5, 3.6], [2.9, 2.1]]],
  ['run-asked', [[4.1, 3.5]]],
  ['run-live', [[3, 2.2], [1.6, 1.1], [0.5, 0]]],
  ['run-away', [[2, 1.4], [1, 0.8]]],
  ['run-paused', [[1.2, 0.1]]],
];

/** Each act: the run, the item (an index into the keys), the hours ago it happened, and the note (a link when none). */
const ACTS: readonly (readonly [string, number, number, string?])[] = [
  ['sess-notes', 3, 4.0, 'The hit rate fell from 94 to 81 percent after the release.'],
  ['sess-notes', 3, 3.98, 'The price key leaves out the currency, so two stores share one entry.'],
  ['sess-notes', 4, 3.6],
  ['sess-notes', 4, 3.1, 'Left the numbers on the item; the fix is its own work.'],
  ['run-live', 0, 2.3, 'The lane draws; the marks are next.'],
  ['run-live', 0, 0.9, 'Marks draw. Checking a day with forty jobs.'],
];

/** The hours ago each run of the nightly routine fired. */
const FIRED: readonly number[] = [13.5, 11.5, 9.5, 7.5, 5.5, 3.5, 1.5];

export async function seedSessions(t: TestApp, call: Call, agents: { readonly beacon: Agent; readonly closer: Agent }, keys: readonly string[], install: string): Promise<void> {
  const ago = (hours: number): number => Math.round(hours * 3600);
  for (const [run, title] of ASKED) {
    await call(agents.beacon(run), 'POST', '/session/beat', { seat: { machine: 'studio-mac', app: 'Claude Code' } });
    await call(agents.beacon(run), 'POST', '/session/name', { title });
  }
  for (const [run, item, , text] of ACTS) {
    if (text) await call(agents.beacon(run), 'POST', `/items/${keys[item]}/notes`, { text });
    else await call(agents.beacon(run), 'POST', `/items/${keys[item]}/links`, { rel: 'relates', target: keys[item - 1] });
  }
  // The routine closes what shipped; a run under a delegation files what it found.
  const jobs: (readonly [string, Headers, number, number])[] = FIRED.map((h, i) => [`job-${install}-${String(i).padStart(2, '0')}`, { 'x-vantage-run-kind': `routine:${install}` }, h, 0.04 + (i % 3) * 0.03] as const);
  jobs.push(['routine-7-01', { 'x-vantage-run-kind': 'delegation:7' }, 2.6, 0.3]);
  for (const [run, kind, , ] of jobs) {
    const as = { ...agents.closer(run), ...kind };
    await call(as, 'POST', '/runs/beat', {});
    await call(as, 'POST', `/items/${keys[2]}/notes`, { text: run.startsWith('job-') ? 'Nothing shipped since the last close.' : 'Two items here wait on a record nobody ruled.' });
    await call(as, 'POST', '/runs/end', {});
  }
  // Each act at its hour, in the order its run made it on that item.
  const moved = new Map<string, number>();
  for (const [run, item, hours] of [...ACTS, ...jobs.map(([run, , h, long]) => [run, 2, h - long / 2] as const)]) {
    const nth = moved.get(`${run} ${item}`) ?? 0;
    moved.set(`${run} ${item}`, nth + 1);
    const id = (await t.ctx.db.query<{ id: string }>('select id from item_rows where key = $1', [keys[item]]))[0]!.id;
    await t.ctx.db.query(
      `update item_events set at = now() - make_interval(secs => $3)
        where item_id = $1 and position = (select position from item_events where item_id = $1 and run = $2 and type in ('noted', 'linked') order by position offset $4 limit 1)`,
      [id, run, ago(hours), nth],
    );
  }
  // How busy each conversation was, minute by minute: bursts while it worked, quiet while its person read.
  const who = (await t.ctx.db.query<{ org_id: string; user_id: string }>('select org_id, user_id from runs where id = $1', [ASKED[0]![0]]))[0]!;
  for (const [i, [run, , start, end]] of ASKED.entries()) {
    const counts = new Map<number, number>();
    const from = minuteOf(Date.now() - start * 3_600_000);
    const to = minuteOf(Date.now() - end * 3_600_000);
    for (let m = from; m <= to; m++) {
      const wave = Math.sin((m - from) / (7 + i * 3)) + Math.sin((m - from) / 2.3 + i);
      if (wave > 0.2) counts.set(m, Math.max(1, Math.round(wave * (6 + i * 4) + ((m * 7 + i) % 5))));
    }
    await keepPulse(t.ctx.db, { orgId: who.org_id, userId: who.user_id }, { run }, counts);
  }
  for (const [i, [run, stretches]] of WORKED.entries()) {
    const own = (await t.ctx.db.query<{ org_id: string; user_id: string }>('select org_id, user_id from runs where id = $1', [run]))[0];
    if (!own?.user_id) continue;
    const counts = new Map<number, number>();
    for (const [from, to] of stretches)
      for (let m = minuteOf(Date.now() - from * 3_600_000); m <= minuteOf(Date.now() - to * 3_600_000); m++) if ((m * 7 + i) % 4) counts.set(m, 1 + ((m * m + i * 13) % 17));
    await keepPulse(t.ctx.db, { orgId: own.org_id, userId: own.user_id }, { run }, counts);
  }
  for (const [run, , start, end] of ASKED) {
    await t.ctx.db.query('update runs set started_at = now() - make_interval(secs => $2) where id = $1', [run, ago(start)]);
    if (!end) continue;
    await call(agents.beacon(run), 'POST', '/session/end', {});
    await t.ctx.db.query('update runs set last_at = now() - make_interval(secs => $2), seen_at = now() - make_interval(secs => $2), ended_at = now() - make_interval(secs => $2) where id = $1', [run, ago(end)]);
  }
  // What a run did sits inside its own hours: an act the seed made just now, for a run last heard hours ago, moves back into them.
  for (const { id } of await t.ctx.db.query<{ id: string }>('select id from item_rows'))
    await t.ctx.db.query(
      `update item_events e set at = r.started_at + (greatest(r.seen_at, r.last_at) - r.started_at) * (0.25 + 0.7 * (abs(hashtext(e.position::text)) % 100) / 100.0)
         from runs r
        where e.item_id = $1 and r.org_id = e.org_id and r.id = e.run and e.type not in ('claimed', 'released', 'renewed', 'held')
          and e.at > greatest(r.seen_at, r.last_at) + interval '1 minute'`,
      [id],
    );
  for (const [run, , start, long] of jobs)
    await t.ctx.db.query(
      'update runs set started_at = now() - make_interval(secs => $2), last_at = now() - make_interval(secs => $3), seen_at = now() - make_interval(secs => $3), ended_at = now() - make_interval(secs => $3) where id = $1',
      [run, ago(start), ago(start - long)],
    );
}
