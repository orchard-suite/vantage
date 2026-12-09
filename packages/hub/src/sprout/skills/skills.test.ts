/** Sprout's skills (VAN-5042 point 16): read from the marketplace, written by the estate and its workspaces, kept per conversation, and counted. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Principal } from '../../auth/principal.ts';
import { fakeFetch, testApp, type TestApp } from '../../testing.ts';
import { agent, type Agent } from '../../mcp/testing.ts';
import { createConversation } from '../store.ts';
import { until } from '../testing.ts';
import { syncMarketplace } from './marketplace.ts';
import { conversationSkills, skillsNote, writePlugins } from './session.ts';
import { noteSkillUse } from './uses.ts';
import { chiefOfStaff } from './chief.ts';
import { CHIEF_OF_STAFF } from '../instructions.ts';

const b64 = (text: string): { content: string } => ({ content: Buffer.from(text).toString('base64') });
const skill = (name: string, more = ''): string => `---\nname: ${name}\ndescription: Use it to ${name}.\n${more}---\n\nSteps for ${name}.\n`;
const MANIFEST = { plugins: [{ name: 'ops', source: './plugins/ops' }, { name: 'estate', source: './plugins/ops' }, { name: 'far', source: { source: 'url', url: 'https://gitlab.com/acme/far.git' } }] };
const tree = (deploySha: string) => ({
  tree: [
    { path: '.claude-plugin/marketplace.json', type: 'blob', sha: 'm1' },
    { path: 'plugins/ops/.mcp.json', type: 'blob', sha: 'x1' },
    { path: 'plugins/ops/hooks/hooks.json', type: 'blob', sha: 'x2' },
    { path: 'plugins/ops/skills/deploy/SKILL.md', type: 'blob', sha: deploySha },
    { path: 'plugins/ops/skills/deploy/notes.md', type: 'blob', sha: 'n1' },
    { path: 'plugins/ops/skills/deploy/run.sh', type: 'blob', sha: 'r1' },
    { path: 'plugins/ops/skills/rogue/SKILL.md', type: 'blob', sha: 'g1' },
    { path: 'plugins/ops/commands/standup.md', type: 'blob', sha: 'c1' },
  ],
});
const SETTINGS = 'skills:\n  marketplace:\n    forge: github\n    repository: acme/market\n    ref: main\n  workspaces: []\n';

describe("Sprout's skills", () => {
  let t: TestApp;
  let admin: Agent;
  let bob: Agent;
  let eve: Agent;
  let bobP: Principal;
  let eveP: Principal;
  const routes: { match: string; json: unknown }[] = [];
  const forge = fakeFetch(routes);
  const serve = (deploySha: string): void => {
    routes.splice(0, routes.length,
      { match: 'contents/.claude-plugin/marketplace.json', json: b64(JSON.stringify(MANIFEST)) },
      { match: '/git/trees/main', json: tree(deploySha) },
      { match: 'contents/plugins/ops/skills/deploy/SKILL.md', json: b64(skill('deploy')) },
      { match: 'contents/plugins/ops/skills/deploy/notes.md', json: b64('Ship on a weekday.') },
      { match: 'contents/plugins/ops/skills/rogue/SKILL.md', json: b64(skill('rogue', 'allowed-tools: [Bash]\n')) },
      { match: 'contents/plugins/ops/commands/standup.md', json: b64(skill('standup')) },
    );
  };
  const versions = async (ns: string, name: string): Promise<{ version: number; state: string }[]> => t.ctx.db.query('select version, state from sprout_skills where namespace = $1 and name = $2 order by version', [ns, name]);

  beforeAll(async () => {
    t = await testApp({ fetch: forge.fetch });
    const a = await t.bearer('ada', { admin: true });
    const b = await t.bearer('bob');
    const e = await t.bearer('eve');
    [bobP, eveP] = [b.principal, e.principal];
    [admin, bob, eve] = await Promise.all([agent(t, a.headers), agent(t, b.headers), agent(t, e.headers)]);
    await bob.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: 'Shop', slug: 'shop' } });
    await admin.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: 'Ops', slug: 'ops' } });
    serve('d1');
  });
  afterAll(async () => {
    await t.ctx.db.close();
  });

  test('only an admin sets where the skills come from', async () => {
    expect((await bob.attempt('vantage_write', { writes: [{ address: 'sprout', text: SETTINGS }] })).isError).toBe(true);
    expect(await admin.call('vantage_write', { writes: [{ address: 'sprout', text: SETTINGS }] })).toContain('the marketplace is read now');
    expect(await bob.call('vantage_read', { addresses: ['sprout'] })).toContain('repository: acme/market');
  });

  test('a read takes skills and commands, and never a tool server, a hook, or a skill that asks for a tool', async () => {
    const sync = await syncMarketplace(t.ctx, bobP.orgId);
    expect(sync).toMatchObject({ plugins: 1, skills: 3 });
    expect(sync?.notes?.join('\n')).toContain("plugin estate: estate is the name of the estate's own skills");
    expect(sync?.notes?.join('\n')).toContain('plugin far: its source is not on github.com');
    expect(sync?.notes?.join('\n')).toContain('ops:rogue is not loaded: a skill adds no tool and no power');
    const rows = await t.ctx.db.query<{ name: string; kind: string; files: Record<string, string>; scripts: string[]; refused: string | null }>("select name, kind, files, scripts, refused from sprout_skills where namespace = 'ops' order by name");
    expect(rows.map((r) => [r.name, r.kind])).toEqual([['deploy', 'skill'], ['rogue', 'skill'], ['standup', 'command']]);
    const deploy = rows[0]!;
    expect(Object.keys(deploy.files).sort()).toEqual(['SKILL.md', 'notes.md']);
    expect(deploy.scripts).toEqual(['run.sh']);
    expect(rows[1]!.files).toEqual({});
    expect(forge.calls.some((c) => c.url.includes('.mcp.json') || c.url.includes('hooks.json') || c.url.includes('run.sh'))).toBe(false);
    const catalog = await bob.call('vantage_read', { addresses: ['skills'] });
    expect(catalog).toContain('name: ops:deploy');
    expect(catalog).toContain('scripts: "run.sh: they run only');
    expect(catalog).toContain('not loaded: a skill adds no tool');
  });

  test('a read that finds nothing new reads no file again and saves no version; a changed skill gets a new one', async () => {
    const before = forge.calls.length;
    await syncMarketplace(t.ctx, bobP.orgId);
    expect(forge.calls.slice(before).map((c) => new URL(c.url).pathname).filter((p) => p.includes('/skills/'))).toEqual([]);
    expect(await versions('ops', 'deploy')).toEqual([{ version: 1, state: 'live' }]);
    serve('d2');
    await syncMarketplace(t.ctx, bobP.orgId);
    expect(await versions('ops', 'deploy')).toEqual([{ version: 1, state: 'past' }, { version: 2, state: 'live' }]);
  });

  test("the estate's skills are an admin's, and a skill that asks for a power is refused", async () => {
    const tone = { address: 'skills/estate/tone', text: skill('tone') };
    expect((await bob.attempt('vantage_write', { writes: [tone] })).text).toContain("only an admin writes the estate's own skills");
    expect(await admin.call('vantage_write', { writes: [tone] })).toContain('saved skills/estate/tone as version 1');
    expect((await admin.attempt('vantage_write', { writes: [{ address: 'skills/estate/tone', text: skill('tone', 'hooks: { Stop: [] }\n') }] })).text).toContain('is refused');
    expect((await admin.attempt('vantage_write', { writes: [{ address: 'skills/estate/bare', text: 'No header.' }] })).text).toContain('needs a description');
    expect((await admin.attempt('vantage_write', { writes: [{ address: 'skills/ops/deploy', text: skill('deploy') }] })).text).toContain('is a marketplace plugin');
  });

  test("a workspace writes skills once an admin turns them on, its owner only, and never under a marketplace plugin's name", async () => {
    const mine = { address: 'skills/shop/greet', text: skill('greet') };
    expect((await bob.attempt('vantage_write', { writes: [mine] })).text).toContain('shop does not write skills');
    expect((await admin.attempt('vantage_write', { writes: [{ address: 'sprout', text: SETTINGS.replace('workspaces: []', 'workspaces: [ops]') }] })).text).toContain('ops cannot write skills: the marketplace plugin ops has skills under that name');
    await admin.call('vantage_write', { writes: [{ address: 'sprout', text: SETTINGS.replace('workspaces: []', 'workspaces: [shop]') }] });
    expect((await eve.attempt('vantage_write', { writes: [mine] })).isError).toBe(true);
    expect(await bob.call('vantage_write', { writes: [mine] })).toContain('for a member of shop');
    expect(await bob.call('vantage_read', { addresses: ['skills/shop/greet'] })).toContain('Steps for greet.');
    expect(await eve.call('vantage_read', { addresses: ['skills'] })).not.toContain('shop:greet');
  });

  test('a conversation keeps the versions it began with, and loads a workspace skill only for its members', async () => {
    const conv = await createConversation(t.ctx.db, { orgId: bobP.orgId, userId: bobP.userId }, 'claude-test');
    const first = await conversationSkills(t.ctx, bobP, conv.id);
    expect(first.map((s) => `${s.namespace}:${s.name}`).sort()).toEqual(['estate:tone', 'ops:deploy', 'ops:standup', 'shop:greet']);
    await bob.call('vantage_write', { writes: [{ address: 'skills/shop/greet', text: skill('greet').replace('Steps', 'New steps') }] });
    const again = await conversationSkills(t.ctx, bobP, conv.id);
    expect(again.find((s) => s.name === 'greet')?.files['SKILL.md']).toContain('Steps for greet.');
    const fresh = await createConversation(t.ctx.db, { orgId: bobP.orgId, userId: bobP.userId }, 'claude-test');
    expect((await conversationSkills(t.ctx, bobP, fresh.id)).find((s) => s.name === 'greet')?.files['SKILL.md']).toContain('New steps');
    const eves = await createConversation(t.ctx.db, { orgId: eveP.orgId, userId: eveP.userId }, 'claude-test');
    expect((await conversationSkills(t.ctx, eveP, eves.id)).some((s) => s.namespace === 'shop')).toBe(false);
  });

  test("the skill an admin names fills the chief of staff slot; with none, Vantage's own does", async () => {
    const before = await createConversation(t.ctx.db, { orgId: bobP.orgId, userId: bobP.userId }, 'claude-test');
    expect(await chiefOfStaff(t.ctx, bobP, before.id)).toBe(CHIEF_OF_STAFF);
    const withChief = (chief: string): string => SETTINGS.replace('workspaces: []', `workspaces: [shop]\n  chief: ${chief}`);
    expect((await admin.attempt('vantage_write', { writes: [{ address: 'sprout', text: withChief('shop:greet') }] })).text).toContain('is not a skill every conversation loads');
    await admin.call('vantage_write', { writes: [{ address: 'sprout', text: withChief('estate:tone') }] });
    const after = await createConversation(t.ctx.db, { orgId: eveP.orgId, userId: eveP.userId }, 'claude-test');
    expect(await chiefOfStaff(t.ctx, eveP, after.id)).toBe('Steps for tone.');
    await admin.call('vantage_write', { writes: [{ address: 'sprout', text: SETTINGS.replace('workspaces: []', 'workspaces: [shop]') }] });
  });

  test('a session gets its skills as plugins with no tool server, and is told which scripts it cannot run', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sprout-plugins-'));
    try {
      const plugins = await writePlugins(dir, [
        { id: 'a', namespace: 'ops', kind: 'skill', name: 'deploy', files: { 'SKILL.md': skill('deploy'), '../../escape.md': 'out' }, scripts: ['run.sh'] },
        { id: 'b', namespace: 'ops', kind: 'command', name: 'standup', files: { 'standup.md': skill('standup') }, scripts: [] },
      ]);
      expect(plugins).toEqual([{ type: 'local', path: join(dir, 'ops'), skipMcpDiscovery: true }]);
      expect(JSON.parse(await readFile(join(dir, 'ops', '.claude-plugin', 'plugin.json'), 'utf8'))).toMatchObject({ name: 'ops' });
      expect(await readFile(join(dir, 'ops', 'skills', 'deploy', 'SKILL.md'), 'utf8')).toContain('Steps for deploy.');
      expect(await readFile(join(dir, 'ops', 'commands', 'standup.md'), 'utf8')).toContain('Steps for standup.');
      expect((await readdir(dir)).sort()).toEqual(['ops']);
      expect(skillsNote([{ id: 'a', namespace: 'ops', kind: 'skill', name: 'deploy', files: {}, scripts: ['run.sh'] }])).toContain('ops:deploy');
      expect(skillsNote([])).toBeUndefined();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("a skill a turn calls is counted against the conversation's version", async () => {
    const conv = await createConversation(t.ctx.db, { orgId: bobP.orgId, userId: bobP.userId }, 'claude-test');
    const loaded = await conversationSkills(t.ctx, bobP, conv.id);
    noteSkillUse(t.ctx, conv, { kind: 'tool.started', turn: 't1', call: 'c1', name: 'Skill', input: { skill: 'shop:greet' } });
    const [use] = await until(() => t.ctx.db.query<{ skill_id: string | null }>('select skill_id from sprout_skill_uses where conversation_id = $1', [conv.id]), (r) => r.length > 0);
    expect(use?.skill_id).toBe(loaded.find((s) => s.name === 'greet')?.id ?? null);
    expect(await bob.call('vantage_read', { addresses: ['skills'] })).toMatch(/name: shop:greet\n(?:.*\n)*?\s+uses, 30 days: 1/);
  });
});
