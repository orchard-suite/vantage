/** The hub's entry loads every module it imports before it reads its settings: an import cycle that reads a value too soon stops every process at start. */
import { expect, test } from 'bun:test';
import { join } from 'node:path';

test('the entry loads all its modules and reaches its settings check', async () => {
  const proc = Bun.spawn([process.execPath, join(import.meta.dir, 'main.ts'), 'migrate'], { env: { PATH: process.env['PATH'] ?? '' }, stdout: 'pipe', stderr: 'pipe' });
  const out = `${await new Response(proc.stdout).text()}${await new Response(proc.stderr).text()}`;
  await proc.exited;
  expect(out).not.toContain('before initialization');
  expect(out).toContain('invalid configuration');
}, 30_000);
