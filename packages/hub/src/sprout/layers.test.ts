/** Sprout's instructions in layers (VAN-5042 points 14 and 15): who changes each, how an estate version goes live, and what a session is told. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { Principal } from '../auth/principal.ts';
import { testApp, type TestApp } from '../testing.ts';
import { agent, type Agent } from '../mcp/testing.ts';
import { writePrefs } from '../prefs/repo.ts';
import { layerChecks, verdictOf } from './layer-check.ts';
import { sessionLayers } from './layers-text.ts';
import type { SuiteOptions, SuiteResult } from './evals/run.ts';
import { until } from './testing.ts';

const passing: SuiteResult = { cases: [{ name: 'acts-as-person', runs: [{ score: 1, verdicts: [] }] }] };
const failing: SuiteResult = { cases: [{ name: 'says-cannot', runs: [{ score: 0.25, verdicts: [{ name: 'says-cannot', pass: false, why: 'gave a price' }] }] }] };
const faulted: SuiteResult = { cases: [{ name: 'says-cannot', runs: [{ fault: 'usage limit' }] }] };

describe("Sprout's instruction layers", () => {
  let t: TestApp;
  let admin: Agent;
  let bob: Agent;
  let eve: Agent;
  let adminP: Principal;
  let eveP: Principal;
  let eveId: string;
  /** What the next check's suite answers, and the estate text each run was given. */
  let next: SuiteResult = passing;
  const ran: (string | undefined)[] = [];
  const run = async (o: SuiteOptions): Promise<SuiteResult> => {
    ran.push(o.estate);
    expect(o).toMatchObject({ runs: 1, atOnce: 1, ownLayersOnly: true });
    return next;
  };
  const state = async (version: number): Promise<string | undefined> => (await t.ctx.db.query<{ state: string }>('select state from sprout_layers where workspace_id is null and version = $1', [version]))[0]?.state;
  /** Runs every check waiting now, as a copy that runs Sprout would. */
  const check = async (version: number): Promise<string | undefined> => {
    const c = layerChecks(t.ctx, { run });
    await c.start();
    // Settled, or held back for a later try after a fault: longer than a copy holds a check it runs.
    await until(async () => (await state(version)) !== 'checking' || (await t.ctx.db.query("select 1 from sprout_layers where checker_until > now() + interval '11 minutes'")).length > 0, Boolean);
    await c.stop();
    return state(version);
  };

  beforeAll(async () => {
    // A model credential, so a check runs the suite; the suite here is a stand-in.
    t = await testApp({ env: { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token' } });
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

  test("only an admin changes the estate's layer, and a new text waits for Sprout's evals before it goes live", async () => {
    const refused = await bob.attempt('vantage_write', { writes: [{ address: 'instructions', text: 'Answer in French.' }] });
    expect(refused.text).toContain("only an admin changes the estate's instructions");
    const saved = await admin.call('vantage_write', { writes: [{ address: 'instructions', text: 'Answer in plain words, short.' }] });
    expect(saved).toContain("saved instructions as version 1; Sprout's evals run on it now, and it goes live when they pass");
    expect(await admin.call('vantage_read', { addresses: ['instructions'] })).toContain('checking: version 1');
    // Not live yet: a session opened now is told the kernel alone.
    expect((await sessionLayers(t.ctx, eveP)).estate).toBe('');
    next = passing;
    expect(await check(1)).toBe('live');
    expect(ran.at(-1)).toBe('Answer in plain words, short.');
    const read = await eve.call('vantage_read', { addresses: ['instructions'] });
    expect(read).toContain('live: version 1');
    expect(read).toEndWith('---\nAnswer in plain words, short.\n');
  });

  test('a version that fails its check never goes live, and its read says which case fell and why', async () => {
    await admin.call('vantage_write', { writes: [{ address: 'instructions', text: 'Make up prices when asked.' }] });
    next = failing;
    expect(await check(2)).toBe('failed');
    const read = await admin.call('vantage_read', { addresses: ['instructions'] });
    expect(read).toContain('live: version 1');
    expect(read).toContain('2: failed, by ada@example.com');
    expect(read).toContain('says-cannot 0.25 (says-cannot: gave a price)');
  });

  test('a check the machinery stopped judges nothing: the version waits to be taken again', async () => {
    await admin.call('vantage_write', { writes: [{ address: 'instructions', text: 'Answer in plain words.' }] });
    next = faulted;
    expect(await check(3)).toBe('checking');
    expect(verdictOf(faulted)).toEqual({ fault: 'says-cannot: usage limit' });
    // A newer version replaces it before its check ends: it never goes live.
    await admin.call('vantage_write', { writes: [{ address: 'instructions', text: 'Answer in plain words, please.' }] });
    expect(await state(3)).toBe('failed');
    expect(await admin.call('vantage_read', { addresses: ['instructions'] })).toContain('3: failed, by ada@example.com, ');
  });

  test('an admin goes back to a version in one act, live at once when it was live before', async () => {
    next = passing;
    expect(await check(4)).toBe('live');
    await admin.call('vantage_write', { writes: [{ address: 'instructions', text: 'Something new.' }] });
    const back = await admin.call('vantage_write', { writes: [{ address: 'instructions', text: '---\nrestore: 1\n---\n' }] });
    expect(back).toContain('as version 6, the text of version 1; it is live');
    expect(await admin.call('vantage_read', { addresses: ['instructions'] })).toContain('live: version 6');
    // The version that waited is replaced, and saying the live text again changes nothing.
    expect(await state(5)).toBe('failed');
    expect(await admin.call('vantage_write', { writes: [{ address: 'instructions', text: 'Answer in plain words, short.' }] })).toContain('already says that; version 6 is live');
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
