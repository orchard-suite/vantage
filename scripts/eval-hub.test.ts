/** The eval hub gives each run of each case a real hub of its own, seeded for the case, and keeps the run's calls where a grader reads them. */
import { afterAll, describe, expect, test } from 'bun:test';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { agent } from '../packages/hub/src/mcp/testing.ts';
import { setTimeZone, timeZone } from '../packages/hub/src/day.ts';
import { ANSWER_KEPT, answerOf, attachedIn, CALLS_FILE, callText, EVAL_DIR, EVAL_HUB_PORT_ENV, EVAL_HUB_PORT_FILE, FILES_DIR, type HubLink, LOST_PATH, PID_HEADER, REPLY_FILE, seeded, seededCases, seedOf, serveRun, toolCallOf } from './eval-hub.ts';
import { freePort } from './eval-gate.ts';

/** Every case folder: one that holds a prompt or a case file. */
const cases = readdirSync(EVAL_DIR)
  .filter((d) => statSync(join(EVAL_DIR, d)).isDirectory() && (existsSync(join(EVAL_DIR, d, 'prompt.md')) || existsSync(join(EVAL_DIR, d, 'case.yaml'))))
  .sort();

/** Every file under a folder, by its path from it. */
function files(dir: string, under = ''): string[] {
  return readdirSync(join(dir, under), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(dir, join(under, e.name)) : [join(under, e.name)]));
}

// A seeded hub sets the estate's zone for its process; the next file in this process starts as the hub does.
afterAll(() => setTimeZone('UTC'));

describe('eval hub', () => {
  test('every case runs on a hub the eval hub seeds: a seed, a scaffold its case file names, and no stand-in', () => {
    expect(cases.length).toBeGreaterThan(20);
    expect(seededCases()).toEqual(cases);
    for (const name of cases) {
      expect(readFileSync(join(EVAL_DIR, name, 'case.yaml'), 'utf8')).toMatch(/^context:\n {2}scaffold_script: scaffold\.sh$/m);
      expect(readFileSync(join(EVAL_DIR, name, 'scaffold.sh'), 'utf8')).toBe(readFileSync(join(EVAL_DIR, cases[0]!, 'scaffold.sh'), 'utf8'));
    }
    const standIns = files(EVAL_DIR).filter((f) => !f.startsWith('results/') && (/(^|\/)mocks\//.test(f) || /^type:\s*agent\s*$/m.test(readFileSync(join(EVAL_DIR, f), 'utf8').slice(0, 400))));
    expect(standIns).toEqual([]);
  });

  test('the judge can load every case: its case file is one YAML object, and each pattern a grader names is one the judge reads', () => {
    const bad: string[] = [];
    for (const name of cases) {
      // A file of several documents reads as a list of them.
      const one: unknown = Bun.YAML.parse(readFileSync(join(EVAL_DIR, name, 'case.yaml'), 'utf8'));
      if (typeof one !== 'object' || one === null || Array.isArray(one)) bad.push(`${name}/case.yaml is not one YAML object`);
      for (const f of files(join(EVAL_DIR, name)).filter((p) => p.startsWith('graders/'))) {
        const head = /^---\n([\s\S]*?)\n---/.exec(readFileSync(join(EVAL_DIR, name, f), 'utf8'))?.[1];
        const fields = head === undefined ? undefined : (Bun.YAML.parse(head) as Record<string, unknown> | null);
        if (!fields || typeof fields['type'] !== 'string') {
          bad.push(`${name}/${f} names no type`);
          continue;
        }
        for (const field of ['input_match', 'pattern']) {
          const pattern = fields[field];
          if (pattern === undefined) continue;
          try {
            new RegExp(String(pattern));
          } catch (err) {
            bad.push(`${name}/${f} ${field}: ${(err as Error).message}`);
          }
        }
      }
    }
    expect(bad).toEqual([]);
  });

  test("each case's scaffold asks for its own seed at the port the judge named in its run's copy of the tree, with no environment, and names its workspace", async () => {
    const asked: string[] = [];
    const hub = Bun.serve({ hostname: '127.0.0.1', port: freePort(), fetch: async (r) => (asked.push(`${new URL(r.url).pathname} ${await r.text()}`), Response.json({ url: 'http://127.0.0.1:1', token: 't' })) });
    const base = mkdtempSync(join(tmpdir(), 'vantage-eval-hub-test-'));
    const workspace = join(base, 'workspace');
    mkdirSync(workspace);
    try {
      writeFileSync(join(base, EVAL_HUB_PORT_FILE), String(hub.port));
      cpSync(join(EVAL_DIR, 'scaffold.sh'), join(base, 'scaffold.sh'));
      for (const name of cases) {
        mkdirSync(join(base, name));
        cpSync(join(EVAL_DIR, name, 'scaffold.sh'), join(base, name, 'scaffold.sh'));
        const ran = Bun.spawn(['sh', join(base, name, 'scaffold.sh')], { cwd: workspace, env: { PATH: process.env['PATH'] ?? '', XDG_CONFIG_HOME: join(base, 'config') }, stderr: 'pipe' });
        expect(await ran.exited).toBe(0);
        expect(JSON.parse(readFileSync(join(base, 'config', 'vantage', 'hub.json'), 'utf8'))).toEqual({ url: 'http://127.0.0.1:1', token: 't' });
      }
      expect(asked.map((a) => a.split(' ')[0])).toEqual(cases.map((n) => `/seed/${n}`));
      expect(asked.every((a) => a.endsWith('/workspace'))).toBe(true);
    } finally {
      await hub.stop(true);
      rmSync(base, { recursive: true, force: true });
    }
  });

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
    const until = async (met: () => Promise<boolean>): Promise<void> => {
      for (let i = 0; i < 300 && !(await met()); i++) await Bun.sleep(100);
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
  }, 90_000);

  test("a file a call attaches is kept beside the calls by its name, and the call is kept without its bytes", () => {
    const data = Buffer.from('<h1>Shipped</h1>').toString('base64');
    const kept = attachedIn({ name: 'vantage_item', arguments: { actions: [{ item: 'SHOPW-1', attach: { name: 'out/showcase.html', data } }, { item: 'SHOPW-1', note: 'Made.' }] } });
    expect(kept.files.map((f) => [f.name, f.body.toString()])).toEqual([['showcase.html', '<h1>Shipped</h1>']]);
    expect(JSON.stringify(kept.call)).not.toContain(data);
    expect(JSON.stringify(kept.call)).toContain(`${FILES_DIR}/showcase.html`);
  });

  test("the plugin's stop hook keeps every reply of a run in the file the judge names, and does nothing outside a run", async () => {
    const base = mkdtempSync(join(tmpdir(), 'vantage-eval-reply-test-'));
    const hook = join(import.meta.dir, 'eval-reply.sh');
    const stop = async (reply: string, env: Record<string, string>): Promise<number> => {
      const ran = Bun.spawn(['sh', hook], { stdin: new Blob([JSON.stringify({ cwd: base, last_assistant_message: reply })]), env: { PATH: process.env['PATH'] ?? '', ...env }, stdout: 'pipe', stderr: 'pipe' });
      return ran.exited;
    };
    try {
      expect(await stop('Not in a run.', {})).toBe(0);
      expect(existsSync(join(base, REPLY_FILE))).toBe(false);
      expect(await stop('The first reply.', { EVAL_REPLY: REPLY_FILE })).toBe(0);
      expect(await stop('The second, after a hook sent the turn back.', { EVAL_REPLY: REPLY_FILE })).toBe(0);
      expect(readFileSync(join(base, REPLY_FILE), 'utf8')).toBe('The first reply.\n\nThe second, after a hook sent the turn back.\n\n');
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  test('a call and its answer read as text: a refusal is marked, and a picture is named, never pasted', () => {
    expect(toolCallOf({ method: 'tools/list' })).toBeUndefined();
    expect(toolCallOf({ method: 'tools/call', params: { name: 'vantage_read', arguments: { addresses: ['SHOP-2001'] } } })).toEqual({ name: 'vantage_read', arguments: { addresses: ['SHOP-2001'] } });
    expect(answerOf({ result: { content: [{ type: 'text', text: 'saved' }, { type: 'image', data: 'AAAA' }] } })).toBe('saved\n(a picture)');
    expect(answerOf({ result: { isError: true, content: [{ type: 'text', text: 'no such thing' }] } })).toBe('(refused) no such thing');
    expect(callText(2, { name: 'vantage_read', arguments: { a: 1 } }, 'text')).toBe('## Call 2: vantage_read\n\nInput:\n\n{\n "a": 1\n}\n\nAnswer:\n\ntext\n\n');
    expect(callText(1, { name: 'vantage_read', arguments: {} }, 'x'.repeat(ANSWER_KEPT + 7))).toEndWith(`${'x'.repeat(ANSWER_KEPT)}\n(and 7 more characters)\n\n`);
  });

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
