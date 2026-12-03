/** A record has authors and an owner, its scope's authority, and climbs the scope tree with the new owner's approval (VAN-3073). */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { stringify } from 'yaml';
import { testApp, type TestApp } from '../testing.ts';
import { agent, type Agent } from '../mcp/testing.ts';
import type { Principal } from '../auth/principal.ts';
import { mine } from '../tracking/mine.ts';
import { readDecision } from './read.ts';
import { ruleDecision } from './rule.ts';
import { ensureUser } from '../auth/identity.ts';
import { DEFAULT_ORG } from '../auth/authenticate.ts';
import { silentLogger } from '../log.ts';
import { grant } from './test-kit.ts';

const TREE = `source: hub
scopes:
  - id: acme
    name: Acme
    kind: organization
    steward: person:dee@example.com
  - id: applied
    name: Applied
    kind: department
    parent: acme
    steward: person:carol@example.com
  - id: platform
    name: Platform
    kind: team
    parent: applied
    steward: bob@example.com
  - id: guild
    name: Guild
    kind: organization
  - id: shop
    name: Shop
    kind: program
    parent: platform
    steward: platform
workspaces:
  plat: platform
  app: applied
  shop: shop
  guild: guild
`;

function record(title: string, header: Record<string, unknown> = {}): string {
  return `---\n${stringify({ title, status: 'proposed', category: 2, decided: '2026-11-30', ...header }, { lineWidth: 0 })}---\n\n## Context\n\nWhy it was needed.\n\n## Decision\n\nWhat was decided.\n\n## Consequences\n\nWhat follows.\n`;
}

const refIn = (answer: string): string => /([A-Z]+-\d{4})/.exec(answer)![1]!;

describe('a record has an author and an owner, and is promoted up the scope tree', () => {
  let t: TestApp;
  let ada: { headers: Record<string, string>; principal: Principal };
  let admin: Agent;
  let bob: { principal: Principal };
  const waitingOn = async (p: Principal): Promise<string[]> => (await mine(t.ctx, p)).waiting.records.rows.map((r) => r.ref);
  const write = async (prefix: string, text: string): Promise<string> => refIn(await admin.call('vantage_write', { writes: [{ address: prefix, text }] }));
  const move = (args: Record<string, unknown>): Promise<string> => admin.call('vantage_tool', { tool: 'vantage_decision_move', arguments: args });

  beforeAll(async () => {
    t = await testApp();
    ada = await t.bearer('ada', { admin: true });
    admin = await agent(t, ada.headers);
    bob = await t.bearer('bob');
    for (const [name, prefix] of [['Plat', 'PLAT'], ['App', 'APP'], ['Shop', 'SHOP'], ['Guild', 'GLD']] as const) {
      await admin.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name } });
      await admin.call('vantage_tool', { tool: 'vantage_registries', arguments: { action: 'create', workspace: name.toLowerCase(), prefix, name: `${name} decisions` } });
    }
    await admin.call('vantage_write', { writes: [{ address: 'scopes', text: TREE }] });
  }, 30_000);
  afterAll(async () => {
    await t.ctx.db.close();
  });

  test("a new record names its writer as author and its scope's steward as owner, and waits on the owner alone", async () => {
    const ref = await write('PLAT', record('Builds run on one runner'));
    const d = await readDecision(t.ctx, ada.principal, ref);
    expect(d.authors).toEqual(['ada@example.com']);
    expect(d.owner).toBe('bob@example.com');
    expect(await waitingOn(bob.principal)).toContain(ref);
    // The workspace's owner wrote it and does not own it, so it never waits on them.
    expect(await waitingOn(ada.principal)).not.toContain(ref);
    const text = await admin.call('vantage_read', { addresses: [ref] });
    expect(text).toContain('owner: bob@example.com');
    expect(text).toContain('authors:\n  - ada@example.com');
    expect(await admin.call('vantage_outline', { address: ref })).toContain('owner bob@example.com; written by ada@example.com');
    // A program whose steward is a team scope is owned by that team's steward.
    expect((await readDecision(t.ctx, ada.principal, await write('SHOP', record('Orders keep one schema')))).owner).toBe('bob@example.com');
  });

  test('a record shows a person by the address their account goes by, whichever alias named them', async () => {
    await ensureUser(t.ctx.db, silentLogger, DEFAULT_ORG, { subject: 'eve-subject', email: 'eve@example.com', addresses: ['eve@example.com', 'Eve@mail.example'] });
    const ref = await write('PLAT', record('Tickets close themselves after a month', { authors: ['Eve@mail.example', 'eve@example.com'], owner: 'eve@mail.example' }));
    const d = await readDecision(t.ctx, ada.principal, ref);
    expect(d.authors).toEqual(['eve@example.com']);
    expect(d.owner).toBe('eve@example.com');
  });

  test('an owner who has not signed in holds the record, and nobody rules in their place', async () => {
    const ref = await write('APP', record('Laptops encrypt their disks'));
    expect((await readDecision(t.ctx, ada.principal, ref)).owner).toBe('carol@example.com');
    expect(await waitingOn(ada.principal)).not.toContain(ref);
    await expect(ruleDecision(t.ctx, ada.principal, ref, { accept: true })).rejects.toThrow(/waits on its owner, carol@example.com/);
    const carol = await t.bearer('carol');
    expect(await waitingOn(carol.principal)).toContain(ref);
    expect((await ruleDecision(t.ctx, carol.principal, ref, { accept: true })).accepted?.by).toBeTruthy();
  });

  test('a proposed record promoted to a higher scope moves at once, keeps its old citation, and waits on its new owner', async () => {
    const ref = await write('PLAT', record('Personal accounts never hold client work', { authors: ['bob@example.com'] }));
    expect(await move({ ref, registry: 'APP', dryRun: true })).toContain('Its owner would be carol@example.com');
    const moved = refIn((await move({ ref, registry: 'APP' })).replace(ref, ''));
    expect(moved).toMatch(/^APP-2\d{3}$/);
    const d = await readDecision(t.ctx, ada.principal, ref);
    expect(d.ref).toBe(moved);
    expect(d.aliases).toContain(ref);
    expect(d.status).toBe('proposed');
    expect(d.owner).toBe('carol@example.com');
    expect(d.authors).toEqual(['bob@example.com']);
    expect(await waitingOn(bob.principal)).not.toContain(moved);
    expect(await waitingOn((await t.bearer('carol')).principal)).toContain(moved);
  });

  test("an accepted record's promotion waits on the new owner: a decline leaves it, an accept moves it under their authority and its line binds from there down", async () => {
    const carol = await t.bearer('carol');
    const ref = await write('PLAT', record('Every service logs as JSON', { status: 'accepted', owner: 'ada@example.com', position: { line: 'Every service logs as JSON.', binding: 'must', binds: ['systems'] } }));
    expect(await admin.call('vantage_read', { addresses: ['standard/platform'] })).toContain('Every service logs as JSON.');

    expect(await move({ ref, registry: 'APP' })).toContain('waits on its new owner, carol@example.com');
    let d = await readDecision(t.ctx, ada.principal, ref);
    expect(d.ref).toBe(ref);
    expect(d.status).toBe('accepted');
    expect(d.promotion).toMatchObject({ to: 'APP', owner: 'carol@example.com' });
    expect(await admin.call('vantage_read', { addresses: [ref] })).toContain('promotion:\n  to: APP\n  owner: carol@example.com');
    expect(await waitingOn(carol.principal)).toContain(ref);
    expect((await mine(t.ctx, carol.principal)).waiting.records.rows.find((r) => r.ref === ref)?.promotion).toBe('APP');
    await expect(ruleDecision(t.ctx, ada.principal, ref, { accept: true })).rejects.toThrow(/waits on its owner, carol@example.com/);

    d = await ruleDecision(t.ctx, carol.principal, ref, { decline: 'Platform keeps this one' });
    expect(d.ref).toBe(ref);
    expect(d.promotion).toBeNull();
    expect(d.status).toBe('accepted');
    expect(await waitingOn(carol.principal)).not.toContain(ref);

    await move({ ref, registry: 'APP' });
    d = await ruleDecision(t.ctx, carol.principal, ref, { accept: true, note: 'Applied owns logging' });
    expect(d.ref).toMatch(/^APP-/);
    expect(d.aliases).toContain(ref);
    expect(d.status).toBe('accepted');
    expect(d.owner).toBe('carol@example.com');
    expect(d.promotion).toBeNull();
    expect(d.accepted?.by).toBe('carol');
    // Its line now comes from the department, and the team below inherits it.
    expect(await admin.call('vantage_read', { addresses: ['standard/applied'] })).toContain('Every service logs as JSON.');
    expect(await admin.call('vantage_read', { addresses: ['standard/platform'] })).toContain('Every service logs as JSON.');
    const history = (await t.json(`/api/v1/decisions/${d.ref}/history`, { headers: ada.headers })).body['revisions'] as { message: string }[];
    expect(history[0]!.message).toContain('accepted by its owner: Applied owns logging');
  });

  test('the new owner reads the record and rules on it from a workspace they cannot open, and an agent never rules', async () => {
    const carol = await t.bearer('carol');
    const ref = await write('PLAT', record('Backups are tested monthly', { status: 'accepted', owner: 'ada@example.com' }));
    await move({ ref, registry: 'APP' });
    const page = await t.app.request(`/w/plat/decisions/${ref}`, { headers: carol.headers });
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('asks to move to APP. Accept to make it apply to your whole area.');
    const agentFor: Principal = { ...carol.principal, agent: { id: 'a1', label: 'claude-code on laptop' }, surface: 'mcp' };
    await expect(ruleDecision(t.ctx, agentFor, ref, { accept: true })).rejects.toThrow(/stays with people/);
  });

  test('a record that marks inherited lines moves to another scope only once its map is clear', async () => {
    const line = await write('APP', record('Secrets live in the vault', { status: 'accepted', owner: 'ada@example.com', position: { line: 'Every secret lives in the vault.', binding: 'must', binds: ['systems'] } }));
    const edition = Number(/^edition: (\d+)$/m.exec(await admin.call('vantage_read', { addresses: ['standard/platform'] }))?.[1]);
    const ref = await write('PLAT', record('Build secrets come from the vault', { inherits: [{ line, stance: 'builds', edition: `platform@${edition}` }] }));
    await expect(move({ ref, registry: 'APP' })).rejects.toThrow(/take them off \(inherits: \[\]\)/);
    expect((await readDecision(t.ctx, ada.principal, ref)).ref).toBe(ref);
  });

  test('an admin rules for an owner who cannot, only when they say so, and the history says an admin did', async () => {
    const ref = await write('APP', record('Visitors sign in at the desk', { owner: 'zed@example.com' }));
    await expect(ruleDecision(t.ctx, ada.principal, ref, { accept: true })).rejects.toThrow(/as an admin you may rule for them with forOwner: true/);
    // forOwner is an admin's: anyone else is refused, here before they can even open it, told only that it exists (VAN-3045).
    await expect(ruleDecision(t.ctx, bob.principal, ref, { accept: true, forOwner: true })).rejects.toThrow(/exists in App/);
    const page = await (await t.app.request(`/w/app/decisions/${ref}`, { headers: ada.headers })).text();
    expect(page).toContain('data-for="owner"');
    const d = await ruleDecision(t.ctx, ada.principal, ref, { accept: true, forOwner: true });
    expect(d.status).toBe('accepted');
    const history = (await t.json(`/api/v1/decisions/${ref}/history`, { headers: ada.headers })).body['revisions'] as { message: string }[];
    expect(history[0]!.message).toBe('accepted (by an admin, for zed@example.com)');
  });

  test('a move into a scope that names no person who owns it names the owner, and an admin moving it for them says so', async () => {
    const ref = await write('PLAT', record('One calendar for the whole company'));
    await expect(move({ ref, registry: 'GLD' })).rejects.toThrow(/guild names no person who owns its records/);
    const moved = refIn((await move({ ref, registry: 'GLD', owner: 'dee@example.com' })).replace(ref, ''));
    const d = await readDecision(t.ctx, ada.principal, moved);
    expect(d.owner).toBe('dee@example.com');
    const history = (await t.json(`/api/v1/decisions/${moved}/history`, { headers: ada.headers })).body['revisions'] as { message: string }[];
    expect(history[0]!.message).toContain('(by an admin, for dee@example.com)');
  });

  test('into a scope with no steward only an admin promotes, even for someone who may author both registries (VAN-3100)', async () => {
    const eve = await t.bearer('eve');
    for (const slug of ['plat', 'guild', 'app']) await grant(t, (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [slug]))[0]!.id, eve.principal.userId, 'author');
    const ref = await write('PLAT', record('Every team works Fridays', { status: 'accepted', owner: 'bob@example.com' }));
    const refused = await t.json(`/api/v1/decisions/${ref}/move`, { method: 'POST', headers: eve.headers, body: JSON.stringify({ registry: 'GLD', owner: 'eve@example.com' }) });
    expect(refused.status).toBe(403);
    expect(String(refused.body['error'])).toContain('guild has no steward, so only an admin promotes a record into it');
    expect((await readDecision(t.ctx, ada.principal, ref)).ref).toBe(ref);
    // Into a scope that has one, the same person may still ask.
    const asked = await t.json(`/api/v1/decisions/${ref}/move`, { method: 'POST', headers: eve.headers, body: JSON.stringify({ registry: 'APP' }) });
    expect(asked.status).toBe(200);
    expect(asked.body['waits']).toBe(true);
  });

  test('the person who owns the new scope promotes an accepted record in one act', async () => {
    const carol = await t.bearer('carol');
    const ref = await write('PLAT', record('Images are signed', { status: 'accepted', owner: 'ada@example.com' }));
    const r = await t.json(`/api/v1/decisions/${ref}/move`, { method: 'POST', headers: carol.headers, body: JSON.stringify({ registry: 'APP' }) });
    // Carol neither opens Plat nor owns this record, so she is told only that it exists (VAN-3045); a person who will own it moves it in one act.
    expect(r.status).toBe(403);
    const moved = await t.json(`/api/v1/decisions/${ref}/move`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ registry: 'APP', owner: 'ada@example.com' }) });
    expect(moved.body['waits']).toBe(false);
    expect((await readDecision(t.ctx, ada.principal, ref)).ref).toMatch(/^APP-/);
  });
});
