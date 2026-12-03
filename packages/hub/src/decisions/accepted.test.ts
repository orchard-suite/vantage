/** The hub keeps who accepted a record and when, the estate may keep who rules apart from who wrote it, and the record's page shows its history and its items (VAN-3022). */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { mine } from '../tracking/mine.ts';
import { setLayerPolicy } from './policy.ts';
import { readThing } from '../text/things.ts';
import { outline } from '../text/outline.ts';
import { grant, seeded } from './test-kit.ts';
import { updateDecision } from './write.ts';
import type { Decision } from './types.ts';

const KIND = `title: Requests
kind:
  prefix: REQ
  name: Requests
  lifecycle: flow
views:
  - id: flow
    kind: lifecycle
    title: How a request moves
    states:
      - { id: asked, text: Asked, class: not-started }
      - { id: done, text: Done, class: done }
    moves:
      - { from: asked, to: done, label: finish, who: [holder] }
`;

async function hub() {
  const s = await seeded();
  const bob = await s.t.bearer('bob');
  await s.t.ctx.db.query("update users set display_name = 'Bob Example' where id = $1", [bob.principal.userId]);
  await s.t.ctx.db.query("update users set display_name = 'Avery Example' where id = $1", [s.me.principal.userId]);
  await grant(s.t, s.ws.id, bob.principal.userId, 'author');
  const rule = (ref: string, body: unknown, headers = bob.headers) => s.t.json(`/api/v1/decisions/${ref}/rule`, { method: 'POST', headers, body: JSON.stringify(body) });
  const read = async (ref: string) => (await s.t.json(`/api/v1/decisions/${ref}`, { headers: s.me.headers })).body['decision'] as Decision;
  return { ...s, bob, rule, read };
}

describe('who accepted a record', () => {
  test('a ruling keeps who accepted it and when; a refinement keeps it, and proposing it again clears it', async () => {
    const s = await hub();
    const proposed = await s.create({ status: 'proposed', deciders: ['Bob Example'] });
    expect(proposed.accepted).toBeNull();
    const before = Date.now();
    expect((await s.rule(proposed.ref, { accept: true, note: 'Holds.' })).status).toBe(200);
    const accepted = (await s.read(proposed.ref)).accepted!;
    expect(accepted.by).toBe('Bob Example');
    expect(accepted.via).toBeNull();
    expect(Date.parse(accepted.at)).toBeGreaterThanOrEqual(before - 1000);

    await updateDecision(s.t.ctx, s.me.principal, proposed.ref, { context: 'Refined.' });
    expect((await s.read(proposed.ref)).accepted).toEqual(accepted);

    // Taking it out of Accepted is a ruling (VAN-2016): an author who does not rule it may not, its decision maker may.
    const cy = await s.t.bearer('cy');
    await grant(s.t, s.ws.id, cy.principal.userId, 'author');
    await expect(updateDecision(s.t.ctx, cy.principal, proposed.ref, { status: 'proposed' })).rejects.toThrow(/is ruled by bob@example.com/);
    await updateDecision(s.t.ctx, s.bob.principal, proposed.ref, { status: 'proposed' });
    expect((await s.read(proposed.ref)).accepted).toBeNull();
  });

  test('a write that makes a record accepted keeps its writer, and the agent that wrote it for them', async () => {
    const s = await hub();
    expect((await s.create()).accepted?.by).toBe('Avery Example');
    const proposed = await s.create({ status: 'proposed' });
    const laptop = await createAgent(s.t.ctx.db, { orgId: s.me.principal.orgId, userId: s.me.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
    const agent: Principal = { ...s.me.principal, agent: { id: laptop.id, label: 'claude-code on laptop-1' }, surface: 'mcp' };
    const d = await updateDecision(s.t.ctx, agent, proposed.ref, { status: 'accepted' });
    expect(d.accepted?.by).toBe('Avery Example');
    expect(d.accepted?.via).toBe('claude-code on laptop-1');
  });

  test('the text form and the outline say who accepted it; a write ignores the field', async () => {
    const s = await hub();
    const d = await s.create();
    const thing = await readThing(s.t.ctx, s.me.principal, { kind: 'record', ref: d.ref });
    expect(thing.text).toMatch(/\naccepted:\n {2}by: Avery Example\n {2}at: \S+Z\n/);
    const written = await s.t.json('/api/v1/text/write', { method: 'POST', headers: s.me.headers, body: JSON.stringify({ writes: [{ address: d.ref, text: thing.text.replace('by: Avery Example', 'by: Someone Else'), base: thing.version }] }) });
    expect((written.body['results'] as { status: string }[])[0]!.status).toBe('unchanged');
    expect((await s.read(d.ref)).accepted?.by).toBe('Avery Example');
    const lines = await outline(s.t.ctx, s.me.principal, { kind: 'record', ref: d.ref });
    expect(lines).toContain(`accepted by Avery Example at ${d.accepted!.at}`);
    expect(lines).toContain('history: 1 revision');
    expect(lines).toContain('no item links it yet');
  });

  test('records accepted before the hub kept it are filled in from their revisions', async () => {
    const s = await hub();
    const proposed = await s.create({ status: 'proposed', deciders: ['Bob Example'] });
    await s.rule(proposed.ref, { accept: true });
    const still = await s.create({ status: 'proposed' });
    await s.t.ctx.db.query('update decisions set accepted_by = null, accepted_via = null, accepted_at = null');
    const sql = readFileSync(join(import.meta.dir, '../../migrations/0066_record_comments.sql'), 'utf8');
    await s.t.ctx.db.exec(sql.slice(sql.indexOf('with runs as')));
    expect((await s.read(proposed.ref)).accepted?.by).toBe('Bob Example');
    expect((await s.read(still.ref)).accepted).toBeNull();
  });
});

describe('a rule that keeps who rules apart from who wrote it', () => {
  test('a writer of the proposal is not among the people it waits on, and is refused', async () => {
    const s = await hub();
    await setLayerPolicy(s.t.ctx.db, s.me.principal.orgId, 'estate', { separate: true }, s.me.principal.userId);
    const written = await s.create({ status: 'proposed', deciders: ['Avery Example', 'Bob Example'] });
    const refs = async (p: Principal) => (await mine(s.t.ctx, p)).waiting.records.rows.map((r) => r.ref);
    expect(await refs(s.me.principal)).toEqual([]);
    expect(await refs(s.bob.principal)).toEqual([written.ref]);
    const refused = await s.rule(written.ref, { accept: true }, s.me.headers);
    expect(refused.status).toBe(403);
    expect(String(refused.body['message'] ?? refused.body['error'])).toContain('keeps whoever wrote the proposal out of its ruling (separate)');
    expect((await s.rule(written.ref, { accept: true })).status).toBe(200);

    // With the rule off, the writer rules as before.
    await setLayerPolicy(s.t.ctx.db, s.me.principal.orgId, 'estate', {}, s.me.principal.userId);
    const again = await s.create({ status: 'proposed', deciders: ['Avery Example'] });
    expect((await s.rule(again.ref, { accept: true }, s.me.headers)).status).toBe(200);
  });
});

describe('the record page', () => {
  test('shows who accepted it, its history, and the items that link it', async () => {
    const s = await hub();
    const proposed = await s.create({ status: 'proposed', deciders: ['Bob Example'] });
    await s.rule(proposed.ref, { accept: true });
    expect((await s.t.json(`/api/v1/workspaces/${s.ws.slug}/documents`, { method: 'POST', headers: s.me.headers, body: JSON.stringify({ yaml: KIND }) })).status).toBe(201);
    const write = async (path: string, method: string, body: unknown, key: string) => (await s.t.json(path, { method, headers: { ...s.me.headers, 'idempotency-key': key }, body: JSON.stringify(body) })).status;
    expect(await write('/api/v1/items', 'PUT', { kind: 'REQ', title: 'Build the orders API' }, 'k1')).toBeLessThan(300);
    expect(await write('/api/v1/items/REQ-1/links', 'POST', { rel: 'decision', target: proposed.ref }, 'k2')).toBeLessThan(300);
    const page = await (await s.t.app.request(`/w/${s.ws.slug}/decisions/${proposed.ref}`, { headers: s.me.headers })).text();
    expect(page).toMatch(/<dt>Accepted by<\/dt><dd><span title="Bob Example, [^"]+"><span class="rl-who" title="Bob Example">.*<span>Bob Example<\/span><\/span><\/span>/);
    expect(page).not.toContain('<dt>Accepted on</dt>');
    expect(page).toContain('<h2>History</h2>');
    expect(page).toContain('Bob Example: accepted');
    expect(page).toContain('Avery Example: created');
    expect(page).toContain('<h3>Work it led to</h3>');
    expect(page).toMatch(new RegExp(`<div class="cs-rel"><span class="ring not-started" aria-hidden="true"></span><a class="key" href="/w/${s.ws.slug}/work/REQ-1"[^>]*>REQ-1</a><span class="cs-relt"><a href="/w/${s.ws.slug}/work/REQ-1">Build the orders API</a><span>Asked</span></span></div>`));
  });

  test('names its writer by the name they go by, while the record keeps their address', async () => {
    const s = await hub();
    const written = await s.create({ status: 'accepted', deciders: ['Bob Example'] });
    const [address] = (await s.read(written.ref)).authors;
    expect(address).toContain('@');
    const page = await (await s.t.app.request(`/w/${s.ws.slug}/decisions/${written.ref}`, { headers: { ...s.me.headers, accept: 'text/html' } })).text();
    expect(page).toContain(`<dt>Written by</dt><dd><span class="rl-who" title="${address}"><span class="avatar fam-`);
    expect(page).toMatch(/<dt>Written by<\/dt><dd>.*?<span>Avery Example<\/span><\/span><\/dd>/);
  });
});
