/** Rewrites the golden layout signatures, and the eval fixtures, after a deliberate engine change. */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { loadModelFromFile } from '@vantage/model';
import { layoutView, GOLDEN_SETS, goldenPath, signature } from '@vantage/layout';
import { EVAL_FIXTURES } from './eval-fixtures';

const root = join(import.meta.dir, '..');
for (const set of GOLDEN_SETS) {
  const { model } = loadModelFromFile(join(root, 'examples', set));
  if (!model) throw new Error(`cannot load ${set}`);
  const out: Record<string, string> = {};
  for (const v of model.views) out[v.id] = signature(layoutView(model, v));
  const file = goldenPath(root, set);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
  console.log(`${file}: ${Object.keys(out).length} views`);
}

// What an eval's stand-in hub quotes from the engine moves with it too.
for (const { path, make } of EVAL_FIXTURES) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, make());
  console.log(path);
}
