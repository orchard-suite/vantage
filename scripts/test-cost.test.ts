import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { overLimit, scaled, type Costs } from './test-cost.ts';

test('a test file made slow on purpose is over the limit, and a quick one beside it is not', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cost-'));
  try {
    writeFileSync(join(dir, 'slow.test.ts'), "import { test } from 'bun:test';\ntest('burns', () => { const end = process.cpuUsage().user + 2_000_000; while (process.cpuUsage().user < end); }, 300_000);\n");
    writeFileSync(join(dir, 'quick.test.ts'), "import { test } from 'bun:test';\ntest('adds', () => { if (1 + 1 !== 2) throw new Error('no'); });\n");
    const report = join(dir, 'cost.json');
    // The burn is four times the limit, so a core up to four times slower than the yardstick's still scales it over.
    // A busy machine gives the burn its processor time slowly; the limit, not bun's own timeout, is what this reads.
    const run = Bun.spawn(['bun', 'test', '--timeout', '120000', '--preload', join(import.meta.dir, 'test-cost.ts'), './slow.test.ts', './quick.test.ts'], { cwd: dir, env: { ...process.env, VANTAGE_TEST_COST: report }, stdout: 'ignore', stderr: 'pipe' });
    const [code, err] = await Promise.all([run.exited, new Response(run.stderr).text()]);
    expect({ code, err: code === 0 ? '' : err }).toEqual({ code: 0, err: '' });
    const costs = JSON.parse(readFileSync(report, 'utf8')) as Costs;
    expect(Object.keys(costs).length).toBe(2);
    const over = overLimit(costs, 0.5);
    expect(over.length).toBe(1);
    expect(over[0]).toContain('slow.test.ts took');
    expect(over[0]).toContain('the limit for a test file is 0.5 s');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  // The child's own timeout bounds it; this one only outlasts that on a busy machine.
}, 300_000);

test('work done on a slow core costs what it would on a fast one, and a fast core earns no discount', () => {
  expect(scaled(6_000_000, [300, 310, 2_000], 300)).toBeCloseTo(6 * (300 / 310));
  expect(scaled(15_000_000, [750, 760, 740], 300)).toBeCloseTo(15 * (300 / 750));
  expect(scaled(6_000_000, [150, 140], 300)).toBe(6);
  expect(scaled(6_000_000, [], 300)).toBe(6);
});
