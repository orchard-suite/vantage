/**
 * Makes the guide's films and pictures (`make films`): starts a preview hub
 * of its own, does every task and takes every picture in guide/walks on it,
 * and stops it. It ends in error when one could not be done, and names the
 * step, so it is also the check that the guide's tasks and screens still
 * work. Name films or pictures to make only those.
 *
 * The hub and the browser stand at one moment, whenever this runs, so a
 * picture looks different only when its screen does, and never because it is
 * a Sunday. On GitHub, libfaketime moves the hub's clock and its database's,
 * which only a machine with no other database of the tests running can do.
 * Anywhere else they are made at the time it is.
 */
import { Glob } from 'bun';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { blankDatabase, leaveServer } from '../packages/hub/src/db/test-server.ts';
import { film } from '../packages/film/src/index.ts';
import { filmed } from '../packages/cli/src/film.ts';
import { findChrome } from '../packages/renderer/src/index.ts';
import { serve as serveRenderer } from '../packages/renderer/src/server.ts';

const root = join(import.meta.dir, '..');
/** A Wednesday morning at work, in the weeks the preview's own dated facts are from. */
const MOMENT = Date.parse('2026-12-16T16:20:00Z');
const faketime = process.env['CI'] && process.platform === 'linux' ? [...new Glob('usr/lib/*/faketime/libfaketime.so.1').scanSync({ cwd: '/', absolute: true })][0] : undefined;
if (process.env['CI'] && !faketime) throw new Error('no libfaketime here, so every picture would change with the time of day');
const clock = faketime ? Math.round((MOMENT - Date.now()) / 1000) : 0;
// The database is fetched and made on the true clock, then stopped: on a moved one no site's certificate is good, and making one hangs. The hub starts it again on its own clock.
if (faketime) {
  await (await blankDatabase()).close();
  await leaveServer();
}
const free = Bun.serve({ port: 0, fetch: () => new Response() });
const port = free.port!;
await free.stop(true);
// The slides are drawn here, on the true clock: a browser on a moved one stops.
const chrome = findChrome();
if (!chrome) throw new Error('no Chrome on this machine: name one in CHROME_PATH');
const slides = serveRenderer({ port: 0, chrome, browsers: 2 });
const env = { ...process.env, SLIDE_RENDERER_URL: `http://127.0.0.1:${slides.port}`, ...(faketime ? { LD_PRELOAD: faketime, FAKETIME: String(clock), FAKETIME_DONT_FAKE_MONOTONIC: '1' } : {}) };
const hub = Bun.spawn(['bun', join(root, 'scripts/preview-hub.ts'), String(port)], { cwd: root, env, stdout: Bun.file(join(root, 'out/films-hub.log')), stderr: 'inherit' });
const said = (): string => readFileSync(join(root, 'out/films-hub.log'), 'utf8').slice(-2000);
const base = `http://localhost:${port}`;
try {
  const until = Date.now() + 180_000;
  while (!(await fetch(base, { method: 'HEAD' }).then((r) => r.ok, () => false))) {
    if (hub.exitCode !== null) throw new Error(`the preview hub stopped. The end of out/films-hub.log:\n${said()}`);
    if (Date.now() > until) throw new Error(`the preview hub did not start in three minutes. The end of out/films-hub.log:\n${said()}`);
    await Bun.sleep(300);
  }
  const made = await film({ guide: join(root, 'guide'), base, only: process.argv.slice(2), clock: clock * 1000 });
  console.log(filmed(made));
  if (made.some((f) => f.broke)) process.exitCode = 1;
} finally {
  hub.kill();
}
process.exit();
