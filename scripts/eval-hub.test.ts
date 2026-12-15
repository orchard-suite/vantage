/** The eval hub's cases, scaffolds, and the text it keeps for the graders. The cases that seed a real hub are in `eval-hub.witness.test.ts`. */
import { describe, expect, test } from 'bun:test';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ANSWER_KEPT, answerOf, attachedIn, callText, EVAL_DIR, EVAL_HUB_PORT_FILE, FILES_DIR, REPLY_FILE, seededCases, toolCallOf } from './eval-hub.ts';
import { freePort } from './eval-gate.ts';

/** Every case folder: one that holds a prompt or a case file. */
const cases = readdirSync(EVAL_DIR)
  .filter((d) => statSync(join(EVAL_DIR, d)).isDirectory() && (existsSync(join(EVAL_DIR, d, 'prompt.md')) || existsSync(join(EVAL_DIR, d, 'case.yaml'))))
  .sort();

/** Every file under a folder, by its path from it. */
function files(dir: string, under = ''): string[] {
  return readdirSync(join(dir, under), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(dir, join(under, e.name)) : [join(under, e.name)]));
}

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

});
