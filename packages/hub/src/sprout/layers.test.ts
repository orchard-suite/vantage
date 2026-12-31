/** Sprout's instructions in layers (VAN-5042 points 14 and 15): who changes each, that a save is live at once, and what a session is told. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { Principal } from '../auth/principal.ts';
import { bare, type TestApp } from '../testing.ts';
import { newWork, within } from '../load/work.ts';
import { agent, type Agent } from '../mcp/testing.ts';
import { writePrefs } from '../prefs/repo.ts';
import { sessionLayers } from './layers-text.ts';
import { pickModel } from './model-pick.ts';
import { personStack } from './stack.ts';

describe("Sprout's instruction layers", () => {
  let t: TestApp;
  let admin: Agent;
  let bob: Agent;
  let eve: Agent;
  let adminP: Principal;
  let eveP: Principal;
  let eveId: string;

  beforeAll(async () => {
    t = await bare();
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

  test("a space's owner changes its layer, live as it is saved; another author does not", async () => {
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
    expect(at('## Space shop: set by its owners, at instructions/shop\n\nCall orders jobs.')).toBeGreaterThan(at('## Estate'));
    expect(at('## You: your own, the sprout.instructions preference on your settings page\n\nCall me Eve.')).toBeGreaterThan(at('## Space shop'));
    expect((await eve.attempt('vantage_write', { writes: [{ address: 'instructions/@me', text: 'x' }] })).text).toContain('instructions/@me is read only');
  });

  test("every kind of layer holds a department's whole rules, and one past the room says so with the stack's limit", async () => {
    const rules = 'r'.repeat(16_000);
    await admin.call('vantage_write', { writes: [{ address: 'instructions/domain/masonry', text: rules }, { address: 'instructions/shop', text: rules }] });
    expect((await personStack(t.ctx, eveP, { space: 'shop' })).parts.find((x) => x.name === 'shop')?.text).toHaveLength(16_000);
    for (const address of ['instructions', 'instructions/domain/masonry', 'instructions/shop', 'instructions/persona/default']) {
      const no = await admin.attempt('vantage_write', { writes: [{ address, text: `${rules}r` }] });
      expect(no.text).toContain('at most 16000 characters; this one has 16001, so cut 1');
      expect(no.text).toContain('one stack of at most 44000');
    }
    await admin.call('vantage_write', { writes: [{ address: 'instructions/shop', text: 'Call orders jobs.' }] });
  });

  test("a person's stack is the estate's, then the space's, then their own, and never a space they may not read", async () => {
    const stack = await personStack(t.ctx, eveP, { space: 'shop' });
    expect(stack.parts.map((x) => `${x.layer} ${x.name}`)).toEqual(['estate estate', 'program shop', 'person standing']);
    expect(stack.text.indexOf('<estate-instructions')).toBeLessThan(stack.text.indexOf('<program-instructions name="shop"'));
    expect(stack.text.indexOf('<program-instructions')).toBeLessThan(stack.text.indexOf('<person-instructions name="standing"'));
    const cal = (await t.bearer('cal')).principal;
    expect((await personStack(t.ctx, cal, { space: 'shop' })).parts.map((x) => x.layer)).not.toContain('program');
    // Any part that moves moves the version a session records.
    await writePrefs(t.ctx.db, eveId, { 'sprout.instructions': 'Call me Eve, please.' });
    expect((await personStack(t.ctx, eveP, { space: 'shop' })).version).not.toBe(stack.version);
  });

  test("a stack for every space reads their layers in one statement, by slug, each with its version, and leaves out a space that says nothing", async () => {
    const dee = await t.bearer('dee');
    const hers = await agent(t, dee.headers);
    const counted = async () => {
      const work = newWork('GET /me/stack', 'people', 'dee', 'people');
      const stack = await within(work, () => personStack(t.ctx, dee.principal));
      return { trips: work.trips, spaces: stack.parts.filter((x) => x.layer === 'program').map((x) => `${x.name} ${x.version} ${x.text}`) };
    };
    const make = async (slug: string, ...texts: string[]): Promise<void> => {
      await hers.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: slug, slug } });
      for (const text of texts) await hers.call('vantage_write', { writes: [{ address: `instructions/${slug}`, text }] });
    };
    await make('yard', 'Yard one.', 'Yard two.');
    const few = await counted();
    await make('depot', 'Depot one.');
    await make('blank');
    await make('annex', 'Annex one.');
    const more = await counted();
    expect(more.spaces.filter((x) => !x.startsWith('shop '))).toEqual(['annex 1 Annex one.', 'depot 1 Depot one.', 'yard 2 Yard two.']);
    expect(more.trips).toBe(few.trips);
  });

  test("an admin's lock on a person's model beats their pick and their own default; unlocked, the pick wins, then theirs, then the admin's, then the hub's", async () => {
    const withPeople = (lock: boolean): string => `people:\n  - person: Eve@Example.com\n    model: admin-model\n    lock: ${lock}\n`;
    await admin.call('vantage_write', { writes: [{ address: 'sprout', text: withPeople(true) }] });
    await writePrefs(t.ctx.db, eveId, { 'sprout.model': 'own-model' });
    expect(await pickModel(t.ctx, eveP, { pick: 'picked' })).toEqual({ model: 'admin-model', locked: true });
    expect((await eve.attempt('vantage_write', { writes: [{ address: 'sprout', text: withPeople(false) }] })).text).toContain('only a System admin');
    await admin.call('vantage_write', { writes: [{ address: 'sprout', text: withPeople(false) }] });
    expect(await pickModel(t.ctx, eveP, { pick: 'picked' })).toEqual({ model: 'picked', locked: false });
    expect(await pickModel(t.ctx, eveP)).toEqual({ model: 'own-model', locked: false });
    await writePrefs(t.ctx.db, eveId, { 'sprout.model': '' });
    expect(await pickModel(t.ctx, eveP)).toEqual({ model: 'admin-model', locked: false });
    // Nobody named one for them: the hub's model, Opus until an admin sets another, and kept through a save.
    const cal = (await t.bearer('cal')).principal;
    expect(await pickModel(t.ctx, cal)).toEqual({ model: 'opus', locked: false });
    await admin.call('vantage_write', { writes: [{ address: 'sprout', text: `model: sonnet\n${withPeople(false)}` }] });
    expect(await pickModel(t.ctx, cal)).toEqual({ model: 'sonnet', locked: false });
    // A template its person picked keeps its own model; the one the estate seats everyone on takes the hub's.
    await admin.call('vantage_write', { writes: [{ address: 'sprout', text: `model: sonnet\nhosts:\n  shared: true\n  template: seat\n${withPeople(false)}` }] });
    expect(await pickModel(t.ctx, cal, { template: 'seat' })).toEqual({ model: 'sonnet', locked: false });
    expect(await pickModel(t.ctx, cal, { template: 'tuned-job' })).toEqual({ model: '', locked: false });
  });
});
