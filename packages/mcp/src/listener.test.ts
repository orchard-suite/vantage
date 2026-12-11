/** The opt-in listener resumes this machine's own sessions in the app each started in, once each (ORCR-233). */
import { describe, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listenOnce, resumeOf, Sent, wakeMessage, type Resume, type Wake } from './listener.ts';
import { machineName, seatOf } from './seat.ts';
import type { Rest } from './hub-http.ts';

const T3: Wake = { item: 'SW-1', title: 'Put the shop behind the gateway', run: 'run-a', seat: { machine: 'laptop-1', app: 't3', session: 'session-1', thread: 'thread-1', dir: '/work/shop' }, until: '2026-12-08T20:10:00.000Z' };
const TERMINAL: Wake = { item: 'SW-2', title: 'Pick the cache size', run: 'run-b', seat: { machine: 'laptop-1', app: 'claude', session: 'session-2', dir: '/nowhere/at/all' }, until: '2026-12-08T20:12:00.000Z' };
const PROGRAMS = { t3: '/bin/t3', claude: '/bin/claude' };

/** A hub whose listener beat answers these wakes, and keeps what each beat sent. */
function hub(wakes: Wake[]) {
  const beats: unknown[] = [];
  const rest: Rest = async (method, path, body) => {
    expect([method, path]).toEqual(['POST', '/listeners/beat']);
    beats.push(body);
    return new Response(JSON.stringify({ wakes }), { status: 200 });
  };
  return { rest, beats };
}

describe('the listener', () => {
  test('resumes a desktop app thread by the app send, and a terminal session by its id', () => {
    expect(resumeOf(T3, PROGRAMS)).toEqual({ command: '/bin/t3', args: ['thread', 'send', 'thread-1', wakeMessage(T3)] });
    expect(resumeOf(TERMINAL, PROGRAMS)).toEqual({ command: '/bin/claude', args: ['--resume', 'session-2', '--print', wakeMessage(TERMINAL)] });
    expect(wakeMessage(T3)).toBe('Vantage: the wait on SW-1 (Put the shop behind the gateway) ended. Claim SW-1 again, read where it stands, and go on where you stopped.');
    // An order's news tells the session that wrote it what moved, not to claim it (VAN-5049).
    expect(wakeMessage({ ...T3, item: 'ADA-3', title: 'Ship the price cache', news: 'ADA-1 (Cache the prices) is done.' })).toBe(
      'Vantage: your order ADA-3 (Ship the price cache) moved. ADA-1 (Cache the prices) is done. Read ADA-3 and its goals on the hub, act on what is yours, and tell your person in a few lines what shipped, what is next, and what waits on them.',
    );
    // A machine without the app resumes nothing.
    expect(resumeOf(T3, { claude: '/bin/claude' })).toBeUndefined();
  });

  test('says its machine and apps on each beat, resumes each wake once, and keeps that across a restart', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'listener-'));
    const h = hub([T3, TERMINAL]);
    const ran: Resume[] = [];
    const run = async (r: Resume) => (ran.push(r), true);
    const o = { rest: h.rest, machine: 'laptop-1', programs: PROGRAMS, run, log: () => undefined };
    expect(await listenOnce({ ...o, sent: new Sent(join(dir, 'sent.json')) })).toEqual(['SW-1', 'SW-2']);
    expect(h.beats).toEqual([{ machine: 'laptop-1', apps: ['t3', 'claude'] }]);
    // A restarted listener reads what it sent.
    expect(await listenOnce({ ...o, sent: new Sent(join(dir, 'sent.json')) })).toEqual([]);
    expect(ran).toHaveLength(2);
  });

  test('acts on no session of another machine, and tries a failed resume again on the next beat', async () => {
    const h = hub([{ ...T3, seat: { ...T3.seat, machine: 'laptop-2' } }, TERMINAL]);
    let ok = false;
    const sent = new Sent();
    const o = { rest: h.rest, machine: 'laptop-1', programs: PROGRAMS, sent, run: async () => ok, log: () => undefined };
    expect(await listenOnce(o)).toEqual([]);
    ok = true;
    expect(await listenOnce(o)).toEqual(['SW-2']);
  });
});

describe('a session seat', () => {
  const inApp = () => ['sh', 'claude', 'T3 Code'];
  const inShell = () => ['sh', '/usr/local/bin/claude', 'zsh', 'claude', 'T3 Code'];

  test('names the machine, and a T3 Code thread or a Claude Code session', () => {
    expect(machineName('Laptop-1.local')).toBe('laptop-1');
    expect(seatOf({ CLAUDE_CODE_SESSION_ID: '6a5d93a4-b1c8-4652-82d8-7245df752d53', T3CODE_THREAD_ID: 'mcp:thread-1' }, '/work/shop', 'laptop-1', inApp)).toEqual({ machine: 'laptop-1', app: 't3', session: '6a5d93a4-b1c8-4652-82d8-7245df752d53', thread: 'mcp:thread-1', dir: '/work/shop' });
    expect(seatOf({ CLAUDE_CODE_SESSION_ID: '6a5d93a4-b1c8-4652-82d8-7245df752d53' }, '/work/shop', 'laptop-1', inApp)).toMatchObject({ app: 'claude', session: '6a5d93a4-b1c8-4652-82d8-7245df752d53' });
    expect(seatOf({}, '/work/shop', 'laptop-1', inApp)).toEqual({ machine: 'laptop-1', dir: '/work/shop' });
  });

  test('a session an agent started from its own shell is a terminal session, not the thread it inherited', () => {
    const env = { CLAUDE_CODE_SESSION_ID: 'fb9a4e44-a761-44f3-a3ff-d210dd5a8141', T3CODE_THREAD_ID: 'mcp:thread-1' };
    expect(seatOf(env, '/work/shop', 'laptop-1', inShell)).toEqual({ machine: 'laptop-1', app: 'claude', session: 'fb9a4e44-a761-44f3-a3ff-d210dd5a8141', dir: '/work/shop' });
  });
});
