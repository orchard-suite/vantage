import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, statSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { intoOf, ownText, refreshStack, writeInto, writeWhole } from './stack-copy.ts';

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
  const games = await refreshStack('https://hub.example.com', answer('Domain games.'), 'arcade', new Date(), { file: into, whole: false });
  expect(readFileSync(into, 'utf8')).toContain('Estate and person.');
  expect(readFileSync(into, 'utf8')).not.toContain('Domain games.');
  expect(games.session).toBe('Domain games.');
  // Another session in another space writes the same memory and its own copy.
  const shop = await refreshStack('https://hub.example.com', answer('Domain engineering.'), 'shop', new Date(), { file: into, whole: false });
  expect(shop.session).toBe('Domain engineering.');
  expect(readFileSync(games.path, 'utf8')).toBe('Domain games.\n');
  const long = await refreshStack('https://hub.example.com', answer('x'.repeat(SESSION_ROOM + 1)), 'big', new Date(), { file: into, whole: false });
  expect(long.session).toContain(`Read ${long.path} now, whole`);
  // A hub that does not answer leaves the copy, and the session still gets it.
  const down = await refreshStack('https://hub.example.com', async () => { throw new Error('down'); }, 'arcade', new Date(), { file: into, whole: false });
  expect(down.session).toBe('Domain games.');
});

test('the whole file comes from the hub, after what the person wrote there goes to the hub once', async () => {
  process.env['XDG_CACHE_HOME'] = join(dir, 'cache');
  const file = join(dir, 'whole.md');
  writeFileSync(file, '# My rules\n\nAnswer in French.\n\n<!-- vantage stack from https://hub.example.com: written by the Vantage plugin at each session start; edit it in the hub -->\nOld copy.\n<!-- end of the vantage stack from https://hub.example.com -->\n');
  const calls: [string, string, unknown][] = [];
  const rest = (ok: boolean) => async (method: string, path: string, body?: unknown) => {
    calls.push([method, path, body]);
    return path === '/me/standing/import' ? new Response('{}', { status: ok ? 200 : 503 }) : Response.json({ version: 'v1', text: '', shared: 'Estate.\n\nAnswer in French.', session: '', parts: [] });
  };
  // The hub does not take it: the file stays as the person left it.
  const refused = await refreshStack('https://hub.example.com', rest(false), undefined, new Date(), { file, whole: true });
  expect(readFileSync(file, 'utf8')).toContain('# My rules');
  expect(refused.line).toContain('the next session tries again');
  // It does: their words, without the old copy, went in, and the file is the hub's whole.
  await refreshStack('https://hub.example.com', rest(true), undefined, new Date(), { file, whole: true });
  expect(calls.filter((c) => c[1] === '/me/standing/import').at(-1)![2]).toEqual({ text: '# My rules\n\nAnswer in French.' });
  expect(readFileSync(file, 'utf8')).toStartWith('<!-- Written whole by the Vantage plugin from https://hub.example.com');
  expect(readFileSync(file, 'utf8')).toContain('Estate.\n\nAnswer in French.');
  expect(readFileSync(file, 'utf8')).not.toContain('# My rules');
  // From then the file holds nothing of the person's own, so nothing goes in again.
  expect(ownText(file)).toBe('');
  const before = calls.length;
  await refreshStack('https://hub.example.com', rest(true), undefined, new Date(), { file, whole: true });
  expect(calls.slice(before).map((c) => c[1])).toEqual(['/me/stack']);
});

test("the machine's facts go on top, and a file another tool names is written whole only once that tool hands them over", () => {
  const facts = join(dir, 'facts.md');
  writeFileSync(facts, 'Laptop: the-laptop\n');
  const file = join(dir, 'facts-whole.md');
  writeWhole(file, 'https://hub.example.com', 'Estate.', facts);
  expect(readFileSync(file, 'utf8').split('\n\n').slice(1)).toEqual(['Laptop: the-laptop', 'Estate.\n']);
  // The machine's facts a tool wrote into the file are not the person's own.
  const kitFile = join(dir, 'kit.md');
  writeFileSync(kitFile, 'Laptop: the-laptop\n\nAnswer in French.\n');
  expect(ownText(kitFile, facts)).toBe('Answer in French.');
  expect(intoOf({}).whole).toBe(true);
  expect(intoOf({ VANTAGE_STACK_INTO: '~/kit/AGENTS.md' }).whole).toBe(false);
  expect(intoOf({ VANTAGE_STACK_INTO: '~/kit/AGENTS.md', VANTAGE_MACHINE_FACTS: '~/kit/machine.md' })).toMatchObject({ whole: true, facts: expect.stringMatching(/kit\/machine\.md$/) });
});

test('the file written whole is left read-only, and the plugin still writes it again', () => {
  const file = join(dir, 'locked.md');
  writeFileSync(file, 'Edited by hand.\n');
  writeWhole(file, 'https://hub.example.com', 'Version one.');
  expect(statSync(file).mode & 0o777).toBe(0o444);
  expect(() => writeFileSync(file, 'An edit.\n')).toThrow();
  writeWhole(file, 'https://hub.example.com', 'Version two.');
  expect(readFileSync(file, 'utf8')).toEndWith('Version two.\n');
  expect(statSync(file).mode & 0o777).toBe(0o444);
});
