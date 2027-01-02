/** Discarding a record written by mistake (VAN-3045): only when nothing points to it, its whole text kept in the audit log. Striking words from a record's history. */
import { describe, expect, test } from 'bun:test';
import { grant, RECORD, seeded } from './test-kit.ts';
import type { DiscardReport, Pointer } from './discard.ts';
import { agent } from '../mcp/testing.ts';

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

async function discarding() {
  const s = await seeded();
  const discard = async (ref: string, body: Record<string, unknown> = {}, headers = s.me.headers) => s.t.json(`/api/v1/decisions/${ref}/discard`, { method: 'POST', headers, body: JSON.stringify(body) });
  /** What a refusal says points to the record, as `kind source: how`. */
  const refused = async (ref: string, headers = s.me.headers): Promise<string[]> => {
    const r = await discard(ref, {}, headers);
    expect(r.status).toBe(409);
    const pointers = (r.body['details'] as { pointers: Pointer[] }).pointers;
    const dry = (await discard(ref, { dryRun: true }, headers)).body as unknown as DiscardReport;
    // A dry run answers the same list.
    expect(dry.pointers).toEqual(pointers);
    return pointers.map((x) => `${x.kind} ${x.source}: ${x.how.join(', ')}`);
  };
  const rows = async (table: string, column: string, id: string) => Number((await s.t.ctx.db.query<{ n: number }>(`select count(*)::int as n from ${table} where ${column} = $1`, [id]))[0]!.n);
  return { ...s, discard, refused, rows };
}

describe('discarding a record', () => {
  test('a record nothing points to is removed with what it governs, the audit log keeps its whole text, and its number goes to the next record', async () => {
    const { t, me, ws, create, save, discard, rows } = await discarding();
    await create();
    const slug = ((await save('SHOP-2001')).body['document'] as { slug: string }).slug;
    const mistake = await create({ title: 'Written by mistake', context: 'Leans on SHOP-2001.', governs: [{ document: `${ws.slug}/${slug}`, box: 'shop-api' }] });
    expect(mistake.ref).toBe('SHOP-2002');
    expect(await rows('decision_links', 'decision_id', mistake.id)).toBe(1);
    expect(await rows('links', 'source_id', mistake.id)).toBeGreaterThan(0);

    const r = await discard('SHOP-2002', { message: 'Written by mistake' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ dryRun: false, discarded: true, ref: 'SHOP-2002', id: mistake.id, pointers: [] });
    // Its number answers that it was deleted until another record takes it (VAN-3045).
    expect((await t.json('/api/v1/decisions/SHOP-2002', { headers: me.headers })).status).toBe(410);
    expect(await rows('decision_links', 'decision_id', mistake.id)).toBe(0);
    expect(await rows('decision_revisions', 'decision_id', mistake.id)).toBe(0);
    expect(await rows('links', 'source_id', mistake.id)).toBe(0);

    // The audit log keeps the whole text, who discarded it, and when.
    const entry = (await t.ctx.db.query<{ who: string; target: string; details: { ref: string; message: string; text: string; record: { title: string } }; at: Date }>("select who, target, details, at from audit where what = 'decision.discard'"))[0]!;
    expect(entry.who).toStartWith(me.principal.userId);
    expect(entry.target).toBe(`decision:${mistake.id}`);
    expect(entry.at).toBeInstanceOf(Date);
    expect(entry.details).toMatchObject({ ref: 'SHOP-2002', message: 'Written by mistake', record: { title: 'Written by mistake' } });
    expect(entry.details.text).toContain('record: SHOP-2002');
    expect(entry.details.text).toContain('## Context\n\nLeans on SHOP-2001.');
    expect(entry.details.text).toContain('Shared database');

    expect((await t.json('/api/v1/registries/SHOP/next?category=2', { headers: me.headers })).body['ref']).toBe('SHOP-2002');
    const next = await create({ title: 'The real one' });
    expect(next.ref).toBe('SHOP-2002');
    expect(next.id).not.toBe(mistake.id);
  });

  test('a dry run writes nothing; a citing document, a citing or related record, and a supersede link refuse', async () => {
    const { t, me, ws, create, save, discard, refused } = await discarding();
    await create();
    const r = await discard('SHOP-2001', { dryRun: true });
    expect(r.body).toMatchObject({ dryRun: true, discarded: false, ref: 'SHOP-2001', pointers: [], hidden: 0 });
    expect((await t.json('/api/v1/decisions/SHOP-2001', { headers: me.headers })).status).toBe(200);
    expect(await t.ctx.db.query("select 1 from audit where what = 'decision.discard'")).toHaveLength(0);

    const slug = ((await save('SHOP-2001')).body['document'] as { slug: string }).slug;
    await create({ title: 'Cites it', consequences: 'Follows SHOP-2001.' });
    await create({ title: 'Relates to it', related: ['SHOP-2001'] });
    expect(await refused('SHOP-2001')).toEqual([`document ${ws.slug}/${slug}: box shop-api, page guide`, 'record SHOP-2002: consequences', 'record SHOP-2003: related']);
    expect((await t.json('/api/v1/decisions/SHOP-2003/supersede', { method: 'POST', headers: me.headers, body: JSON.stringify({ ...RECORD, title: 'Orders go through two APIs', reverses: RECORD.decision }) })).status).toBe(201);
    expect(await refused('SHOP-2004')).toEqual(['record SHOP-2003: is superseded by it']);
    expect(await refused('SHOP-2003')).toEqual(['record SHOP-2004: supersedes it']);
  });

  test('an item that links it, an old citation, and a revision by another writer refuse, and an old link keeps the view it asked for', async () => {
    const { t, me, ws, create, refused } = await discarding();
    await create();
    await create({ title: 'Linked from an item' });
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: KIND }) })).status).toBe(201);
    const write = async (path: string, method: string, body: unknown, key: string) => (await t.json(path, { method, headers: { ...me.headers, 'idempotency-key': key }, body: JSON.stringify(body) })).status;
    expect(await write('/api/v1/items', 'PUT', { kind: 'REQ', title: 'Build the orders API' }, 'k1')).toBeLessThan(300);
    expect(await write('/api/v1/items/AUTH-1/links', 'POST', { rel: 'decision', target: 'SHOP-2002' }, 'k2')).toBeLessThan(300);
    expect(await refused('SHOP-2002')).toEqual(['item AUTH-1: links it']);

    expect((await t.json('/api/v1/decisions/SHOP-2001/move', { method: 'POST', headers: me.headers, body: JSON.stringify({ number: 2005 }) })).status).toBe(200);
    expect(await refused('SHOP-2005')).toEqual(['alias SHOP-2001: an old citation']);
    const old = await t.app.request(`/w/${ws.slug}/decisions/SHOP-2001?view=ties`, { headers: me.headers });
    expect(old.headers.get('location')).toBe(`/w/${ws.slug}/decisions/SHOP-2005?view=ties`);

    await create({ title: 'Revised by another' });
    const other = await t.bearer('other-writer');
    const home = (await t.ctx.db.query<{ workspace_id: string }>("select workspace_id from decision_registries where prefix = 'SHOP'"))[0]!.workspace_id;
    await grant(t, home, other.principal.userId, 'author');
    expect((await t.json('/api/v1/decisions/SHOP-2006', { method: 'PATCH', headers: other.headers, body: JSON.stringify({ title: 'Orders go through the one API' }) })).status).toBe(200);
    expect(await refused('SHOP-2006')).toEqual([expect.stringMatching(/^writer .+: 1 revision$/)]);
    expect(await refused('SHOP-2006', other.headers)).toEqual([expect.stringMatching(/^writer .+: 1 revision$/)]);
  });

  test('vantage_decision_discard answers a dry run, a refusal, and a discard', async () => {
    const { t, me, create } = await discarding();
    await create();
    await create({ title: 'Cites it', context: 'Follows SHOP-2001.' });
    const a = await agent(t, me.headers);
    expect(await a.attempt('vantage_decision_discard', { ref: 'SHOP-2002', dryRun: true })).toEqual({ text: expect.stringContaining('SHOP-2002 (Cites it) can be discarded'), isError: false });
    const dry = await a.attempt('vantage_decision_discard', { ref: 'SHOP-2001', dryRun: true });
    expect(dry.isError).toBe(true);
    expect(dry.text).toContain('- record SHOP-2002 (Cites it): context');
    const refusal = await a.attempt('vantage_decision_discard', { ref: 'SHOP-2001' });
    expect(refusal.isError).toBe(true);
    expect(refusal.text).toContain('409: SHOP-2001 cannot be discarded');
    expect(await a.call('vantage_decision_discard', { ref: 'SHOP-2002', message: 'Written by mistake' })).toContain('Discarded SHOP-2002 (Cites it). Its number is free');
    await a.client.close();
  });

  test('a strike leaves no trace of the words in any revision or audit entry, and only a ruler strikes words the record no longer holds that others wrote', async () => {
    const { t, me, create } = await discarding();
    const email = (await t.ctx.db.query<{ email: string }>('select email from users where id = $1', [me.principal.userId]))[0]!.email;
    const aside = 'Only one of us holds an admin role.';
    const said = 'only one of us holds an admin role';
    await create({ deciders: [email], context: `Two apps wrote to the orders store. ${aside}` });
    const strike = async (text: string[], headers = me.headers) => t.json('/api/v1/decisions/SHOP-2001/strike', { method: 'POST', headers, body: JSON.stringify({ text }) });
    const traces = async (): Promise<number> =>
      Number((await t.ctx.db.query<{ n: number }>("select ((select count(*) from decision_revisions where snapshot::text ilike $1 or message ilike $1) + (select count(*) from audit where details::text ilike $1))::int as n", [`%${said}%`]))[0]!.n);

    // Words the record still holds are refused: the history keeps what the record says.
    expect((await strike([aside])).status).toBe(400);
    expect((await t.json('/api/v1/decisions/SHOP-2001', { method: 'PATCH', headers: me.headers, body: JSON.stringify({ context: 'Two apps wrote to the orders store.', message: `Remove the line that ${said}` }) })).status).toBe(200);
    expect(await traces()).toBeGreaterThan(1);

    // Someone who does not rule it is refused, and a passage the history lacks refuses the whole strike.
    const other = await t.bearer('other-writer');
    const home = (await t.ctx.db.query<{ workspace_id: string }>("select workspace_id from decision_registries where prefix = 'SHOP'"))[0]!.workspace_id;
    await grant(t, home, other.principal.userId, 'author');
    expect((await strike([aside, said], other.headers)).status).toBe(403);
    expect((await strike([aside, 'never written anywhere'])).status).toBe(400);
    expect(await traces()).toBeGreaterThan(1);

    const r = await strike([aside, said]);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ ref: 'SHOP-2001', revisions: 2 });
    expect(await traces()).toBe(0);
    const history = await t.ctx.db.query<{ message: string }>('select message from decision_revisions order by created_at');
    expect(history.at(-1)!.message).toBe('Remove the line that [struck]');
    const entry = (await t.ctx.db.query<{ details: Record<string, unknown> }>("select details from audit where what = 'decision.strike'"))[0]!;
    expect(entry.details).toEqual({ ref: 'SHOP-2001', passages: 2, revisions: 2, audit: (r.body as { audit: number }).audit });

    // Someone who does not rule it takes back words only they wrote.
    expect((await t.json('/api/v1/decisions/SHOP-2001', { method: 'PATCH', headers: other.headers, body: JSON.stringify({ title: 'Orders go through the one API', message: 'Renamed because my manager asked' }) })).status).toBe(200);
    expect((await strike(['because my manager asked'], other.headers)).status).toBe(200);
    expect((await t.ctx.db.query<{ message: string }>('select message from decision_revisions order by created_at desc limit 1'))[0]!.message).toBe('Renamed [struck]');
  });
});
