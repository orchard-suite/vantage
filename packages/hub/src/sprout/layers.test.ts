/** Sprout's instructions in layers (VAN-5042 points 14 and 15): who changes each, that a save is live at once, and what a session is told. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { Principal } from '../auth/principal.ts';
import { testApp, type TestApp } from '../testing.ts';
import { agent, type Agent } from '../mcp/testing.ts';
import { writePrefs } from '../prefs/repo.ts';
import { sessionLayers } from './layers-text.ts';

describe("Sprout's instruction layers", () => {
  let t: TestApp;
  let admin: Agent;
  let bob: Agent;
  let eve: Agent;
  let adminP: Principal;
  let eveP: Principal;
  let eveId: string;

  beforeAll(async () => {
    t = await testApp();
    const a = await t.bearer('ada', { admin: true });
    const b = await t.bearer('bob');
    const e = await t.bearer('eve');
    [adminP, eveP, eveId] = [a.principal, e.principal, e.principal.userId];
    [admin, bob, eve] = await Promise.all([agent(t, a.headers), agent(t, b.headers), agent(t, e.headers)]);
    await bob.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: 'Shop', slug: 'shop' } });
  });
  afterAll(async () => {
    await t.ctx.db.close();
  });

  test('a new hub starts with the kernel alone', async () => {
    expect(await admin.call('vantage_read', { addresses: ['instructions'] })).toContain('live: none, the kernel alone');
    const mine = await admin.call('vantage_read', { addresses: ['instructions/@me'] });
    expect(mine).toContain("## Kernel: Vantage's own, in its code");
    expect(mine).not.toContain('## Estate');
    expect(await sessionLayers(t.ctx, adminP)).toEqual({ estate: '', persona: { name: 'default', version: 0, text: '' }, workspaces: [] });
  });

  test("only an admin changes the estate's layer, and a saved text is live at once", async () => {
    const refused = await bob.attempt('vantage_write', { writes: [{ address: 'instructions', text: 'Answer in French.' }] });
    expect(refused.text).toContain("only an admin changes the estate's instructions");
    const saved = await admin.call('vantage_write', { writes: [{ address: 'instructions', text: 'Answer in plain words, short.' }] });
    expect(saved).toContain('saved instructions as version 1; it is live, and every Sprout conversation that opens from now on follows it');
    // The next session is told it, with nothing run first.
    expect((await sessionLayers(t.ctx, eveP)).estate).toBe('Answer in plain words, short.');
    const read = await eve.call('vantage_read', { addresses: ['instructions'] });
    expect(read).toContain('live: version 1');
    expect(read).not.toContain('checking');
    expect(read).toEndWith('---\nAnswer in plain words, short.\n');
    // One word changed is one more version, live as saved.
    await admin.call('vantage_patch', { edits: [{ address: 'instructions', old: 'short', new: 'brief' }] });
    expect((await sessionLayers(t.ctx, eveP)).estate).toBe('Answer in plain words, brief.');
    expect(await admin.call('vantage_read', { addresses: ['instructions'] })).toContain('1: past, by ada@example.com');
  });

  test('an admin goes back to a version in one act, live at once', async () => {
    await admin.call('vantage_write', { writes: [{ address: 'instructions', text: 'Something new.' }] });
    const back = await admin.call('vantage_write', { writes: [{ address: 'instructions', text: '---\nrestore: 1\n---\n' }] });
    expect(back).toContain('as version 4, the text of version 1; it is live');
    expect(await admin.call('vantage_read', { addresses: ['instructions'] })).toContain('live: version 4');
    // Saying the live text again changes nothing.
    expect(await admin.call('vantage_write', { writes: [{ address: 'instructions', text: 'Answer in plain words, short.' }] })).toContain('already says that; version 4 is live');
    expect((await admin.attempt('vantage_write', { writes: [{ address: 'instructions', text: '---\nrestore: 99\n---\n' }] })).text).toContain('instructions has no version 99');
  });

  test("a workspace's owner changes its layer, live as it is saved; another author does not", async () => {
    await bob.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'members', slug: 'shop', members: [{ who: 'eve@example.com', role: 'author' }] } });
    expect((await eve.attempt('vantage_write', { writes: [{ address: 'instructions/shop', text: 'Call orders tickets.' }] })).text).toContain("only shop's owner or an admin changes its instructions");
    expect(await bob.call('vantage_write', { writes: [{ address: 'instructions/shop', text: 'Call orders tickets.' }] })).toContain('saved instructions/shop as version 1');
    // A patch changes it too, like any text.
    await bob.call('vantage_patch', { edits: [{ address: 'instructions/shop', old: 'tickets', new: 'jobs' }] });
    expect(await eve.call('vantage_read', { addresses: ['instructions/shop'] })).toContain('live: version 2');
    expect((await sessionLayers(t.ctx, eveP)).workspaces).toEqual([{ slug: 'shop', name: 'Shop', text: 'Call orders jobs.' }]);
    // Someone outside the workspace is told none of it.
    expect((await sessionLayers(t.ctx, adminP)).workspaces.map((w) => w.slug)).not.toContain('shop');
  });

  test("a read of a session's instructions names the layer each part came from, the person's own last", async () => {
    await writePrefs(t.ctx.db, eveId, { 'sprout.instructions': 'Call me Eve.' });
    const mine = await eve.call('vantage_read', { addresses: ['instructions/@me'] });
    const at = (s: string): number => mine.indexOf(s);
    expect(at("## Kernel: Vantage's own, in its code")).toBeGreaterThan(-1);
    expect(at('## Estate: set by its admins, at instructions\n\nAnswer in plain words, short.')).toBeGreaterThan(at('## Kernel'));
    expect(at('## Workspace shop: set by its owners, at instructions/shop\n\nCall orders jobs.')).toBeGreaterThan(at('## Estate'));
    expect(at('## You: your own, the sprout.instructions preference on your settings page\n\nCall me Eve.')).toBeGreaterThan(at('## Workspace shop'));
    expect((await eve.attempt('vantage_write', { writes: [{ address: 'instructions/@me', text: 'x' }] })).text).toContain('instructions/@me is read only');
  });
});
