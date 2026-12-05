/** A scope hands a topic to an owning team, and that team's lines on the topic reach from the scope that handed it (VAN-3075). */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { stringify } from 'yaml';
import { pageModel, testApp, type TestApp } from '../testing.ts';
import { agent, type Agent } from '../mcp/testing.ts';
import { lineHomes } from '../scopes/topics.ts';
import type { Scope } from '../scopes/repo.ts';

const TREE = `source: hub
scopes:
  - id: acme
    name: Acme
    kind: organization
    steward: dee@example.com
    topics:
      platform: { owner: platform, steward: pam@example.com }
      security: { workspace: sec }
  - id: platform
    name: Platform
    kind: department
    parent: acme
    steward: pat@example.com
  - id: payments
    name: Payments
    kind: department
    parent: acme
    steward: bob@example.com
  - id: checkout
    name: Checkout
    kind: team
    parent: payments
workspaces:
  plat: platform
  pay: payments
  chk: checkout
  sec: payments
`;

function record(title: string, header: Record<string, unknown>, category = 2): string {
  return `---\n${stringify({ title, status: 'accepted', category, decided: '2026-11-01', deciders: ['maintainers@example.com'], ...header }, { lineWidth: 0 })}---\n\n## Context\n\nWhy it was needed.\n\n## Decision\n\nWhat was decided.\n\n## Consequences\n\nWhat follows.\n`;
}

const line = (text: string, topic?: string) => ({ position: { line: text, binding: 'must', binds: ['systems'], ...(topic ? { topic } : {}) } });

describe('topics a scope hands out', () => {
  let t: TestApp;
  let admin: Agent;
  let headers: Record<string, string>;
  const read = (address: string): Promise<string> => admin.call('vantage_read', { addresses: [address] });

  beforeAll(async () => {
    t = await testApp();
    headers = (await t.bearer('ada', { admin: true })).headers;
    admin = await agent(t, headers);
    for (const [name, prefix] of [['Plat', 'PLAT'], ['Pay', 'PAY'], ['Chk', 'CHK'], ['Sec', 'SEC']] as const) {
      await admin.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name } });
      await admin.call('vantage_tool', { tool: 'vantage_registries', arguments: { action: 'create', workspace: name.toLowerCase(), prefix, name: `${name} decisions` } });
    }
    await admin.call('vantage_write', { writes: [{ address: 'scopes', text: TREE }] });
    await admin.call('vantage_write', {
      writes: [
        { address: 'PLAT', text: record('Deploy through the pipeline', line('Every workload deploys through the release pipeline.', 'platform'), 1) },
        { address: 'PLAT', text: record('Plan in cycles', line('The platform team plans in two week cycles.')) },
        { address: 'SEC', text: record('Scan every image', line('Every image is scanned before it runs.', 'security')) },
      ],
    });
  }, 30_000);
  afterAll(async () => {
    await t.ctx.db.close();
  });

  test('the tree states each scope topics, and the outlines say who holds which topic where', async () => {
    const tree = await read('scopes');
    expect(tree).toContain('topics:\n      platform:\n        owner: platform\n        steward: pam@example.com\n      security:\n        workspace: sec');
    const outline = await admin.call('vantage_outline', { address: 'scopes' });
    expect(outline).toContain('hands out topics platform to scope platform (steward pam@example.com), security to workspace sec (steward dee@example.com)');
    expect(await admin.call('vantage_outline', { address: 'plat' })).toContain('holds topics: platform at acme (steward pam@example.com)');
    expect(await admin.call('vantage_outline', { address: 'scopes/acme' })).toContain('hands out topics: platform to scope platform');
  });

  test('a topic line reaches from the scope that handed it, and every scope below carries it', async () => {
    const acme = await read('standard/acme');
    expect(acme).toContain('PLAT-1001, own, by topic platform, handed by acme to plat');
    expect(acme).toContain('SEC-2001, own, by topic security, handed by acme to sec');
    const checkout = await read('standard/checkout');
    expect(checkout).toContain('PLAT-1001, from payments < acme, by topic platform, handed by acme to plat');
    expect(checkout).toContain('SEC-2001');
    // The team's own practice stays on its own scope.
    expect(acme).not.toContain('PLAT-2001');
    expect(checkout).not.toContain('PLAT-2001');
    expect(await read('standard/platform')).toContain('PLAT-2001, own');
  });

  test('the standard page sets a handed line apart and names the space that set it, not the scope that handed the topic', async () => {
    const view = (await pageModel(t, '/w/chk/standard', headers, 'standard')).view;
    expect(view.bands[0]).toMatchObject({ title: 'Platform rules, set by Plat', note: 'Plat sets the platform rules. They apply to everyone.' });
    const marks = view.bands.flatMap((b) => b.areas.flatMap((a) => a.lines.flatMap((l) => l.marks)));
    expect(marks).toContainEqual({ text: 'Set by Plat', strong: true });
    expect(JSON.stringify(view)).not.toContain('From Acme');
    expect(view.sub).toContain('0 rules of its own, 1 set by Plat, 1 set by Sec');
    expect(view.filters.map((f) => f.href)).toContainEqual(expect.stringContaining('?from=set%3Aplat'));
    // On the setting space's own standard, the line says how far it reaches.
    const own = (await pageModel(t, '/w/plat/standard', headers, 'standard')).view;
    expect(own.areas.flatMap((a) => a.lines.flatMap((l) => l.marks))).toContainEqual({ pill: 'Applies to everyone in Acme', tone: '' });
  });

  test('the gate refuses a line on a topic its workspace does not hold', async () => {
    const pay = await admin.attempt('vantage_write', { writes: [{ address: 'PAY', text: record('Payments set the pipeline', line('Payments deploy by hand.', 'platform')) }] });
    expect(pay.text).toContain('position.topic platform: workspace pay holds that topic at no scope');
    expect(pay.text).toContain('acme hands it to scope platform');
    const none = await admin.attempt('vantage_write', { writes: [{ address: 'PLAT', text: record('Data rules', line('Every table has an owner.', 'data')) }] });
    expect(none.text).toContain('No scope hands it out.');
  });

  test('an exception on a topic line is the topic steward to grant', async () => {
    const asked = await admin.call('vantage_write', { writes: [{ address: 'exceptions', text: '---\nline: PLAT-1001\ncovers:\n  scope: checkout\nsafeguard: A person watches each hand deploy.\nends: 2099-12-31\n---\n\nThe old checkout host has no pipeline yet.\n' }] });
    expect(asked).toContain('for the steward of acme (pam@example.com) to grant');
  });

  test('a clash between topics goes to the delegating scope steward, and within one topic to its steward', async () => {
    const across = await admin.call('vantage_write', { writes: [{ address: 'conflicts', text: '---\nlines: [PLAT-1001, SEC-2001]\nscope: checkout\n---\n\nA scan blocks the pipeline.\n' }] });
    expect(across).toContain('for the steward of acme (dee@example.com)');
    await admin.call('vantage_write', { writes: [{ address: 'PLAT', text: record('Deploy on Fridays', line('Workloads deploy only on Fridays.', 'platform'), 1) }] });
    const within = await admin.call('vantage_write', { writes: [{ address: 'conflicts', text: '---\nlines: [PLAT-1001, PLAT-1002]\nscope: checkout\n---\n\nThe pipeline deploys every day.\n' }] });
    expect(within).toContain('for the steward of acme (pam@example.com)');
  });

  test('a space that holds two topics shows one band per topic, each by its name and when it applies', async () => {
    const tree = await read('scopes');
    await admin.call('vantage_write', { writes: [{ address: 'scopes', text: tree.slice(tree.indexOf('\n') + 1).replace('    topics:\n', '    topics:\n      ai:\n        owner: platform\n        name: AI\n        applies: when you use an AI tool at work\n') }] });
    await admin.call('vantage_write', { writes: [{ address: 'PLAT', text: record('One assistant', line('Everyone uses the assistant the platform team provides.', 'ai'), 1) }] });
    const view = (await pageModel(t, '/w/chk/standard', headers, 'standard')).view;
    expect(view.bands.map((b) => b.title)).toEqual(['Platform rules, set by Plat', 'AI rules, set by Plat', 'Security rules, set by Sec']);
    const bands = view.bands.map((b) => JSON.stringify(b));
    expect(bands[1]).toContain('Plat sets the AI rules. They apply when you use an AI tool at work.');
    expect(bands[1]).toContain('PLAT-1003');
    expect(bands[1]).not.toContain('PLAT-1001');
    expect(bands[0]).toContain('PLAT-1001');
    expect(bands[0]).not.toContain('PLAT-1003');
  });

  test('a line whose topic is taken back stays on its workspace scope, and says why', async () => {
    const tree = await read('scopes');
    await admin.call('vantage_write', { writes: [{ address: 'scopes', text: tree.slice(tree.indexOf('\n') + 1).replace(/      platform:\n        owner: platform\n        steward: pam@example.com\n/, '') }] });
    expect(await read('standard/checkout')).toContain('- removed PLAT-1001');
    expect(await read('standard/platform')).toContain('PLAT-1001, own; names topic platform, which plat holds nowhere, so it stays on platform');
  });
});

describe('where a line reaches from', () => {
  const scope = (id: string, parent?: string, topics: Scope['topics'] = {}): Scope => ({ id, name: id, kind: 'team', ...(parent ? { parent } : {}), facets: [], profile: {}, topics });
  const tree = [scope('acme', undefined, { platform: { owner: 'pe' } }), scope('pe', 'acme'), scope('pe-net', 'pe'), scope('lab', undefined, { platform: { workspace: 'tools' } })];

  test('a grant to a scope reaches the workspaces of that scope and those below it', () => {
    expect(lineHomes('platform', { slug: 'net', scope: 'pe-net' }, tree)).toEqual({ homes: [{ scope: 'acme', topic: 'platform' }], own: false });
    expect(lineHomes('platform', { slug: 'other', scope: 'acme' }, tree).homes).toEqual([]);
  });

  test('a grant to a workspace reaches only it, and its own scope stays when it sits outside the grant', () => {
    expect(lineHomes('platform', { slug: 'tools', scope: 'pe' }, tree)).toEqual({ homes: [{ scope: 'acme', topic: 'platform' }, { scope: 'lab', topic: 'platform' }], own: false });
    expect(lineHomes('platform', { slug: 'tools', scope: null }, tree).own).toBe(true);
    expect(lineHomes(undefined, { slug: 'tools', scope: 'pe' }, tree)).toEqual({ homes: [], own: true });
  });
});
