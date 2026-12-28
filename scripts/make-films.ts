/**
 * Makes the guide's films (`make films`): starts a preview hub of its own,
 * does every task in guide/walks on it, and stops it. It ends in error
 * when a task could not be done, and names the step, so it is also the
 * check that the guide's tasks still work. Name films to make only those.
 */
import { join } from 'node:path';
import { film } from '../packages/film/src/index.ts';
import { filmed } from '../packages/cli/src/film.ts';

const root = join(import.meta.dir, '..');
const free = Bun.serve({ port: 0, fetch: () => new Response() });
const port = free.port!;
await free.stop(true);
const hub = Bun.spawn(['bun', join(root, 'scripts/preview-hub.ts'), String(port)], { cwd: root, stdout: Bun.file(join(root, 'out/films-hub.log')), stderr: 'inherit' });
const base = `http://localhost:${port}`;
try {
  const until = Date.now() + 180_000;
  while (!(await fetch(base, { method: 'HEAD' }).then((r) => r.ok, () => false))) {
    if (hub.exitCode !== null) throw new Error('the preview hub stopped; out/films-hub.log says why');
    if (Date.now() > until) throw new Error('the preview hub did not start in three minutes');
    await Bun.sleep(300);
  }
  const made = await film({ guide: join(root, 'guide'), base, only: process.argv.slice(2) });
  console.log(filmed(made));
  if (made.some((f) => f.broke)) process.exitCode = 1;
} finally {
  hub.kill();
}
process.exit();
