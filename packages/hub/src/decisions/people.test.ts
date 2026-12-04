/** A record names every person by the address their account goes by, so one person reads as one name (VAN-3024). */
import { describe, expect, test } from 'bun:test';
import { DEFAULT_ORG } from '../auth/authenticate.ts';
import { seeded } from './test-kit.ts';
import type { Decision } from './types.ts';

async function hub() {
  const s = await seeded();
  const casey = await s.t.bearer('casey');
  await s.t.ctx.db.query("update users set display_name = 'Christopher Example' where id = $1", [casey.principal.userId]);
  await s.t.ctx.db.query("insert into person_addresses (org_id, address, user_id, source) values ($1, 'cex@example.org', $2, 'admin')", [DEFAULT_ORG, casey.principal.userId]);
  const write = (body: Record<string, unknown>) => s.t.json('/api/v1/registries/SHOP/decisions', { method: 'POST', headers: s.me.headers, body: JSON.stringify({ title: 'Orders go through one API', category: 2, decidedOn: '2026-11-01', context: 'A.', decision: 'B.', consequences: 'C.', ...body }) });
  const patch = (ref: string, body: Record<string, unknown>) => s.t.json(`/api/v1/decisions/${ref}`, { method: 'PATCH', headers: s.me.headers, body: JSON.stringify(body) });
  return { ...s, casey, write, patch };
}

describe('the people a record names', () => {
  test('a name, an alias, and the account address all keep the one address the account goes by', async () => {
    const s = await hub();
    const r = await s.write({ deciders: ['Christopher Example', 'cex@example.org', 'CASEY@example.com'], authors: ['christopher example'], owner: 'person:cex@example.org' });
    expect(r.status).toBe(201);
    const d = r.body['decision'] as Decision;
    expect(d.deciders).toEqual(['casey@example.com']);
    expect(d.authors).toEqual(['casey@example.com']);
    expect(d.owner).toBe('casey@example.com');
  });

  test('an address nobody holds yet is kept for the person who signs in with it', async () => {
    const s = await hub();
    const r = await s.write({ deciders: ['Dana@Example.com'] });
    expect(r.status).toBe(201);
    expect((r.body['decision'] as Decision).deciders).toEqual(['dana@example.com']);
  });

  test('a nickname names nobody, and the refusal names who it may mean; nothing is written', async () => {
    const s = await hub();
    const r = await s.write({ deciders: ['Chris Example', 'The operator'] });
    expect(r.status).toBe(400);
    expect(r.body['error']).toContain('deciders: "Chris Example" names nobody on this hub; it may mean Christopher Example (casey@example.com)');
    expect(r.body['error']).toContain('deciders: "The operator" names nobody on this hub');
    expect((await s.t.ctx.db.query('select id from decisions')).length).toBe(0);
  });

  test('a name two people share is refused until it names one by address', async () => {
    const s = await hub();
    const twin = await s.t.bearer('twin');
    await s.t.ctx.db.query("update users set display_name = 'Christopher Example' where id = $1", [twin.principal.userId]);
    const r = await s.write({ deciders: ['Christopher Example'] });
    expect(r.status).toBe(400);
    expect(r.body['error']).toContain('"Christopher Example" is the name of 2 people (casey@example.com, twin@example.com)');
  });

  test('a patch resolves the people it names, and leaves the ones it does not', async () => {
    const s = await hub();
    const d = (await s.write({ deciders: ['casey@example.com'] })).body['decision'] as Decision;
    expect((await s.patch(d.ref, { deciders: ['Chris Example'], minor: true })).status).toBe(400);
    const r = await s.patch(d.ref, { authors: ['Christopher Example'], minor: true });
    expect(r.status).toBe(200);
    expect((r.body['decision'] as Decision).authors).toEqual(['casey@example.com']);
    expect((r.body['decision'] as Decision).deciders).toEqual(['casey@example.com']);
  });

  test('an import refuses a file whose decider names nobody, in its dry run too', async () => {
    const s = await hub();
    const file = (maker: string) => ({ path: 'docs/decisions/2001-one-api.md', text: `# SHOP-2001: Orders go through one API\n\n| | |\n|---|---|\n| **Decision Date** | 2026-11-01 |\n| **Decision Maker** | ${maker} |\n\n## Status\n\nAccepted\n\n## Context\n\nA.\n\n## Decision\n\nB.\n` });
    const run = (maker: string, dryRun: boolean) => s.t.json('/api/v1/registries/SHOP/import', { method: 'POST', headers: s.me.headers, body: JSON.stringify({ files: [file(maker)], dryRun }) });
    const refused = await run('Chris Example', true);
    expect(refused.status).toBe(400);
    expect(refused.body['error']).toContain('docs/decisions/2001-one-api.md deciders: "Chris Example" names nobody on this hub; it may mean Christopher Example (casey@example.com)');
    expect((await run('Christopher Example', false)).status).toBe(200);
    const d = (await s.t.json('/api/v1/decisions/SHOP-2001', { headers: s.me.headers })).body['decision'] as Decision;
    expect(d.deciders).toEqual(['casey@example.com']);
  });
});
