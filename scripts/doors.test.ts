/** The release's feature list and the code's doors (ORC-1011): a door nobody listed is a feature the guide never covers. */
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { codeDoors, doorFaults } from './doors.ts';

test('a door in the code that no feature lists, or a feature that names a door that is gone', async () => {
  const listed = Bun.YAML.parse(readFileSync(join(import.meta.dir, '..', 'orrery.yaml'), 'utf8')) as Parameters<typeof doorFaults>[1];
  expect(doorFaults(await codeDoors(), listed)).toEqual([]);
  // The bound is for a hang: it reads every file of the code, which a machine with other work on it does slowly.
}, 120_000);

test('a door with a ? or a brace in a [list] is quoted, or the catalog refuses the whole file', () => {
  const lines = readFileSync(join(import.meta.dir, '..', 'orrery.yaml'), 'utf8').split('\n');
  const bare = lines.flatMap((line, i) => {
    const list = line.match(/^\s*(?:- )?[\w-]+: (\[.*\])/)?.[1]?.replace(/"[^"]*"|'[^']*'/g, '');
    return list && /[?{}]/.test(list) ? [`${i + 1}: ${line.trim()}`] : [];
  });
  expect(bare).toEqual([]);
});
