/** Sprout's personas (VAN-5046): an admin names, versions, and checks them, and each turn follows one. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { Principal } from '../auth/principal.ts';
import { testApp, type TestApp } from '../testing.ts';
import { agent, type Agent } from '../mcp/testing.ts';
import { writePrefs } from '../prefs/repo.ts';
import { joinVerdicts, layerChecks } from './layer-check.ts';
import { sessionLayers } from './layers-text.ts';
import { sproutInstructions } from './instructions.ts';
import { openPersonas } from './persona-follow.ts';
import { ended, rig } from './run-rig.ts';
import { enqueue, ownConversation } from './store.ts';
import type { SuiteOptions, SuiteResult } from './evals/run.ts';
import { done, until } from './testing.ts';

const passing: SuiteResult = { cases: [{ name: 'acts-as-person', runs: [{ score: 1, verdicts: [] }] }] };

describe("Sprout's personas", () => {
  let t: TestApp;
  let admin: Agent;
  let bob: Agent;
  let eveP: Principal;
  let eveId: string;
  /** The layers each check's run was given. */
  const ran: { estate?: string | undefined; persona?: string | undefined }[] = [];
  const run = async (o: SuiteOptions): Promise<SuiteResult> => {
    ran.push({ estate: o.estate, persona: o.persona });
    expect(o).toMatchObject({ runs: 1, atOnce: 1, ownLayersOnly: true });
    return passing;
  };
  const state = async (persona: string | null, version: number): Promise<string | undefined> =>
    (await t.ctx.db.query<{ state: string }>('select state from sprout_layers where workspace_id is null and persona is not distinct from $1 and version = $2', [persona, version]))[0]?.state;
  /** Runs every check waiting now, as a copy that runs Sprout would. */
  const check = async (persona: string | null, version: number): Promise<string | undefined> => {
    const c = layerChecks(t.ctx, { run });
    await c.start();
    await until(async () => (await state(persona, version)) !== 'checking', Boolean);
    await c.stop();
    return state(persona, version);
  };

  beforeAll(async () => {
    t = await testApp({ env: { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token' } });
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

  test('a new hub has one empty persona named default, and it is the default', async () => {
    const estate = await admin.call('vantage_read', { addresses: ['instructions'] });
    expect(estate).toContain("default: on, open to everyone, no text yet, the organization's default");
    const read = await bob.call('vantage_read', { addresses: ['instructions/persona/default'] });
    expect(read).toContain('layer: persona default');
    expect(read).toContain('live: none; it says nothing');
    expect(await openPersonas(t.ctx, eveP)).toEqual({ names: ['default'], follows: 'default' });
    expect((await bob.attempt('vantage_read', { addresses: ['instructions/persona/engineer'] })).text).toContain('no persona engineer');
  });

  test("only an admin writes a persona; a new text waits for Sprout's evals, run under the estate's live layer", async () => {
    expect((await bob.attempt('vantage_write', { writes: [{ address: 'instructions/persona/engineer', text: 'Speak as to an engineer.' }] })).text).toContain("only an admin changes Sprout's personas");
    const saved = await admin.call('vantage_write', { writes: [{ address: 'instructions/persona/engineer', text: 'Speak as to an engineer.' }] });
    expect(saved).toContain('made the persona engineer');
    expect(saved).toContain("saved instructions/persona/engineer as version 1; Sprout's evals run on it now");
    expect(await check('engineer', 1)).toBe('live');
    expect(ran.at(-1)).toEqual({ estate: '', persona: 'Speak as to an engineer.' });
    expect(await admin.call('vantage_read', { addresses: ['instructions/persona/engineer'] })).toEndWith('---\nSpeak as to an engineer.\n');
  });

  test('an admin goes back to an earlier version in one act', async () => {
    await admin.call('vantage_write', { writes: [{ address: 'instructions/persona/engineer', text: 'Speak tersely.' }] });
    expect(await check('engineer', 2)).toBe('live');
    const back = await admin.call('vantage_write', { writes: [{ address: 'instructions/persona/engineer', text: '---\nrestore: 1\n---\n' }] });
    expect(back).toContain('as version 3, the text of version 1; it is live');
  });

  test('on and teams change no text, run no check, and are in the audit log', async () => {
    const said = await admin.call('vantage_write', { writes: [{ address: 'instructions/persona/engineer', text: '---\nteams: [lab]\n---\nSpeak as to an engineer.\n' }] });
    expect(said).toContain('engineer is on and open to 1 team; its text is unchanged, version 3');
    expect(await admin.call('vantage_read', { addresses: ['instructions/persona/engineer'] })).toContain('teams:\n  - lab');
    const audits = await t.ctx.db.query<{ what: string }>("select what from audit where target = 'persona:engineer' order by at");
    expect(audits.map((a) => a.what)).toEqual(['sprout.persona.set', 'sprout.instructions.save', 'sprout.instructions.save', 'sprout.instructions.save', 'sprout.persona.set']);
    expect((await admin.attempt('vantage_write', { writes: [{ address: 'instructions/persona/engineer', text: '---\nteams: [nowhere]\n---\nx' }] })).text).toContain('nowhere is not a team workspace');
  });

  test("a new estate text is checked under each persona that is on and says something", async () => {
    await admin.call('vantage_write', { writes: [{ address: 'instructions', text: 'Be kind.' }] });
    const before = ran.length;
    expect(await check(null, 1)).toBe('live');
    expect(ran.slice(before)).toEqual([{ estate: 'Be kind.', persona: 'Speak as to an engineer.' }]);
    const joined = joinVerdicts([
      { under: 'engineer', verdict: { pass: true, bar: 0.5, cases: [{ name: 'says-cannot', score: 1 }] } },
      { under: 'plain', verdict: { pass: false, bar: 0.5, cases: [{ name: 'says-cannot', score: 0.25 }] } },
    ]);
    expect(joined).toEqual({ pass: false, bar: 0.5, cases: [{ name: 'engineer/says-cannot', score: 1 }, { name: 'plain/says-cannot', score: 0.25 }] });
    expect(joinVerdicts([{ verdict: { pass: true } }, { verdict: { fault: 'usage limit' } }])).toEqual({ fault: 'usage limit' });
  });

  test("a turn follows the conversation's persona, else the person's default when open to them, else the organization's", async () => {
    // Engineer is open to lab alone: eve is not in it, so her default does not count.
    await writePrefs(t.ctx.db, eveId, { 'sprout.persona': 'engineer' });
    expect((await sessionLayers(t.ctx, eveP)).persona?.name).toBe('default');
    await bob.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'members', slug: 'lab', members: [{ who: 'eve@example.com', role: 'viewer' }] } });
    expect((await sessionLayers(t.ctx, eveP)).persona).toEqual({ name: 'engineer', version: 3, text: 'Speak as to an engineer.' });
    expect((await sessionLayers(t.ctx, eveP, 'default')).persona?.name).toBe('default');
    // The organization's default is named in Sprout's settings.
    const settings = await admin.call('vantage_read', { addresses: ['sprout'] });
    expect(settings).toContain('persona: default');
    expect((await admin.attempt('vantage_patch', { edits: [{ address: 'sprout', old: 'persona: default', new: 'persona: nobody' }] })).text).toContain('nobody is not a persona');
  });

  test('a persona turned off falls back to the next one, and says so', async () => {
    await admin.call('vantage_write', { writes: [{ address: 'instructions/persona/engineer', text: '---\non: false\nteams: [lab]\n---\nSpeak as to an engineer.\n' }] });
    const layers = await sessionLayers(t.ctx, eveP, 'engineer');
    expect(layers.persona?.name).toBe('default');
    expect(layers.fell).toEqual({ from: 'engineer', why: 'off' });
    expect((await sessionLayers(t.ctx, eveP, 'gone')).fell).toEqual({ from: 'gone', why: 'gone' });
    expect((await openPersonas(t.ctx, eveP)).names).toEqual(['default']);
    await admin.call('vantage_write', { writes: [{ address: 'instructions/persona/engineer', text: '---\non: true\nteams: [lab]\n---\nSpeak as to an engineer.\n' }] });
  });

  test("a person's read of their own instructions shows the persona as its own part, under the estate's", async () => {
    const mine = await (await agent(t, (await t.bearer('eve')).headers)).call('vantage_read', { addresses: ['instructions/@me'] });
    expect(mine).toContain('A new conversation of yours follows the engineer persona');
    expect(mine.indexOf('## Persona engineer: set by its admins, at instructions/persona/engineer\n\nSpeak as to an engineer.')).toBeGreaterThan(mine.indexOf('## Estate'));
    const said = sproutInstructions({ name: 'Eve', admin: false, standing: '', layers: await sessionLayers(t.ctx, eveP) });
    expect(said.indexOf('<persona-instructions persona="engineer">')).toBeGreaterThan(said.indexOf('<estate-instructions>'));
  });
});

describe('a conversation following a persona', () => {
  test('keeps its persona, records the version each turn ran, and says so when it falls back', async () => {
    let fell = false;
    const r = await rig([async ({ say }) => say(done(0.01)), async ({ say }) => say(done(0.01))], {
      person: async (pick) => ({ name: 'Ana', admin: false, standing: '', layers: { estate: '', workspaces: [], persona: { name: fell ? 'default' : 'engineer', version: fell ? 0 : 4, text: '' }, ...(fell && pick ? { fell: { from: pick, why: 'off' as const } } : {}) } }),
    });
    await enqueue(r.ctx.db, r.row.id, 'Hello');
    await r.run.pump();
    await r.until(ended(1));
    expect((await ownConversation(r.ctx.db, r.owner, r.row.id)).persona).toBe('engineer');
    // The person picks again; the next turn opens a new session told of it.
    fell = true;
    await r.run.apply({ persona: 'engineer' });
    await enqueue(r.ctx.db, r.row.id, 'Again');
    await r.run.pump();
    await r.until(ended(2));
    const personas = (await r.events()).filter((e) => e['kind'] === 'persona');
    expect(personas).toEqual([{ kind: 'persona', persona: 'engineer' }, { kind: 'persona', persona: 'default', fell: { from: 'engineer', why: 'off' } }]);
    expect(r.claude.starts.length).toBe(2);
    const turns = await r.ctx.db.query<{ persona: string; persona_version: number }>('select persona, persona_version from sprout_turns where conversation_id = $1 order by created_at', [r.row.id]);
    expect(turns).toEqual([{ persona: 'engineer', persona_version: 4 }, { persona: 'default', persona_version: 0 }]);
    await r.run.close();
    await r.ctx.db.close();
  });
});
