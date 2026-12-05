import { describe, expect, test } from 'bun:test';
import { commandCheck, CommandChecksSchema } from './command.ts';
import { ctx, site } from './fixture.ts';

describe('a command check', () => {
  test('reads the whole site from a folder, and passes when the command exits 0', async () => {
    const check = commandCheck({ name: 'has-home', command: ['sh', '-c', 'test -f "$0/index.html" && test -f "$0/shop/guide.html"'] });
    expect(await check.run(site(), ctx)).toEqual([]);
  });

  test('a line `path: message` is a finding at that path; any other line is on the site', async () => {
    const check = commandCheck({ name: 'words', command: ['sh', '-c', 'echo "shop/guide.html: says a banned word"; echo "two pages fail"; exit 3'] });
    expect(await check.run(site(), ctx)).toEqual([
      { check: 'words', path: 'shop/guide.html', message: 'says a banned word' },
      { check: 'words', path: '-', message: 'two pages fail' },
    ]);
  });

  test('a command that fails quietly still fails', async () => {
    expect(await commandCheck({ name: 'quiet', command: ['false'] }).run(site(), ctx)).toEqual([{ check: 'quiet', path: '-', message: 'exited 1' }]);
  });

  test('the hub reads its command checks from its settings, and refuses a malformed one', () => {
    expect(CommandChecksSchema.parse([{ name: 'lint', command: ['/usr/local/bin/lint', '--strict'] }])).toHaveLength(1);
    expect(() => CommandChecksSchema.parse([{ name: 'lint', command: [] }])).toThrow();
    expect(() => CommandChecksSchema.parse([{ name: 'lint', command: ['x'], shell: true }])).toThrow();
  });
});
