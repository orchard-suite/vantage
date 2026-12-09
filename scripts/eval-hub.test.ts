/** The eval hub seeds each evals-hub case a real hub of its own, and each case's scaffold asks it at its port. */
import { describe, expect, test } from 'bun:test';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { agent } from '../packages/hub/src/mcp/testing.ts';
import { EVAL_HUB_DIR, EVAL_HUB_PORT_FILE, seeded, type Seed } from './eval-hub.ts';
import { freePort } from './eval-gate.ts';

const cases = readdirSync(EVAL_HUB_DIR).filter((d) => existsSync(join(EVAL_HUB_DIR, d, 'seed.json')));

describe('eval hub', () => {
  test("each case's scaffold asks for its own seed at the port the gate named in its run's copy of the tree, with no environment", async () => {
    expect(cases.length).toBeGreaterThan(0);
    const asked: string[] = [];
    const hub = Bun.serve({ hostname: '127.0.0.1', port: freePort(), fetch: (r) => (asked.push(new URL(r.url).pathname), Response.json({ url: 'http://127.0.0.1:1', token: 't' })) });
    const base = mkdtempSync(join(tmpdir(), 'vantage-eval-hub-test-'));
    try {
      writeFileSync(join(base, EVAL_HUB_PORT_FILE), String(hub.port));
      for (const name of cases) {
        mkdirSync(join(base, name));
        cpSync(join(EVAL_HUB_DIR, name, 'scaffold.sh'), join(base, name, 'scaffold.sh'));
        const ran = Bun.spawn(['sh', join(base, name, 'scaffold.sh')], { cwd: tmpdir(), env: { PATH: process.env['PATH'] ?? '', XDG_CONFIG_HOME: join(base, 'config') }, stderr: 'pipe' });
        expect(await ran.exited).toBe(0);
        expect(JSON.parse(readFileSync(join(base, 'config', 'vantage', 'hub.json'), 'utf8'))).toEqual({ url: 'http://127.0.0.1:1', token: 't' });
      }
      expect(asked).toEqual(cases.map((n) => `/seed/${n}`));
    } finally {
      await hub.stop(true);
      rmSync(base, { recursive: true, force: true });
    }
  });

  test('the sweep case seeds the registry before its clashes were settled, and its agent reads the whole sweep', async () => {
    const dir = join(EVAL_HUB_DIR, 'sweep-finds-clashes');
    const { t, token } = await seeded(dir, JSON.parse(readFileSync(join(dir, 'seed.json'), 'utf8')) as Seed);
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
