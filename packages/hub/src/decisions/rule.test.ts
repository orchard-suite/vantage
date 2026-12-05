/** A proposed record waits on its decision makers on their Desk, and one of them accepts or declines it in one act (VAN-3069). */
import { describe, expect, test } from 'bun:test';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { mine, mineText } from '../tracking/mine.ts';
import { grant, seeded } from './test-kit.ts';
import { pageModel } from '../testing.ts';
import { ruleDecision } from './rule.ts';
import type { Decision } from './types.ts';

async function hub() {
  const s = await seeded();
  const bob = await s.t.bearer('bob');
  await s.t.ctx.db.query("update users set display_name = 'Bob Example' where id = $1", [bob.principal.userId]);
  await grant(s.t, s.ws.id, bob.principal.userId, 'viewer');
  const base = await s.create();
  return { ...s, bob, base };
}

const waitingRefs = async (s: Awaited<ReturnType<typeof hub>>, p: Principal): Promise<string[]> => (await mine(s.t.ctx, p)).waiting.records.rows.map((r) => r.ref);

describe('proposed records on the Desk', () => {
  test('wait on each decision maker who is a person on the hub, matched by name or email, and say what they amend', async () => {
    const s = await hub();
    const proposed = await s.create({ status: 'proposed', deciders: ['bob example'], amends: [s.base.ref] });
    expect(await waitingRefs(s, s.bob.principal)).toEqual([proposed.ref]);
    // A decision maker matched, so the workspace's owner is not asked.
    expect(await waitingRefs(s, s.me.principal)).toEqual([]);
    const m = await mine(s.t.ctx, s.bob.principal);
    expect(m.waiting.records.rows[0]!.amends).toEqual([s.base.ref]);
    expect(mineText(m, 'https://hub.example.com')).toContain(`${proposed.ref}  proposed  ${proposed.title}  in ${s.ws.slug}  amends ${s.base.ref}  waits for you to accept or decline it  https://hub.example.com/w/${s.ws.slug}/decisions/${proposed.ref}`);
    // Agents and the CLI read the same rows over HTTP.
    const r = await s.t.json('/api/v1/items?list=mine', { headers: s.bob.headers });
    expect(((r.body['waiting'] as { records: { rows: { ref: string }[] } }).records.rows).map((x) => x.ref)).toEqual([proposed.ref]);
    const page = await (await s.t.app.request(`/?open=record:${proposed.ref}`, { headers: s.bob.headers })).text();
    expect(page).toContain(`/w/${s.ws.slug}/decisions/${proposed.ref}`);
    expect(page).toContain(`It amends ${s.base.ref}.`);
    // By email too.
    const byEmail = await s.create({ status: 'proposed', deciders: ['BOB@example.com'] });
    expect(await waitingRefs(s, s.bob.principal)).toEqual([byEmail.ref, proposed.ref]);
  });

  test('wait on the workspace owner when no decision maker is a person on the hub', async () => {
    const s = await hub();
    const proposed = await s.create({ status: 'proposed', deciders: ['nobody@example.com'] });
    expect(await waitingRefs(s, s.me.principal)).toEqual([proposed.ref]);
    expect(await waitingRefs(s, s.bob.principal)).toEqual([]);
  });

  test('a decision maker declines with a note or accepts, and the record leaves the list; an agent and anyone else are refused', async () => {
    const s = await hub();
    const one = await s.create({ status: 'proposed', deciders: ['Bob Example'] });
    const two = await s.create({ status: 'proposed', deciders: ['Bob Example'] });
    const rule = (ref: string, body: unknown, headers = s.bob.headers) => s.t.json(`/api/v1/decisions/${ref}/rule`, { method: 'POST', headers, body: JSON.stringify(body) });

    expect((await rule(one.ref, { accept: true }, s.me.headers)).status).toBe(403);
    const laptop = await createAgent(s.t.ctx.db, { orgId: s.bob.principal.orgId, userId: s.bob.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
    const agent: Principal = { ...s.bob.principal, agent: { id: laptop.id, label: 'claude-code on laptop-1' }, surface: 'mcp' };
    await expect(ruleDecision(s.t.ctx, agent, one.ref, { accept: true })).rejects.toThrow(/stays with people/);
    expect((await rule(one.ref, { decline: '' })).status).toBe(400);

    const declined = await rule(one.ref, { decline: 'The old rule still holds.' });
    expect(declined.status).toBe(200);
    expect((declined.body['decision'] as Decision).status).toBe('declined');
    const history = (await s.t.json(`/api/v1/decisions/${one.ref}/history`, { headers: s.bob.headers })).body['revisions'] as { message: string }[];
    expect(history[0]!.message).toBe('declined: The old rule still holds.');
    expect(await waitingRefs(s, s.bob.principal)).toEqual([two.ref]);
    expect((await rule(one.ref, { accept: true })).status).toBe(409);

    expect(((await rule(two.ref, { accept: true })).body['decision'] as Decision).status).toBe('accepted');
    expect(await waitingRefs(s, s.bob.principal)).toEqual([]);
  });

  test('the record page offers accept and decline to a person it waits on, and to an admin only as acting for them', async () => {
    const s = await hub();
    const proposed = await s.create({ status: 'proposed', deciders: ['Bob Example'] });
    const url = `/w/${s.ws.slug}/decisions/${proposed.ref}`;
    const bobs = await (await s.t.app.request(url, { headers: s.bob.headers })).text();
    expect(bobs).toContain('data-rule="accept"');
    expect(bobs).toContain('data-rule="decline"');
    const mine = await (await s.t.app.request(url, { headers: s.me.headers })).text();
    // The first person in the organization is its admin: they may rule only for the decision makers, on the record (VAN-3073).
    expect(mine).toContain('data-for="owner"');
    expect(mine).toContain('As an admin, you can accept or decline it for them');
    expect(bobs).not.toContain('data-for="owner"');
  });

  test('the Desk and the workspace list offer accept and decline, only to a person it waits on, and the row accepts it', async () => {
    const s = await hub();
    const proposed = await s.create({ status: 'proposed', deciders: ['Bob Example'] });
    const api = `/api/v1/decisions/${proposed.ref}/rule`;
    const list = `/w/${s.ws.slug}/records?status=proposed`;
    const at = (await pageModel(s.t, '/', s.bob.headers, 'desk')).view.stage;
    const acts = 'stage' in at ? at.stage.acts : [];
    expect(acts).toContainEqual(expect.objectContaining({ api, body: { accept: true } }));
    expect(acts).toContainEqual(expect.objectContaining({ api, note: 'decline', needsNote: true }));
    const bobs = await (await s.t.app.request(list, { headers: s.bob.headers })).text();
    expect(bobs).toContain(`data-api="${api}" data-rule="accept"`);
    expect(bobs).toContain(`data-api="${api}" data-rule="decline"`);
    expect(bobs).toContain("form[data-rule]");
    const mine = await (await s.t.app.request(list, { headers: s.me.headers })).text();
    expect(mine).not.toContain('data-rule=');
    // The row's control is the record page's one act.
    expect((await s.t.json(api, { method: 'POST', headers: s.bob.headers, body: JSON.stringify({ accept: true }) })).status).toBe(200);
    expect(await (await s.t.app.request(list, { headers: s.bob.headers })).text()).not.toContain('data-rule=');
  });

  test('a proposed successor supersedes only when accepted; a declined one leaves the old record standing', async () => {
    const s = await hub();
    const supersede = async (title: string) => {
      const r = await s.t.json(`/api/v1/decisions/${s.base.ref}/supersede`, { method: 'POST', headers: s.me.headers, body: JSON.stringify({ ...RECORD_OF(s.base), title, status: 'proposed', deciders: ['Bob Example'] }) });
      expect(r.status).toBe(201);
      return r.body as { old: Decision; new: Decision };
    };
    const a = await supersede('A pivot nobody wants');
    expect(a.old.status).toBe('accepted');
    expect((await mine(s.t.ctx, s.bob.principal)).waiting.records.rows[0]!.supersedes).toBe(s.base.ref);
    const rule = (ref: string, body: unknown) => s.t.json(`/api/v1/decisions/${ref}/rule`, { method: 'POST', headers: s.bob.headers, body: JSON.stringify(body) });
    expect((await rule(a.new.ref, { decline: 'Not now.' })).status).toBe(200);
    const read = async (ref: string) => (await s.t.json(`/api/v1/decisions/${ref}`, { headers: s.me.headers })).body['decision'] as Decision;
    expect((await read(s.base.ref)).status).toBe('accepted');

    const b = await supersede('The pivot we take');
    expect((await rule(b.new.ref, { accept: true })).status).toBe(200);
    const old = await read(s.base.ref);
    expect(old.status).toBe('superseded');
    expect(old.supersededBy?.ref).toBe(b.new.ref);
  });
});

const RECORD_OF = (d: Decision) => ({ deciders: d.deciders, decidedOn: d.decidedOn, context: d.context, decision: d.decision, consequences: d.consequences, alternatives: d.alternatives });
