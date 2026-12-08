/** The eval hub seeds each evals-hub case a real hub of its own, and each case's scaffold asks it at its port. */
import { describe, expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { agent } from '../packages/hub/src/mcp/testing.ts';
import { EVAL_HUB_DIR, EVAL_HUB_PORT, seeded, type Seed } from './eval-hub.ts';

const cases = readdirSync(EVAL_HUB_DIR).filter((d) => existsSync(join(EVAL_HUB_DIR, d, 'seed.json')));

describe('eval hub', () => {
  test('each case has a scaffold that asks the eval hub for its own seed, at its port', () => {
    expect(cases.length).toBeGreaterThan(0);
    for (const name of cases) expect(readFileSync(join(EVAL_HUB_DIR, name, 'scaffold.sh'), 'utf8')).toContain(`http://127.0.0.1:${EVAL_HUB_PORT}/seed/${name}`);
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
