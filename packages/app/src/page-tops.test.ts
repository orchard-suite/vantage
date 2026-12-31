/**
 * What each page is for starts at its top, and stays there (VAN-5067).
 * page-tops.json lists every page, what it is for, and the lines above it.
 * A break it catches: a change that puts one more thing above the part a
 * person opens the page for. PAGE_TOPS=write saves the list, and
 * PAGE_TOPS_SHOTS=<folder> keeps a picture of each page.
 */
import { expect, test } from 'bun:test';
import { join } from 'node:path';

const root = join(import.meta.dir, '../../..');
const PAGETOPS = 'github.com/orchard-suite/platformkit/v3/cmd/pagetops@v3.19.3';
/** The views the app has, one to a line of its table. */
const VIEWS = String.raw`packages/app/src/views/index.tsx=(?m)^  '?([\w-]+)'?: [A-Z]\w+,$`;

async function freePort(): Promise<number> {
  const free = Bun.serve({ port: 0, fetch: () => new Response() });
  const { port } = free;
  await free.stop(true);
  return port!;
}

/** The preview hub as another of its people sees it, who has passed the runtime's own sign-in. */
function as(who: string, hub: string) {
  return Bun.serve({
    port: 0,
    idleTimeout: 0,
    fetch(req) {
      const { pathname, search } = new URL(req.url);
      const headers = new Headers(req.headers);
      headers.set('x-forwarded-user', who);
      headers.set('x-forwarded-email', `${who}@example.com`);
      headers.set('cookie', ['vt_pass=1', headers.get('cookie')].filter(Boolean).join('; '));
      return fetch(`${hub}${pathname}${search}`, { method: req.method, headers, body: req.body, redirect: 'manual', decompress: false });
    },
  });
}

/** An id the hub made up when it started, out of a page that names it. */
async function idIn(page: string, named: RegExp): Promise<string> {
  const id = named.exec(await (await fetch(page)).text())?.[1];
  if (!id) throw new Error(`${page} names nothing like ${named}`);
  return id;
}

test('nothing is added above what a page is for', async () => {
  const hub = `http://localhost:${await freePort()}`;
  const child = Bun.spawn(['bun', 'scripts/preview-hub.ts', new URL(hub).port], { cwd: root, stdout: 'ignore', stderr: 'pipe' });
  const eve = as('eve', hub);
  const bob = as('bob', hub);
  try {
    while (!(await fetch(hub, { method: 'HEAD' }).then((r) => r.ok, () => false))) {
      if (child.exitCode !== null) throw new Error(`the preview hub stopped: ${await new Response(child.stderr).text()}`);
      await Bun.sleep(200);
    }
    const agent = await idIn(`${hub}/w/beacon`, /"agent":"(agt_[^"]+)"/);
    const person = await idIn(`${hub}/admin/friction`, /people\/([^"\\]+)/);
    const shots = process.env['PAGE_TOPS_SHOTS'];
    const args = ['-base', hub, '-on', `eve=${eve.url.origin}`, '-on', `bob=${bob.url.origin}`, '-file', join(root, 'packages/app/page-tops.json'), '-var', `agent=${agent}`, '-var', `person=${person}`, '-views', VIEWS];
    if (process.env['PAGE_TOPS'] === 'write') args.push('-write');
    if (shots) args.push('-shots', shots);
    const run = Bun.spawn(['go', 'run', PAGETOPS, ...args], { cwd: root, stdout: 'pipe', stderr: 'pipe' });
    const said = await Promise.all([new Response(run.stdout).text(), new Response(run.stderr).text()]);
    expect(await run.exited, said.join('\n')).toBe(0);
  } finally {
    child.kill();
    await Promise.all([eve.stop(true), bob.stop(true)]);
  }
}, 300_000);
