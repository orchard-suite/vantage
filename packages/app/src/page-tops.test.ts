/**
 * What each page is for starts at its top, and stays there (VAN-5067).
 * page-tops.json lists every page, what it is for, and the lines above it.
 * A break it catches: a change that puts one more thing above the part a
 * person opens the page for. PAGE_TOPS=write saves the list, and
 * PAGE_TOPS_SHOTS=<folder> keeps a picture of each page.
 */
import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { stillHub } from '../../../scripts/preview-still.ts';
import type { Idle } from '../../hub/src/web/orchestrate-page-model.ts';

const root = join(import.meta.dir, '../../..');
const PAGETOPS = 'github.com/orchard-suite/platformkit/v3/cmd/pagetops@v3.22.2';
/** The views the app has, one to a line of its table. */
const VIEWS = String.raw`packages/app/src/views/index.tsx=(?m)^  '?([\w-]+)'?: [A-Z]\w+,$`;

async function freePort(): Promise<number> {
  const free = Bun.serve({ port: 0, fetch: () => new Response() });
  const { port } = free;
  await free.stop(true);
  return port!;
}

/** Today when nobody builds, which the preview hub's own runs never let it say. */
const IDLE = { free: 10, epic: { key: 'BCN-54', title: 'Show a run and its spend', href: '/w/beacon/work/BCN-54', place: 'Beacon and its stores', parts: 6, behind: 4 } } satisfies Idle;
const idle = (page: string): string => page.replace('"view":{"kind":"today",', `$&"idle":${JSON.stringify(IDLE)},`);

/** The preview hub as another of its people sees it, who has passed the runtime's own sign-in. */
function as(who: string, hub: string, change?: (page: string) => string) {
  return Bun.serve({
    port: 0,
    idleTimeout: 0,
    async fetch(req) {
      const { pathname, search } = new URL(req.url);
      const headers = new Headers(req.headers);
      headers.set('x-forwarded-user', who);
      headers.set('x-forwarded-email', `${who}@example.com`);
      headers.set('cookie', ['vt_pass=1', headers.get('cookie')].filter(Boolean).join('; '));
      if (change) headers.set('accept-encoding', 'identity');
      const res = await fetch(`${hub}${pathname}${search}`, { method: req.method, headers, body: req.body, redirect: 'manual', decompress: false });
      if (!change || !res.headers.get('content-type')?.startsWith('text/html')) return res;
      const kept = new Headers(res.headers);
      kept.delete('content-length');
      return new Response(change(await res.text()), { status: res.status, headers: kept });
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
  // At rest and at one moment: a list whose rows still move starts with other words on a slow machine.
  const child = Bun.spawn(['bun', 'scripts/preview-hub.ts', new URL(hub).port], { cwd: root, env: { ...process.env, ...stillHub() }, stdout: 'ignore', stderr: 'pipe' });
  const eve = as('eve', hub);
  const bob = as('bob', hub);
  const gus = as('gus', hub);
  const hal = as('hal', hub);
  const free = as('ada', hub, idle);
  try {
    while (!(await fetch(hub, { method: 'HEAD' }).then((r) => r.ok, () => false))) {
      if (child.exitCode !== null) throw new Error(`the preview hub stopped: ${await new Response(child.stderr).text()}`);
      await Bun.sleep(200);
    }
    const agent = await idIn(`${hub}/w/beacon`, /"agent":"(agt_[^"]+)"/);
    const person = await idIn(`${hub}/admin/friction`, /people\/([^"\\]+)/);
    const teammate = await idIn(`${hal.url.origin}/desk/team/shop-support`, /"id":"([^"]+)","who":"sam@example.com"/);
    const shots = process.env['PAGE_TOPS_SHOTS'];
    const args = ['-base', hub, '-on', `eve=${eve.url.origin}`, '-on', `bob=${bob.url.origin}`, '-on', `gus=${gus.url.origin}`, '-on', `hal=${hal.url.origin}`, '-on', `free=${free.url.origin}`, '-file', join(root, 'packages/app/page-tops.json'), '-var', `agent=${agent}`, '-var', `person=${person}`, '-var', `teammate=${teammate}`, '-views', VIEWS];
    if (process.env['PAGE_TOPS'] === 'write') args.push('-write');
    if (shots) args.push('-shots', shots);
    const run = Bun.spawn(['go', 'run', PAGETOPS, ...args], { cwd: root, stdout: 'pipe', stderr: 'pipe' });
    const said = await Promise.all([new Response(run.stdout).text(), new Response(run.stderr).text()]);
    expect(await run.exited, said.join('\n')).toBe(0);
  } finally {
    child.kill();
    await Promise.all([eve.stop(true), bob.stop(true), gus.stop(true), hal.stop(true), free.stop(true)]);
  }
  // The bound is for a hang: a machine with other work on it seeds the preview many times slower.
}, 1_200_000);
