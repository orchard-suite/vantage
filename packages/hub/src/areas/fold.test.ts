/** A twin restricted space folds into its space as an area (VAN-2033): one act after a dry run, every key and reader kept, and its old address answers only the people it clears. */
import { describe, expect, test } from 'bun:test';
import { SAMPLE_YAML, world, type TestApp } from '../testing.ts';
import { accessibleWorkspaces, requireWorkspace } from '../authz.ts';
import type { HttpError } from '../http.ts';
import { put } from '../tracking/write.ts';
import { findItem } from '../tracking/access.ts';
import { foldTwin } from './fold.ts';

const TASKS = 'title: Vault tasks\nkind: { prefix: VLT, name: Vault tasks, base: task }\nviews: []\n';
const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

/** A shop whose twin restricted space, shop-vault, holds a contract and a kind with one item; cy reads the twin, dee only the shop. */
const shop = world(async (t: TestApp) => {
  const ada = await t.bearer('ada', { admin: true });
  const bo = await t.bearer('bo');
  const cy = await t.bearer('cy');
  const dee = await t.bearer('dee');
  for (const name of ['Shop', 'Shop Vault']) expect((await t.json('/api/v1/workspaces', { method: 'POST', headers: bo.headers, body: JSON.stringify({ name }) })).status).toBe(201);
  expect((await t.json('/api/v1/workspaces/shop/members', { method: 'PUT', headers: bo.headers, body: JSON.stringify({ members: [{ who: 'cy@example.com', role: 'author' }, { who: 'dee@example.com', role: 'author' }] }) })).status).toBe(200);
  expect((await t.json('/api/v1/workspaces/shop-vault/members', { method: 'PUT', headers: bo.headers, body: JSON.stringify({ members: [{ who: 'cy@example.com', role: 'viewer' }] }) })).status).toBe(200);
  await t.ctx.db.query("update workspaces set level = 'restricted' where slug = 'shop-vault'");
  expect((await t.json('/api/v1/workspaces/shop-vault/documents', { method: 'POST', headers: bo.headers, body: JSON.stringify({ name: 'Supplier contract', yaml: SAMPLE_YAML }) })).status).toBe(201);
  expect((await t.json('/api/v1/workspaces/shop-vault/documents', { method: 'POST', headers: bo.headers, body: JSON.stringify({ yaml: TASKS }) })).status).toBe(201);
  await put(t.ctx, bo.principal, { kind: 'VLT', title: 'Renew the supplier contract' }, 'k1');
  return { ada, bo, cy, dee };
});

describe('folding a twin restricted space into its space', () => {
  test('a dry run says what it would do and changes nothing; only a Platform admin folds', async () => {
    const t = await shop();
    const { ada, bo } = t.made;
    expect((await refusal(foldTwin(t.ctx, bo.principal, { twin: 'shop-vault', into: 'shop', name: 'Legal', dryRun: true }))).status).toBe(403);
    const said = await foldTwin(t.ctx, ada.principal, { twin: 'shop-vault', into: 'shop', name: 'Legal', dryRun: true });
    expect(said).toContain('would fold shop-vault into shop as its Legal area');
    expect(said).toContain('2 documents, 0 registries, and 1 items');
    expect((await t.ctx.db.query<{ kind: string }>("select kind from workspaces where slug = 'shop-vault'"))[0]!.kind).toBe('team');
    expect((await refusal(foldTwin(t.ctx, ada.principal, { twin: 'shop-vault', into: 'shop', name: 'Contracts', dryRun: true }))).message).toContain("this estate's list");
    expect((await refusal(foldTwin(t.ctx, ada.principal, { twin: 'shop-vault', into: 'shop', name: 'Legal', split: [{ thing: 'no-such-thing', area: 'Security' }], dryRun: true }))).status).toBe(404);
    expect((await refusal(foldTwin(t.ctx, ada.principal, { twin: 'shop', into: 'shop-vault', name: 'Legal', dryRun: true }))).message).toContain('not a restricted team space');
  });

  test('one twin fills two areas: what split names goes to the other, and the same people are cleared for both', async () => {
    const t = await shop();
    const { ada, bo, cy, dee } = t.made;
    const said = await foldTwin(t.ctx, ada.principal, { twin: 'shop-vault', into: 'shop', name: 'Legal', split: [{ thing: 'shop-vault/supplier-contract', area: 'Security' }], dryRun: false });
    expect(said).toContain('sent to its Security area: shop-vault/supplier-contract');
    const at = (await t.ctx.db.query<{ slug: string; area_name: string }>("select w.slug, w.area_name from documents d join workspaces w on w.id = d.workspace_id where d.slug = 'supplier-contract'"))[0]!;
    expect(at).toEqual({ slug: 'shop-security', area_name: 'Security' });
    expect((await requireWorkspace(t.ctx.db, cy.principal, 'shop-security', 'viewer')).slug).toBe('shop-security');
    expect((await requireWorkspace(t.ctx.db, bo.principal, 'shop-security', 'author')).slug).toBe('shop-security');
    expect((await refusal(requireWorkspace(t.ctx.db, dee.principal, 'shop-security', 'viewer'))).status).toBe(404);
    expect((await findItem(t.ctx, cy.principal, 'VLT-1')).item.key).toBe('VLT-1');
  });

  test('the twin becomes the area at its old address: keys, history, and readers kept, and nobody else finds it', async () => {
    const t = await shop();
    const { ada, bo, cy, dee } = t.made;
    const before = await findItem(t.ctx, bo.principal, 'VLT-1');
    await foldTwin(t.ctx, ada.principal, { twin: 'shop-vault', into: 'shop', name: 'Legal', dryRun: false });
    const area = (await t.ctx.db.query<{ kind: string; area_name: string; owner_user_id: string | null; steward_user_id: string }>("select kind, area_name, owner_user_id, steward_user_id from workspaces where slug = 'shop-vault'"))[0]!;
    expect(area).toEqual({ kind: 'area', area_name: 'Legal', owner_user_id: null, steward_user_id: bo.principal.userId });
    // The people who read the twin are cleared, and its owner stewards it.
    expect((await requireWorkspace(t.ctx.db, bo.principal, 'shop-vault', 'author')).slug).toBe('shop-vault');
    expect((await requireWorkspace(t.ctx.db, cy.principal, 'shop-vault', 'viewer')).slug).toBe('shop-vault');
    const after = await findItem(t.ctx, cy.principal, 'VLT-1');
    expect([after.item.id, after.item.key]).toEqual([before.item.id, before.item.key]);
    // A member of the space who could not read the twin finds nothing, not even that it exists.
    expect((await refusal(requireWorkspace(t.ctx.db, dee.principal, 'shop-vault', 'viewer'))).status).toBe(404);
    expect((await accessibleWorkspaces(t.ctx.db, dee.principal)).some((w) => w.slug === 'shop-vault')).toBe(false);
    expect((await refusal(findItem(t.ctx, dee.principal, 'VLT-1'))).status).toBe(404);
    // The steward moves what is not secret out to the space.
    const plan = await t.json('/api/v1/reorganizations', { method: 'POST', headers: bo.headers, body: JSON.stringify({ steps: [{ thing: 'shop-vault/supplier-contract', workspace: 'shop' }], message: 'the template is public' }) });
    expect(plan.status).toBeLessThan(300);
    expect((await t.ctx.db.query<{ slug: string }>("select w.slug from documents d join workspaces w on w.id = d.workspace_id where d.slug = 'supplier-contract'"))[0]!.slug).toBe('shop');
  });
});
