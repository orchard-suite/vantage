import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeInto } from './stack-copy.ts';

const dir = mkdtempSync(join(tmpdir(), 'stack-into-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("writing the stack into user memory never loses the person's own lines, and replaces only its own block", () => {
  const file = join(dir, 'CLAUDE.md');
  writeFileSync(file, '# Mine\n\nKeep this.\n');
  writeInto(file, 'https://hub.example.com', 'Layer one.');
  writeFileSync(file, `${readFileSync(file, 'utf8')}\nAdded after.\n`);
  writeInto(file, 'https://hub.example.com', 'Layer two.');
  const text = readFileSync(file, 'utf8');
  expect(text).toStartWith('# Mine\n\nKeep this.\n\nAdded after.\n\n<!-- vantage stack from https://hub.example.com');
  expect(text).toContain('Layer two.');
  expect(text).not.toContain('Layer one.');
  // Another hub's block is its own.
  writeInto(file, 'https://other.example.org', 'Elsewhere.');
  writeInto(file, 'https://hub.example.com', '');
  expect(readFileSync(file, 'utf8')).toBe('# Mine\n\nKeep this.\n\nAdded after.\n\n<!-- vantage stack from https://other.example.org: written by the Vantage plugin at each session start; edit it in the hub -->\nElsewhere.\n<!-- end of the vantage stack from https://other.example.org -->\n');
});

test('the estate and person layers go into user memory; the session gets its own domains and program, or where to read them when they are too long', async () => {
  const { refreshStack, SESSION_ROOM } = await import('./stack-copy.ts');
  process.env['XDG_CACHE_HOME'] = join(dir, 'cache');
  const into = join(dir, 'memory.md');
  const answer = (session: string) => async () => Response.json({ version: 'v1', text: 'all', shared: 'Estate and person.', session, parts: [{ layer: 'estate', name: 'estate', version: '1' }] });
  const games = await refreshStack('https://hub.example.com', answer('Domain games.'), 'arcade', new Date(), into);
  expect(readFileSync(into, 'utf8')).toContain('Estate and person.');
  expect(readFileSync(into, 'utf8')).not.toContain('Domain games.');
  expect(games.session).toBe('Domain games.');
  // Another session in another space writes the same memory and its own copy.
  const shop = await refreshStack('https://hub.example.com', answer('Domain engineering.'), 'shop', new Date(), into);
  expect(shop.session).toBe('Domain engineering.');
  expect(readFileSync(games.path, 'utf8')).toBe('Domain games.\n');
  const long = await refreshStack('https://hub.example.com', answer('x'.repeat(SESSION_ROOM + 1)), 'big', new Date(), into);
  expect(long.session).toContain(`Read ${long.path} now, whole`);
  // A hub that does not answer leaves the copy, and the session still gets it.
  const down = await refreshStack('https://hub.example.com', async () => { throw new Error('down'); }, 'arcade', new Date(), into);
  expect(down.session).toBe('Domain games.');
});
