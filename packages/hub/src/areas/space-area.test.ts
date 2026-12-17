/** A space's areas (VAN-2033): its owner adds one named for what it protects and clears people for it; only they see it, nothing leaves it, and only its steward moves a thing out, saying why. */
import { describe, expect, test } from 'bun:test';
import { frameOf, SAMPLE_YAML, world, type TestApp } from '../testing.ts';
import { panelGroups } from '../web/shell-groups.ts';
import { accessibleWorkspaces, memberWorkspaces, requireWorkspace } from '../authz.ts';
import type { Principal } from '../auth/principal.ts';
import type { HttpError } from '../http.ts';
import { guestLinksAllowed } from '../guest.ts';
import { moveDocument } from '../documents/move.ts';
import { documentById } from '../documents/repo.ts';
import { put } from '../tracking/write.ts';
import { findItem } from '../tracking/access.ts';
import { runAction } from '../mcp/item-tools.ts';
import { relatedOf } from '../tracking/related.ts';
import { partsText } from '../text/item-related.ts';
import { unmark } from './mark.ts';
import { reorganize } from '../identity/reorganize.ts';
import { write } from '../text/change.ts';
import { ASK_YAML } from '../decisions/test-kit.ts';

const RECORD = `---\ntitle: Counsel on the supplier terms\ncategory: 0\nstatus: proposed\n${ASK_YAML}decided: 2026-01-05\n---\n\n## Context\n\nThe supplier sent terms.\n\n## Decision\n\nWe sign them.\n`;
const TASKS = 'title: Shop tasks\nkind: { prefix: TSK, name: Shop tasks, base: task }\nviews: []\n';

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);
const agentOf = (p: Principal): Principal => ({ ...p, agent: { id: 'agent-1', label: 'An agent' }, run: 'run-1', surface: 'mcp' });

/** A shop owned by bo, with cy and dee its authors and a kind of tasks; ada is a Platform admin. */
const shop = world(async (t: TestApp) => {
  const ada = await t.bearer('ada', { admin: true });
  const bo = await t.bearer('bo');
  const cy = await t.bearer('cy');
  const dee = await t.bearer('dee');
  expect((await t.json('/api/v1/workspaces', { method: 'POST', headers: bo.headers, body: JSON.stringify({ name: 'Shop' }) })).status).toBe(201);
  expect((await t.json('/api/v1/workspaces/shop/members', { method: 'PUT', headers: bo.headers, body: JSON.stringify({ members: [{ who: 'cy@example.com', role: 'author' }, { who: 'dee@example.com', role: 'author' }] }) })).status).toBe(200);
  expect((await t.json('/api/v1/workspaces/shop/documents', { method: 'POST', headers: bo.headers, body: JSON.stringify({ yaml: TASKS }) })).status).toBe(201);
  return { ada, bo, cy, dee };
});

async function hub() {
  const t = await shop();
  const area = (headers: Record<string, string>, name: string, body: Record<string, unknown> = {}) => t.json(`/api/v1/workspaces/shop/areas/${name}`, { method: 'PUT', headers, body: JSON.stringify(body) });
  return { t, ...t.made, area };
}

describe("a space's areas", () => {
  test('its owner adds an area named from the estate list and clears people; being a member clears nobody, and an admin reaches it only on purpose', async () => {
    const { t, ada, bo, cy, dee, area } = await hub();
    expect((await area(cy.headers, 'Legal')).status).toBe(403);
    const topic = await area(bo.headers, 'Payments');
    expect(topic.status).toBe(400);
    expect(String(topic.body['error'])).toContain('named for what it protects');
    const made = await area(bo.headers, 'Legal', { members: [{ who: 'cy@example.com', role: 'author' }] });
    expect(made.status).toBe(200);
    expect(String(made.body['message'])).toContain('added Legal to shop as shop-legal');
    const row = (await t.ctx.db.query<{ kind: string; level: string; area_name: string; owner_user_id: string | null; steward_user_id: string }>("select kind, level, area_name, owner_user_id, steward_user_id from workspaces where slug = 'shop-legal'"))[0]!;
    expect(row).toEqual({ kind: 'area', level: 'restricted', area_name: 'Legal', owner_user_id: null, steward_user_id: bo.principal.userId });
    // The steward and the people it clears open it; another member of the space, and an admin's reach, find nothing.
    for (const who of [bo, cy]) expect((await requireWorkspace(t.ctx.db, who.principal, 'shop-legal', 'author')).slug).toBe('shop-legal');
    expect((await refusal(requireWorkspace(t.ctx.db, dee.principal, 'shop-legal', 'viewer'))).status).toBe(404);
    expect((await accessibleWorkspaces(t.ctx.db, dee.principal)).some((w) => w.slug === 'shop-legal')).toBe(false);
    expect((await accessibleWorkspaces(t.ctx.db, ada.principal)).some((w) => w.slug === 'shop-legal')).toBe(false);
    expect((await t.json('/api/v1/workspaces/shop/areas', { headers: dee.headers })).body['areas']).toEqual([]);
    // A generic grant is refused: an area clears people through its space's owner.
    const grant = await t.json('/api/v1/workspaces/shop-legal/grants', { method: 'POST', headers: bo.headers, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: dee.principal.userId }) });
    expect(String(grant.body['error'])).toContain('clears people for it');
    // An estate sets its own list; an admin only.
    expect((await t.json('/api/v1/area-names', { method: 'PUT', headers: bo.headers, body: JSON.stringify({ names: ['Legal', 'People'] }) })).status).toBe(403);
    expect((await t.json('/api/v1/area-names', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ names: ['Legal', 'People'] }) })).status).toBe(200);
    expect((await area(bo.headers, 'People')).status).toBe(200);
    expect((await area(bo.headers, 'Security')).status).toBe(400);
  });

  test('a cleared person sees the area inside its space by its name', async () => {
    const { t, bo, cy, area } = await hub();
    await area(bo.headers, 'Legal', { members: [{ who: 'cy@example.com', role: 'viewer' }] });
    const f = await frameOf(t, cy.headers);
    const p = panelGroups(f.workspaces, f.shell.spaces, f.shell.scopes, f.shell.prefs['spaces.hidden'], 'shop');
    expect(p.areas['shop']?.map((w) => [w.slug, w.name])).toEqual([['shop-legal', 'Legal']]);
    expect(p.groups.flatMap((g) => [g.head, ...g.rows]).map((w) => w?.slug)).not.toContain('shop-legal');
  });

  test('a new document or record goes into the area only as a kind the area holds; nothing in an area leaves it: no guest link, publication, or export', async () => {
    const { t, bo, area } = await hub();
    await area(bo.headers, 'Legal');
    const create = (as?: string) => t.json('/api/v1/workspaces/shop-legal/documents', { method: 'POST', headers: bo.headers, body: JSON.stringify({ name: 'Supplier contract', yaml: SAMPLE_YAML, ...(as ? { as } : {}) }) });
    // A new thing written straight in passes the same check a move in does (VAN-2040).
    expect(String((await create()).body['error'])).toContain('It holds contract');
    expect(String((await create('plan')).body['error'])).toContain('plan is not what shop-legal holds');
    expect((await create('contract')).status).toBe(201);
    await t.json('/api/v1/workspaces/shop-legal/registries', { method: 'POST', headers: bo.headers, body: JSON.stringify({ prefix: 'LGL', name: 'Legal records' }) });
    const [bare, named] = await write(t.ctx, bo.principal, [{ address: 'LGL', text: RECORD }, { address: 'LGL', text: RECORD, as: 'advice' }], undefined, { surface: 'mcp' });
    expect([bare!.status, named!.status]).toEqual(['refused', 'created']);
    expect(bare!.message).toContain('It holds contract');
    expect((await t.ctx.db.query<{ details: { as: string } }>("select details from audit where what = 'area.in' order by at")).map((r) => r.details.as)).toEqual(['contract', 'advice']);
    const ws = (await t.ctx.db.query<{ level: string; settings: Record<string, unknown> }>("select level, settings from workspaces where slug = 'shop-legal'"))[0]!;
    expect(guestLinksAllowed({ GUEST_LINKS: true }, ws)).toBe(false);
    const pub = await t.json('/api/v1/workspaces/shop-legal/publications', { method: 'POST', headers: bo.headers, body: JSON.stringify({ name: 'Out', document: 'supplier-contract', formats: ['svg'], target: 'download', config: {}, trigger: { kind: 'manual' } }) });
    expect(pub.status).toBe(403);
    expect((await t.app.request('/api/v1/workspaces/shop-legal/export', { headers: bo.headers })).status).toBe(403);
  });

  test('an item moves into the area only as a kind the area holds, and keeps its key; a person named on it outside the area no longer reads it; only the steward moves it out, saying why', async () => {
    const { t, bo, cy, dee, area } = await hub();
    await area(bo.headers, 'Legal', { members: [{ who: 'cy@example.com', role: 'author' }] });
    await put(t.ctx, dee.principal, { kind: 'TSK', title: 'Renew the supplier contract' }, 'k1');
    await put(t.ctx, dee.principal, { item: 'TSK-1', owner: 'dee@example.com' }, 'k2');
    // Dee is not cleared, so Dee cannot put it there; Cy can.
    expect((await refusal(runAction(t.ctx, dee.principal, { item: 'TSK-1', area: 'Legal' }))).status).toBe(404);
    // A move in that names no kind, or one Legal does not hold, is refused with Legal's definition (VAN-2040).
    expect((await refusal(runAction(t.ctx, cy.principal, { item: 'TSK-1', area: 'Legal' }))).message).toContain('It holds contract');
    expect((await refusal(runAction(t.ctx, cy.principal, { item: 'TSK-1', area: 'Legal', as: 'plan' }))).message).toContain('plan is not what shop-legal holds');
    expect((await runAction(t.ctx, cy.principal, { item: 'TSK-1', area: 'Legal', as: 'contract' })).line).toContain('TSK-1 sits in shop-legal now');
    expect((await t.ctx.db.query<{ details: { as: string } }>("select details from audit where what = 'area.in'")).map((r) => r.details.as)).toEqual(['contract']);
    expect((await findItem(t.ctx, cy.principal, 'TSK-1')).item.key).toBe('TSK-1');
    expect((await refusal(findItem(t.ctx, dee.principal, 'TSK-1'))).status).toBe(404);
    // Only the steward takes it out, and says why.
    expect((await refusal(runAction(t.ctx, cy.principal, { item: 'TSK-1', area: false, why: 'not secret' }))).message).toContain('only its steward');
    expect((await refusal(runAction(t.ctx, bo.principal, { item: 'TSK-1', area: false }))).message).toContain('say why');
    expect((await runAction(t.ctx, bo.principal, { item: 'TSK-1', area: false, why: 'the renewal date is not secret' })).line).toContain('sits in shop now');
    expect((await findItem(t.ctx, dee.principal, 'TSK-1')).item.key).toBe('TSK-1');
    const out = await t.ctx.db.query<{ who: string; details: { why: string } }>("select who, details from audit where what = 'area.out'");
    expect(out.map((r) => [r.who, r.details.why])).toEqual([[bo.principal.userId, 'the renewal date is not secret']]);
  });

  test('a part in an area shows on its parent outside by its state alone', async () => {
    const { t, bo, cy, dee, area } = await hub();
    await area(bo.headers, 'Legal', { members: [{ who: 'cy@example.com', role: 'author' }] });
    await put(t.ctx, dee.principal, { kind: 'TSK', title: 'Open the new shop' }, 'k1');
    await put(t.ctx, dee.principal, { kind: 'TSK', title: 'Sign the lease', parent: 'TSK-1' }, 'k2');
    await runAction(t.ctx, cy.principal, { item: 'TSK-2', area: 'Legal', as: 'contract' });
    const outside = await relatedOf(t.ctx, dee.principal, await findItem(t.ctx, dee.principal, 'TSK-1'), 20);
    expect(outside.parts).toEqual([]);
    expect(outside.partsHidden).toBe(0);
    expect(outside.partsSealed.map((x) => x.class)).toEqual(['not-started']);
    const text = partsText('TSK-1', outside);
    expect(text).toContain('a part in an area you are not cleared for');
    expect(text).not.toContain('TSK-2');
    expect(text).not.toContain('Sign the lease');
    const cleared = await relatedOf(t.ctx, cy.principal, await findItem(t.ctx, cy.principal, 'TSK-1'), 20);
    expect([cleared.parts.map((x) => x.key), cleared.partsSealed]).toEqual([['TSK-2'], []]);
  });

  test('only the steward moves a document out, in their own session, with why; the owner names another cleared steward', async () => {
    const { t, bo, cy, area } = await hub();
    await area(bo.headers, 'Legal', { members: [{ who: 'cy@example.com', role: 'author' }] });
    await t.json('/api/v1/workspaces/shop-legal/documents', { method: 'POST', headers: cy.headers, body: JSON.stringify({ name: 'Supplier contract', yaml: SAMPLE_YAML, as: 'contract' }) });
    const id = (await t.ctx.db.query<{ id: string }>("select id from documents where slug = 'supplier-contract'"))[0]!.id;
    const doc = (await documentById(t.ctx.db, id))!;
    const shop = await requireWorkspace(t.ctx.db, bo.principal, 'shop', 'author');
    const as = (p: Principal, inSession: boolean, why?: string) => ({ orgId: p.orgId, userId: p.userId, who: p.userId, surface: 'api' as const, inSession, ...(why ? { why } : {}) });
    expect((await refusal(moveDocument(t.ctx, as(cy.principal, true, 'x'), doc, { workspace: shop }))).message).toContain('only its steward');
    expect((await refusal(moveDocument(t.ctx, as(bo.principal, false, 'x'), doc, { workspace: shop }))).message).toContain('never a background run');
    expect((await area(bo.headers, 'Legal', { steward: 'cy@example.com' })).status).toBe(200);
    expect((await refusal(moveDocument(t.ctx, as(cy.principal, true), doc, { workspace: shop }))).message).toContain('say why');
    expect((await moveDocument(t.ctx, as(cy.principal, true, 'the template is public'), doc, { workspace: shop })).workspace_id).toBe(shop.id);
  });

  test('a plan of many moves and the move of a kind take nothing out of an area', async () => {
    const { t, bo, dee, area } = await hub();
    await area(bo.headers, 'Legal');
    await t.json('/api/v1/workspaces/shop-legal/documents', { method: 'POST', headers: bo.headers, body: JSON.stringify({ name: 'Supplier contract', yaml: SAMPLE_YAML, as: 'contract' }) });
    expect((await refusal(reorganize(t.ctx, bo.principal, { steps: [{ thing: 'shop-legal/supplier-contract', workspace: 'shop' }] }))).message).toContain('say why');
    await reorganize(t.ctx, bo.principal, { steps: [{ thing: 'shop-legal/supplier-contract', workspace: 'shop' }], message: 'the template is public' });
    expect((await t.ctx.db.query<{ details: { why: string } }>("select details from audit where what = 'area.out'")).map((r) => r.details.why)).toEqual(['the template is public']);
    // A kind's items go where it goes, so one kept in an area holds the kind in its space.
    await put(t.ctx, dee.principal, { kind: 'TSK', title: 'Renew the supplier contract' }, 'k1');
    await runAction(t.ctx, bo.principal, { item: 'TSK-1', area: 'Legal', as: 'contract' });
    expect((await t.json('/api/v1/workspaces', { method: 'POST', headers: bo.headers, body: JSON.stringify({ name: 'Depot' }) })).status).toBe(201);
    const kind = (await documentById(t.ctx.db, (await t.ctx.db.query<{ id: string }>("select id from documents where slug = 'shop-tasks'"))[0]!.id))!;
    const depot = await requireWorkspace(t.ctx.db, bo.principal, 'depot', 'author');
    const actor = { orgId: bo.principal.orgId, userId: bo.principal.userId, who: bo.principal.userId, surface: 'api' as const, inSession: true };
    expect((await refusal(moveDocument(t.ctx, actor, kind, { workspace: depot }))).message).toContain('TSK-1 (in shop-legal)');
    expect((await findItem(t.ctx, bo.principal, 'TSK-1')).item.workspaceId).not.toBe(depot.id);
  });

  test("an agent finds the area only by name; once its run reads it, the run writes only there until the area's steward clears the mark", async () => {
    const { t, bo, area } = await hub();
    await area(bo.headers, 'Legal');
    const agent = agentOf(bo.principal);
    expect((await memberWorkspaces(t.ctx.db, agent)).some((w) => w.slug === 'shop-legal')).toBe(false);
    await requireWorkspace(t.ctx.db, agent, 'shop-legal', 'viewer');
    expect((await refusal(requireWorkspace(t.ctx.db, agent, 'shop', 'author'))).message).toContain('write it in shop-legal');
    const row = (await t.ctx.db.query<{ id: string; slug: string; area_of: string | null; owner_user_id: string | null; steward_user_id: string | null }>("select id, slug, area_of, owner_user_id, steward_user_id from workspaces where slug = 'shop-legal'"))[0]!;
    expect(await unmark(t.ctx.db, t.ctx.log, agent, row, 'the summary holds nothing from the contract')).toContain('may write outside');
    await requireWorkspace(t.ctx.db, agent, 'shop', 'author');
  });

  test('an area goes only once it is empty', async () => {
    const { t, bo, area } = await hub();
    await area(bo.headers, 'Legal');
    await t.json('/api/v1/workspaces/shop-legal/documents', { method: 'POST', headers: bo.headers, body: JSON.stringify({ name: 'Supplier contract', yaml: SAMPLE_YAML, as: 'contract' }) });
    const held = await t.json('/api/v1/workspaces/shop/areas/Legal', { method: 'DELETE', headers: bo.headers });
    expect(String(held.body['error'])).toContain('still holds 1 document');
    await t.ctx.db.query("delete from documents where slug = 'supplier-contract'");
    expect((await t.json('/api/v1/workspaces/shop/areas/Legal', { method: 'DELETE', headers: bo.headers })).status).toBe(200);
    expect((await t.json('/api/v1/workspaces/shop/areas', { headers: bo.headers })).body['areas']).toEqual([]);
  });
});
