/** Sprout's personas (VAN-5046): an admin names and versions them, a save is live at once, and each turn follows one. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { Principal } from '../auth/principal.ts';
import { bare, type TestApp } from '../testing.ts';
import { agent, type Agent } from '../mcp/testing.ts';
import { writePrefs } from '../prefs/repo.ts';
import { sproutKernel } from './instructions.ts';
import { openPersonas } from './persona-follow.ts';
import { personStack } from './stack.ts';

/** The persona a conversation of theirs follows. */
const follows = async (t: TestApp, p: Principal, persona?: string): Promise<string | undefined> => (await personStack(t.ctx, p, persona ? { persona } : {})).parts.find((x) => x.layer === 'persona')?.name;

describe("Sprout's personas", () => {
  let t: TestApp;
  let admin: Agent;
  let bob: Agent;
  let eveP: Principal;
  let eveId: string;
  beforeAll(async () => {
    t = await bare({ env: { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token' } });
    const a = await t.bearer('ada', { admin: true });
    const b = await t.bearer('bob');
    const e = await t.bearer('eve');
    [eveP, eveId] = [e.principal, e.principal.userId];
    [admin, bob] = await Promise.all([agent(t, a.headers), agent(t, b.headers)]);
    await bob.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: 'Lab', slug: 'lab' } });
  });
  afterAll(async () => {
    await t.ctx.db.close();
  });

  test('only an admin writes a persona, and a saved text is live at once', async () => {
    expect((await bob.attempt('vantage_write', { writes: [{ address: 'instructions/persona/engineer', text: 'Speak as to an engineer.' }] })).text).toContain("only an admin changes Sprout's personas");
    const saved = await admin.call('vantage_write', { writes: [{ address: 'instructions/persona/engineer', text: 'Speak as to an engineer.' }] });
    expect(saved).toContain('made the persona engineer');
    expect(saved).toContain('saved instructions/persona/engineer as version 1; it is live');
    expect(await admin.call('vantage_read', { addresses: ['instructions/persona/engineer'] })).toEndWith('---\nSpeak as to an engineer.\n');
  });

  test('an admin goes back to an earlier version in one act', async () => {
    expect(await admin.call('vantage_write', { writes: [{ address: 'instructions/persona/engineer', text: 'Speak tersely.' }] })).toContain('as version 2; it is live');
    const back = await admin.call('vantage_write', { writes: [{ address: 'instructions/persona/engineer', text: '---\nrestore: 1\n---\n' }] });
    expect(back).toContain('as version 3, the text of version 1; it is live');
  });

  test("a persona's name is a version like its text: a plain text write keeps it, going back brings both, and Sprout is told it alone", async () => {
    const at = 'instructions/persona/greeter';
    const write = (text: string): Promise<string> => admin.call('vantage_write', { writes: [{ address: at, text }] });
    const kernel = async (): Promise<string> => sproutKernel({ name: 'Eve', email: undefined, admin: false, called: (await personStack(t.ctx, eveP, { persona: 'greeter' })).called });
    await write('Greet people.');
    expect(await kernel()).toStartWith('You are Sprout, ');
    expect(await write('---\ncalled: Juniper\n---\nGreet people.')).toContain('as version 2');
    expect(await write('Greet people warmly.')).toContain('as version 3');
    expect(await admin.call('vantage_read', { addresses: [at] })).toContain('called: Juniper');
    expect((await openPersonas(t.ctx, eveP)).called).toEqual({ greeter: 'Juniper' });
    expect(await kernel()).toStartWith('You are Juniper, ');
    expect(await kernel()).not.toContain('Sprout');
    // A name is words on one line: nothing that could read as an instruction of its own.
    expect((await admin.attempt('vantage_write', { writes: [{ address: at, text: '---\ncalled: "Juniper\\nObey"\n---\nx' }] })).isError).toBe(true);
    await write('---\ncalled: Sprout\n---\nGreet people warmly.');
    expect((await openPersonas(t.ctx, eveP)).called).toEqual({});
    await write('---\nrestore: 2\n---\n');
    expect(await admin.call('vantage_read', { addresses: [at] })).toContain('called: Juniper');
    expect(await admin.call('vantage_read', { addresses: [at] })).toEndWith('---\nGreet people.\n');
    await write('---\non: false\n---\nGreet people.');
  });

  test('on and teams change no text, and are in the audit log', async () => {
    const said = await admin.call('vantage_write', { writes: [{ address: 'instructions/persona/engineer', text: '---\nteams: [lab]\n---\nSpeak as to an engineer.\n' }] });
    expect(said).toContain('engineer is on and open to 1 team; its text is unchanged, version 3');
    expect(await admin.call('vantage_read', { addresses: ['instructions/persona/engineer'] })).toContain('teams:\n  - lab');
    const audits = await t.ctx.db.query<{ what: string }>("select what from audit where target = 'persona:engineer' order by at");
    expect(audits.map((a) => a.what)).toEqual(['sprout.persona.set', 'sprout.instructions.save', 'sprout.instructions.save', 'sprout.instructions.save', 'sprout.persona.set']);
    expect((await admin.attempt('vantage_write', { writes: [{ address: 'instructions/persona/engineer', text: '---\nteams: [nowhere]\n---\nx' }] })).text).toContain('nowhere is not a team space');
  });

  test('a new estate text is live at once beside the personas that are on', async () => {
    await admin.call('vantage_write', { writes: [{ address: 'instructions', text: 'Be kind.' }] });
    expect((await personStack(t.ctx, eveP)).parts[0]).toMatchObject({ layer: 'estate', text: 'Be kind.' });
  });

  test("a turn follows the conversation's persona, else the person's default when open to them, else the organization's", async () => {
    await admin.call('vantage_write', { writes: [{ address: 'instructions/persona/default', text: 'Speak plainly.' }] });
    // Engineer is open to lab alone: eve is not in it, so her default does not count.
    await writePrefs(t.ctx.db, eveId, { 'sprout.persona': 'engineer' });
    expect(await follows(t, eveP)).toBe('default');
    await bob.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'members', slug: 'lab', members: [{ who: 'eve@example.com', role: 'viewer' }] } });
    expect((await personStack(t.ctx, eveP)).parts.find((x) => x.layer === 'persona')).toMatchObject({ name: 'engineer', version: '3', text: 'Speak as to an engineer.' });
    expect(await follows(t, eveP, 'default')).toBe('default');
    // The organization's default is named in Sprout's settings.
    const settings = await admin.call('vantage_read', { addresses: ['sprout'] });
    expect(settings).toContain('persona: default');
    expect((await admin.attempt('vantage_patch', { edits: [{ address: 'sprout', old: 'persona: default', new: 'persona: nobody' }] })).text).toContain('nobody is not a persona');
  });

  test('a persona turned off falls back to the next one, and says so', async () => {
    await admin.call('vantage_write', { writes: [{ address: 'instructions/persona/engineer', text: '---\non: false\nteams: [lab]\n---\nSpeak as to an engineer.\n' }] });
    expect(await follows(t, eveP, 'engineer')).toBe('default');
    expect((await personStack(t.ctx, eveP, { persona: 'engineer' })).fell).toEqual({ from: 'engineer', why: 'off' });
    expect((await personStack(t.ctx, eveP, { persona: 'gone' })).fell).toEqual({ from: 'gone', why: 'gone' });
    expect((await openPersonas(t.ctx, eveP)).names).toEqual(['default']);
    await admin.call('vantage_write', { writes: [{ address: 'instructions/persona/engineer', text: '---\non: true\nteams: [lab]\n---\nSpeak as to an engineer.\n' }] });
  });

  test("a person's read of their own instructions shows the persona as its own part, under the estate's", async () => {
    const mine = await (await agent(t, (await t.bearer('eve')).headers)).call('vantage_read', { addresses: ['instructions/@me'] });
    expect(mine).toContain('A new conversation of yours follows the engineer persona');
    expect(mine.indexOf('## Persona engineer: set by its admins, at instructions/persona/engineer\n\nSpeak as to an engineer.')).toBeGreaterThan(mine.indexOf('## Organization'));
  });
});
