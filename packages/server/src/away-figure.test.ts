import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findChrome } from '@vantage/renderer';
import { render } from './core.ts';

const chrome = findChrome();
const runbook = join(import.meta.dir, '..', '..', '..', 'examples', 'shop', 'runbook.vantage.yaml');

/** The page as a browser holds it once the viewer has run. */
async function liveDom(html: string): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'vantage-away-figure-'));
  try {
    const file = join(dir, 'page.html');
    writeFileSync(file, html);
    const run = Bun.spawn([chrome!, '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--no-first-run', `--user-data-dir=${join(dir, 'profile')}`, '--virtual-time-budget=5000', '--dump-dom', `file://${file}`], { stdout: 'pipe', stderr: 'ignore' });
    const dom = await new Response(run.stdout).text();
    await run.exited;
    return dom.replace(/<script[\s\S]*?<\/script>/g, '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test.skipIf(!chrome)('a page keeps the pictures it embeds from another document once the viewer runs (VAN-3110)', async () => {
  const dom = await liveDom(render({ file: runbook, format: 'html' }).result!.html!);
  const figures = dom.match(/<figure class="v-figure v-fig-away"[\s\S]*?<\/figure>/g) ?? [];
  expect(figures.length).toBe(2);
  for (const figure of figures) expect(figure).toContain('<svg');
  expect(dom).not.toContain('class="v-fig-missing"');
}, 30_000);
