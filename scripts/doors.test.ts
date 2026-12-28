/** The release's feature list and the code's doors (ORC-1011): a door nobody listed is a feature the guide never covers. */
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { codeDoors, doorFaults } from './doors.ts';

test('a door in the code that no feature lists, or a feature that names a door that is gone', async () => {
  const listed = Bun.YAML.parse(readFileSync(join(import.meta.dir, '..', 'orrery.yaml'), 'utf8')) as Parameters<typeof doorFaults>[1];
  expect(doorFaults(await codeDoors(), listed)).toEqual([]);
});
