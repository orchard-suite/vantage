/**
 * Makes the guide's films and pictures (`make films`): starts a preview hub
 * of its own, does every task and takes every picture in guide/walks on it,
 * and stops it. It ends in error when one could not be done, and names the
 * step, so it is also the check that the guide's tasks and screens still
 * work. Name films or pictures to make only those.
 *
 * The hub, its database, and the browser stand at one moment, whenever and
 * wherever this runs, so a picture looks different only when its screen
 * does, and never because it is a Sunday.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { film } from '../packages/film/src/index.ts';
import { PART_STOPPED } from '../packages/host/src/index.ts';
import { filmed } from '../packages/cli/src/film.ts';
import { findChrome } from '../packages/renderer/src/index.ts';
import { serve as serveRenderer } from '../packages/renderer/src/server.ts';
import { STANDS, stillHub } from './preview-still.ts';

const root = join(import.meta.dir, '..');
/** A browser is this far ahead of the hub, so nothing it shows was done a moment from now. */
const AHEAD = 2_000;
/** A picture can show the hub's own address, so the hub has the same one each time, unless another run holds it. */
const PORT = 4390;
/** Held for the whole run by the one that took PORT: the hub listens on it only once it is seeded, a minute after it was found free. */
const CLAIM = 4389;
const held = (port: number): ReturnType<typeof Bun.serve> | undefined => {
  try {
    return Bun.serve({ port, fetch: () => new Response() });
  } catch {
    return undefined;
  }
};
const claim = held(CLAIM);
const free = (claim && held(PORT)) ?? held(0)!;
const port = free.port!;
await free.stop(true);
// The slides are drawn here, on the true clock: a browser on a moved one stops.
const chrome = findChrome();
if (!chrome) throw new Error('no Chrome on this machine: name one in CHROME_PATH');
const slides = serveRenderer({ port: 0, chrome, browsers: 2 });
const env = { ...process.env, SLIDE_RENDERER_URL: `http://127.0.0.1:${slides.port}`, ...stillHub() };
// The last run's words would say this one is ready.
writeFileSync(join(root, 'out/films-hub.log'), '');
const hub = Bun.spawn(['bun', join(root, 'scripts/preview-hub.ts'), String(port)], { cwd: root, env, stdout: Bun.file(join(root, 'out/films-hub.log')), stderr: 'inherit' });
const said = (): string => readFileSync(join(root, 'out/films-hub.log'), 'utf8').slice(-2000);
const base = `http://localhost:${port}`;
try {
  const until = Date.now() + 180_000;
  // It answers before its builders are at work, and says so once they are.
  while (!said().includes(`preview hub on ${base}`)) {
    if (hub.exitCode !== null) throw new Error(`the preview hub stopped. The end of out/films-hub.log:\n${said()}`);
    if (Date.now() > until) throw new Error(`the preview hub did not start in three minutes. The end of out/films-hub.log:\n${said()}`);
    await Bun.sleep(300);
  }
  const made = await film({ guide: join(root, 'guide'), base, only: process.argv.slice(2), faults: [PART_STOPPED], clock: { at: STANDS.at + AHEAD, from: Date.now(), slow: STANDS.slow } });
  console.log(filmed(made));
  if (made.some((f) => f.broke)) process.exitCode = 1;
} finally {
  hub.kill();
}
process.exit();
