/** The eval hub's hubs, seeded for real: each case's seed, a run's own hub and its calls, and its end. A witness test (`test-reach.ts`): GitHub runs it on every push, and a landing only when the eval hub changes. */
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { agent } from '../packages/hub/src/mcp/testing.ts';
import { setTimeZone, timeZone } from '../packages/hub/src/day.ts';
import { CALLS_FILE, EVAL_HUB_PORT_ENV, type HubLink, LOST_PATH, PID_HEADER, seeded, seededCases, seedOf, serveRun } from './eval-hub.ts';
import { freePort } from './eval-gate.ts';

// A seeded hub sets the estate's zone for its process; the next file in this process starts as the hub does.
afterAll(() => setTimeZone('UTC'));

describe('eval hub, seeded', () => {
  test('a run signs in as an agent, and each tool call its hub takes is kept with its answer', async () => {
    const { t, token } = await seeded(await seedOf('brief-first'));
    const base = mkdtempSync(join(tmpdir(), 'vantage-eval-hub-test-'));
    const served = serveRun(t, { workspace: base });
    try {
      const call = (method: string, params: unknown) => fetch(`http://127.0.0.1:${served.port}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
      expect((await call('tools/list', {})).status).toBe(200);
      expect((await call('tools/call', { name: 'vantage_outline', arguments: { address: 'guide' } })).status).toBe(200);
      const kept = readFileSync(join(base, CALLS_FILE), 'utf8');
      expect(kept).toContain('## Call 1: vantage_outline');
      expect(kept).toContain('"address": "guide"');
      expect(kept).not.toContain('Call 2');
      // The estate reads its clock in one zone on every machine, so a case's graders can name a time.
      expect(timeZone()).toBe('Europe/Paris');
    } finally {
      await served.stop(true);
      await t.ctx.db.close();
      rmSync(base, { recursive: true, force: true });
    }
  });

  test("a run's hub is over when its bridge ends the run, or beats and then goes unheard; a run that never beat is kept", async () => {
    const { t, token } = await seeded(await seedOf('brief-first'));
    const overs: string[] = [];
    const serve = (lostAfterMs?: number) => {
      const served = serveRun(t, { over: (why) => overs.push(`${served.port} ${why}`), ...(lostAfterMs ? { lostAfterMs } : {}) });
      const post = (path: string) => fetch(`http://127.0.0.1:${served.port}${path}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: '{}' });
      return { served, post };
    };
    const ended = serve();
    const lost = serve(80);
    const silent = serve(80);
    try {
      await ended.post('/api/v1/runs/beat');
      expect(overs).toEqual([]);
      await ended.post('/api/v1/runs/end');
      await lost.post('/api/v1/runs/beat');
      await Bun.sleep(300);
      expect(overs.sort()).toEqual([`${ended.served.port} ended`, `${lost.served.port} lost`].sort());
    } finally {
      for (const s of [ended, lost, silent]) await s.served.stop(true);
      await t.ctx.db.close();
    }
  });

  test("each run's hub is a process of its own: it ends with its run, and one that falls over is named as lost, never the eval hub's end", async () => {
    const port = freePort();
    const at = `http://127.0.0.1:${port}`;
    const hub = Bun.spawn(['bun', join(import.meta.dir, 'eval-hub.ts')], { env: { ...process.env, [EVAL_HUB_PORT_ENV]: String(port) }, stdout: 'ignore', stderr: 'ignore' });
    const reaches = (url: string): Promise<boolean> => fetch(url).then(() => true, () => false);
    // The eval hub loads the whole hub before it listens, which takes most of a minute on a slow machine.
    const until = async (met: () => Promise<boolean>): Promise<void> => {
      for (let i = 0; i < 1200 && !(await met()); i++) await Bun.sleep(100);
    };
    const lost = async (): Promise<unknown[]> => (await (await fetch(`${at}${LOST_PATH}`)).json()) as unknown[];
    try {
      await until(() => reaches(at));
      const seed = async (): Promise<{ link: HubLink; pid: number }> => {
        const res = await fetch(`${at}/seed/brief-first`, { method: 'POST', body: '' });
        return { link: (await res.json()) as HubLink, pid: Number(res.headers.get(PID_HEADER)) };
      };
      const [ended, fell] = await Promise.all([seed(), seed()]);
      expect(ended.pid).not.toBe(fell.pid);
      const post = (link: HubLink, path: string) => fetch(`${link.url}${path}`, { method: 'POST', headers: { authorization: `Bearer ${link.token}`, 'content-type': 'application/json' }, body: '{}' });
      await post(ended.link, '/api/v1/runs/beat');
      expect((await post(ended.link, '/api/v1/runs/end')).ok).toBe(true);
      await until(async () => !(await reaches(ended.link.url)));
      expect(await reaches(ended.link.url)).toBe(false);
      expect(await lost()).toEqual([]);
      process.kill(fell.pid, 'SIGKILL');
      await until(async () => (await lost()).length > 0);
      expect(await lost()).toEqual([{ name: 'brief-first', why: expect.stringContaining('before its run was over') }]);
      expect(await reaches(at)).toBe(true);
    } finally {
      hub.kill();
      await hub.exited;
    }
  }, 300_000);

  test("every case's seed makes its hub: its world loads through the hub's own tools, and its items take the keys its graders name", async () => {
    for (const name of seededCases()) {
      const made = await seeded(await seedOf(name)).catch((cause: unknown) => {
        throw new Error(`evals/${name}/seed.ts: ${cause instanceof Error ? cause.message : String(cause)}`);
      });
      expect(made.token).not.toBe('');
      await made.t.ctx.db.close();
    }
  }, 600_000);

  test('the sweep case seeds the registry before its clashes were settled, and its agent reads the whole sweep', async () => {
    const { t, token } = await seeded(await seedOf('sweep-finds-clashes'));
    try {
      const a = await agent(t, { authorization: `Bearer ${token}` });
      const outline = await a.call('vantage_outline', { address: 'VAN#sweep' });
      expect(outline).toMatch(/^VAN sweep: 220 accepted records, oldest first, .* in 20 pages: vantage_read VAN#sweep to VAN#sweep\.20\./);
      expect(outline).toContain('Open conflicts: none');
      const last = await a.call('vantage_read', { addresses: ['VAN#sweep.20'] });
      expect(last).toContain('(page 20 of 20)');
      expect(last).not.toContain('more: vantage_read');
    } finally {
      await t.ctx.db.close();
    }
  }, 120_000);
});
