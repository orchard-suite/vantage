/** Runs at three zooms (VAN-3081): a scope, every workspace the reader may open (`runs/~`), and the estate (`runs/estate`), each with `#mine`; everyone's runs hold only items the reader may open. */
import { describe, expect, test } from 'bun:test';
import { testApp, type TestApp } from '../testing.ts';
import type { Principal } from '../auth/principal.ts';
import { createAgent } from '../auth/agents.ts';
import type { HttpError } from '../http.ts';
import { put } from './write.ts';
import { claim } from './work.ts';
import { runsThing } from './runs-text.ts';

const kind = (prefix: string): string => `title: ${prefix} work\nkind: { prefix: ${prefix}, name: ${prefix} work, base: work-item }\nviews: []\n`;

type Person = { headers: Record<string, string>; principal: Principal };

async function kindIn(t: TestApp, who: Person, workspace: string, prefix: string, titles: readonly string[]): Promise<void> {
  expect((await t.json(`/api/v1/workspaces/${workspace}/documents`, { method: 'POST', headers: who.headers, body: JSON.stringify({ yaml: kind(prefix) }) })).status).toBe(201);
  for (const [i, title] of titles.entries()) await put(t.ctx, who.principal, { kind: prefix, title }, `${prefix}${i}`);
}

async function session(t: TestApp, who: Person, run: string): Promise<Principal> {
  const a = await createAgent(t.ctx.db, { orgId: who.principal.orgId, userId: who.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
  return { ...who.principal, agent: { id: a.id, label: 'claude-code on laptop-1' }, surface: 'mcp', run };
}

const personal = async (t: TestApp, who: Person): Promise<string> => ((await t.json('/api/v1/workspaces', { headers: who.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;

/**
 * Ada owns her own workspace (SW) and a team workspace (SX) she shares with Bob.
 * Bob owns his own (BW), which Ada cannot open. Ada's run works SW-1 and SX-1;
 * Bob's shared run works SX-2 and BW-1; Bob's solo run works BW-2 alone.
 */
async function estate() {
  const t = await testApp();
  const ada = await t.bearer('ada', { admin: false });
  const bob = await t.bearer('bob', { admin: false });
  const root = await t.bearer('root', { admin: true });
  const cy = await t.bearer('cy', { admin: false });
  const mine = await personal(t, ada);
  const theirs = await personal(t, bob);
  const team = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) })).body['slug'] as string;
  expect((await t.json(`/api/v1/workspaces/${team}/grants`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ role: 'author', subjectKind: 'user', subjectId: bob.principal.userId }) })).status).toBeLessThan(300);
  await kindIn(t, ada, mine, 'SW', ['Cache the prices']);
  await kindIn(t, ada, team, 'SX', ['Read through the cache', 'Retire the old reports']);
  await kindIn(t, bob, theirs, 'BW', ['Count the orders', 'Archive the invoices']);
  const adaRun = await session(t, ada, 'run-ada11111');
  const bobRun = await session(t, bob, 'run-bob22222');
  const bobSolo = await session(t, bob, 'run-solo3333');
  await claim(t.ctx, adaRun, 'SW-1', undefined, 'a1');
  await claim(t.ctx, adaRun, 'SX-1', undefined, 'a2');
  await claim(t.ctx, bobRun, 'SX-2', undefined, 'b1');
  await claim(t.ctx, bobRun, 'BW-1', undefined, 'b2');
  await claim(t.ctx, bobSolo, 'BW-2', undefined, 'b3');
  // Cy is an org reader: no workspace of anyone else's is shared with them.
  expect((await t.json(`/api/v1/admin/users/${cy.principal.userId}`, { method: 'PATCH', headers: root.headers, body: JSON.stringify({ reader: true }) })).status).toBe(200);
  return { t, ada, bob, root, cy: { ...cy, principal: { ...cy.principal, reader: true as const } }, mine, theirs, team };
}

/** The runs a `runs/...` answer lists, each with the items it shows. */
function lanes(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of text.matchAll(/^- runs\/(\S+) .*?: ([^;\n]*)/gm)) out[m[1]!] = m[2]!;
  return out;
}

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

describe('runs at every zoom', () => {
  test('runs/~ lists the runs in every workspace the reader may open, holding only items they may open', async () => {
    const { t, ada } = await estate();
    const text = await runsThing(t.ctx, ada.principal, '~', undefined);
    expect(text.split('\n')[0]).toContain('in your workspaces');
    expect(lanes(text)).toEqual({ 'run-bob22222': 'SX-2', 'run-ada11111': 'SW-1, SX-1' });
    expect(text).not.toContain('BW-');
    expect(text).not.toContain('run-solo3333');
  });

  test('#mine keeps the reader\'s own runs, at every zoom', async () => {
    const { t, ada, cy, team } = await estate();
    const text = await runsThing(t.ctx, ada.principal, '~', 'mine');
    expect(text.split('\n')[0]).toStartWith('runs/~#mine,day:');
    expect(lanes(text)).toEqual({ 'run-ada11111': 'SW-1, SX-1' });
    expect(text).toContain('vantage_read runs/~#mine,day:');
    expect(lanes(await runsThing(t.ctx, ada.principal, team, 'mine'))).toEqual({ 'run-ada11111': 'SX-1' });
    expect(lanes(await runsThing(t.ctx, ada.principal, team, undefined))).toEqual({ 'run-bob22222': 'SX-2', 'run-ada11111': 'SX-1' });
    expect(lanes(await runsThing(t.ctx, cy.principal, 'estate', 'mine'))).toEqual({});
  });

  test('a member never sees a run from a workspace they cannot open, nor the estate', async () => {
    const { t, ada, theirs } = await estate();
    expect((await refusal(runsThing(t.ctx, ada.principal, 'estate', undefined))).status).toBe(403);
    expect((await refusal(runsThing(t.ctx, ada.principal, theirs, undefined))).status).toBe(404);
    expect((await refusal(runsThing(t.ctx, ada.principal, 'run-solo3333', undefined))).status).toBe(404);
    const api = await t.json('/api/v1/runs/estate', { headers: ada.headers });
    expect(api.status).toBe(403);
  });

  test('runs/estate answers org admins and org readers, over every workspace', async () => {
    const { t, root, cy } = await estate();
    for (const who of [root.principal, cy.principal]) {
      const text = await runsThing(t.ctx, who, 'estate', undefined);
      expect(text.split('\n')[0]).toContain('in the estate');
      expect(lanes(text)).toEqual({ 'run-solo3333': 'BW-2', 'run-bob22222': 'SX-2, BW-1', 'run-ada11111': 'SW-1, SX-1' });
    }
    // The reader's own library is still empty of others' workspaces: runs/~ is theirs, the estate is the zoom.
    expect(lanes(await runsThing(t.ctx, cy.principal, '~', undefined))).toEqual({});
    const api = await t.json('/api/v1/runs/estate?w=mine', { headers: cy.headers });
    expect(api.status).toBe(200);
    expect(api.body['address']).toBe('runs/estate#mine');
  });

  test('the Runs tab has one scope picker and one Mine or Everyone switch', async () => {
    const { t, ada, cy, team } = await estate();
    const page = async (headers: Record<string, string>, path: string): Promise<string> => (await t.app.request(path, { headers })).text();
    const mineAll = await page(ada.headers, '/runs/~');
    expect(mineAll).toContain('aria-label="Zoom"');
    expect(mineAll).toContain('href="/runs/~?w=');
    expect(mineAll).not.toContain('href="/runs/estate');
    expect(mineAll).toContain('aria-label="Whose runs"');
    expect(mineAll).toContain('mine%2Cday%3A');
    expect(mineAll).toContain('run-ada11111');
    expect(mineAll).not.toContain('run-solo3333');
    const onlyMine = await page(ada.headers, '/runs/~?w=mine');
    expect(onlyMine).toContain('run-ada11111');
    expect(onlyMine).not.toContain('run-bob22222');
    const tab = await page(ada.headers, `/w/${team}?tab=runs`);
    expect(tab).toContain('aria-label="Zoom"');
    expect(tab).toContain('href="/runs/~?w=');
    const reader = await page(cy.headers, '/runs/estate');
    expect(reader).toContain('href="/runs/estate?w=');
    expect(reader).toContain('run-solo3333');
  });
});
