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
import { markSensitive } from '../access/narrowing.ts';
import { deleteWorkspace, restoreWorkspace } from '../workspace-lifecycle.ts';
import { runPurge } from '../worker/gc.ts';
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
    const ws = (await t.ctx.db.query<{ level: string; area_of: string; settings: Record<string, unknown> }>("select level, area_of, settings from workspaces where slug = 'shop-legal'"))[0]!;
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

  test('the whole organization reads its Everyone area and nothing else of the space; who writes it follows the space', async () => {
    const { t, ada, bo, cy, dee, area } = await hub();
    const fay = await t.bearer('fay');
    const role = async (p: Principal, slug: string) => (await accessibleWorkspaces(t.ctx.db, p)).find((w) => w.slug === slug)?.role;
    expect((await area(cy.headers, 'Everyone')).status).toBe(403);
    expect(String((await area(bo.headers, 'Everyone', { members: [{ who: 'cy@example.com', role: 'viewer' }] })).body['error'])).toContain('clears nobody by name');
    expect(String((await area(bo.headers, 'everyone')).body['message'])).toContain('opened Everyone in shop as shop-everyone');
    // A Platform admin may too, and a space has one.
    expect(String((await area(ada.headers, 'Everyone')).body['message'])).toContain('nothing changed');
    expect((await t.ctx.db.query("select 1 from workspaces where area_name = 'Everyone'")).length).toBe(1);
    expect([await role(fay.principal, 'shop-everyone'), await role(cy.principal, 'shop-everyone'), await role(bo.principal, 'shop-everyone')]).toEqual(['viewer', 'author', 'author']);
    expect((await t.json('/api/v1/workspaces/shop-everyone/documents', { method: 'POST', headers: cy.headers, body: JSON.stringify({ name: 'How we ship', yaml: SAMPLE_YAML }) })).status).toBe(201);
    await t.json('/api/v1/workspaces/shop/documents', { method: 'POST', headers: cy.headers, body: JSON.stringify({ name: 'Next quarter', yaml: SAMPLE_YAML }) });
    expect((await t.json('/api/v1/workspaces/shop-everyone/documents/how-we-ship', { headers: fay.headers })).status).toBe(200);
    expect((await t.json('/api/v1/workspaces/shop/documents/next-quarter', { headers: fay.headers })).status).toBe(403);
    expect((await t.json('/api/v1/workspaces/shop/areas', { headers: fay.headers })).status).toBe(403);
    // The reader outside the space knows it by the space's name, and no list of theirs holds the space.
    const f = await frameOf(t, fay.headers);
    expect(f.workspaces.filter((w) => w.slug.startsWith('shop')).map((w) => w.name)).toEqual(['Shop (Everyone)']);
    expect(JSON.stringify(f)).not.toContain('shop-tasks');
    // A run that read it still writes elsewhere: it protects nothing.
    await requireWorkspace(t.ctx.db, agentOf(cy.principal), 'shop-everyone', 'viewer');
    await requireWorkspace(t.ctx.db, agentOf(cy.principal), 'shop', 'author');
    // An author added, lowered, or taken off, and a new owner, change who writes it in the same act.
    const members = (list: { who: string; role: string }[]) => t.json('/api/v1/workspaces/shop/members', { method: 'PUT', headers: bo.headers, body: JSON.stringify({ members: list, replace: true }) });
    expect((await members([{ who: 'cy@example.com', role: 'viewer' }, { who: 'fay@example.com', role: 'author' }])).status).toBe(200);
    expect([await role(fay.principal, 'shop-everyone'), await role(cy.principal, 'shop-everyone'), await role(dee.principal, 'shop-everyone')]).toEqual(['author', 'viewer', 'viewer']);
    await t.ctx.db.query("update workspaces set owner_user_id = $1 where slug = 'shop'", [dee.principal.userId]);
    await t.ctx.db.query("delete from grants where subject_id = $1 and workspace_id = (select id from workspaces where slug = 'shop')", [bo.principal.userId]);
    const own = await t.ctx.db.query<{ subject_id: string; starts: boolean }>("select subject_id, starts from grants where role = 'author' and workspace_id = (select id from workspaces where slug = 'shop-everyone')");
    expect(own.map((g) => [g.subject_id, g.starts]).sort()).toEqual([[dee.principal.userId, true], [fay.principal.userId, false]].sort());
    // It takes no grant of its own.
    expect((await t.json('/api/v1/workspaces/shop-everyone/grants', { method: 'POST', headers: ada.headers, body: JSON.stringify({ role: 'author', subjectKind: 'user', subjectId: cy.principal.userId }) })).status).toBe(403);
    // A new name for the space is the one its readers outside it see.
    expect((await t.json('/api/v1/workspaces/shop', { method: 'PATCH', headers: ada.headers, body: JSON.stringify({ name: 'Store' }) })).status).toBe(200);
    expect((await frameOf(t, cy.headers)).workspaces.map((w) => w.name)).toContain('Store');
    expect((await t.ctx.db.query<{ name: string }>("select name from workspaces where slug = 'shop-everyone'"))[0]!.name).toBe('Store (Everyone)');
  });

  test('an author moves a thing into the Everyone area on purpose, kept with who and why; a sensitive thing, a restricted one, or a background run is refused', async () => {
    const { t, bo, cy, area } = await hub();
    const fay = await t.bearer('fay');
    await area(bo.headers, 'Everyone');
    await area(bo.headers, 'Legal', { members: [{ who: 'cy@example.com', role: 'author' }] });
    for (const name of ['How we ship', 'Price list']) await t.json('/api/v1/workspaces/shop/documents', { method: 'POST', headers: cy.headers, body: JSON.stringify({ name, yaml: SAMPLE_YAML }) });
    await t.json('/api/v1/workspaces/shop-legal/documents', { method: 'POST', headers: cy.headers, body: JSON.stringify({ name: 'Supplier contract', yaml: SAMPLE_YAML, as: 'contract' }) });
    const docAt = async (slug: string) => (await documentById(t.ctx.db, (await t.ctx.db.query<{ id: string }>('select id from documents where slug = $1', [slug]))[0]!.id))!;
    const wide = await requireWorkspace(t.ctx.db, cy.principal, 'shop-everyone', 'author');
    const move = async (slug: string, o: { inSession?: boolean; why?: string }) => moveDocument(t.ctx, { orgId: cy.principal.orgId, userId: cy.principal.userId, who: cy.principal.userId, surface: 'api', inSession: o.inSession ?? true, why: o.why }, await docAt(slug), { workspace: wide });
    const why = 'every team asks us how we ship';
    expect((await refusal(move('how-we-ship', {}))).message).toContain('say why the whole organization should read');
    expect((await refusal(move('how-we-ship', { inSession: false, why }))).message).toContain('never a background run');
    expect((await refusal(move('supplier-contract', { why }))).message).toContain('which is restricted');
    // A mark on the thing itself, a folder above it, a page or a section in it, or its space keeps it out.
    const mark = async (kind: string, id: string) => t.ctx.db.query("insert into sensitive_marks (org_id, workspace_id, target_kind, target_id, set_by) select org_id, id, $1, $2, 'x' from workspaces where slug = 'shop'", [kind, id]);
    const prices = await docAt('price-list');
    await t.ctx.db.query("insert into folders (id, org_id, workspace_id, parent_id, name) values ('f1', $1, $2, null, 'Plans'), ('f2', $1, $2, 'f1', '2027')", [prices.org_id, prices.workspace_id]);
    await t.ctx.db.query("update documents set folder_id = 'f2' where id = $1", [prices.id]);
    await t.ctx.db.query("insert into things (id, org_id, kind, home_id, name) values ('p1', $1, 'page', $2, 'pages/a.md'), ('s1', $1, 'section', 'p1', 'terms')", [prices.org_id, prices.id]);
    for (const [kind, id, said] of [['document', prices.id, 'it is marked'], ['folder', 'f1', 'a folder'], ['page', 'p1', 'a page'], ['section', 's1', 'a section'], ['workspace', prices.workspace_id, 'its space']] as const) {
      await mark(kind, id);
      expect((await refusal(move('price-list', { why }))).message).toContain(said);
      await t.ctx.db.query('delete from sensitive_marks');
    }
    expect((await t.json('/api/v1/workspaces/shop/documents/how-we-ship', { headers: fay.headers })).status).toBe(403);
    await move('how-we-ship', { why });
    expect((await t.json('/api/v1/workspaces/shop-everyone/documents/how-we-ship', { headers: fay.headers })).status).toBe(200);
    // An item goes the same way, and any author brings it back.
    await put(t.ctx, cy.principal, { kind: 'TSK', title: 'Publish the price list' }, 'k1');
    expect((await refusal(findItem(t.ctx, fay.principal, 'TSK-1'))).status).toBe(404);
    expect((await refusal(runAction(t.ctx, cy.principal, { item: 'TSK-1', area: 'Everyone' }))).message).toContain('say why');
    await runAction(t.ctx, cy.principal, { item: 'TSK-1', area: 'Everyone', why });
    expect((await findItem(t.ctx, fay.principal, 'TSK-1')).item.key).toBe('TSK-1');
    await runAction(t.ctx, cy.principal, { item: 'TSK-1', area: false });
    expect((await refusal(findItem(t.ctx, fay.principal, 'TSK-1'))).status).toBe(404);
    const kept = await t.ctx.db.query<{ who: string; details: Record<string, string> }>("select who, details from audit where what = 'area.in' and details ? 'why' order by at");
    expect(kept.map((r) => [r.who, r.details['what'], r.details['from'], r.details['why']])).toEqual([[cy.principal.userId, 'how-we-ship', 'shop', why], [cy.principal.userId, 'TSK-1', 'shop', why]]);
    // Nothing there is marked sensitive, and a kind never goes in: its items would all go with it.
    expect((await refusal(markSensitive(t.ctx, cy.principal, { kind: 'workspace', id: wide.id, workspace: wide, label: 'shop-everyone' }, true))).message).toContain('back to its space first');
    expect((await refusal(move('shop-tasks', { why }))).message).toContain('never a kind');
  });

  test('no way out takes a thing from an area: a guest link, a publication, an export, or a bundle, made there or carried in', async () => {
    const { t, bo, area } = await hub();
    const fay = await t.bearer('fay');
    await area(bo.headers, 'Everyone');
    await area(bo.headers, 'Legal');
    await t.json('/api/v1/workspaces/shop/documents', { method: 'POST', headers: bo.headers, body: JSON.stringify({ name: 'Supplier contract', yaml: SAMPLE_YAML }) });
    const bundle = (address: string) => t.json('/api/v1/bundles/partners', { method: 'POST', headers: bo.headers, body: JSON.stringify({ act: 'add', members: [{ address }] }) });
    expect((await t.json('/api/v1/bundles/partners', { method: 'POST', headers: bo.headers, body: JSON.stringify({ act: 'save', name: 'Partners', audience: ['org'] }) })).status).toBeLessThan(300);
    expect((await bundle('shop/supplier-contract')).status).toBeLessThan(300);
    expect((await t.json('/api/v1/workspaces/shop/documents/supplier-contract', { headers: fay.headers })).status).toBe(200);
    // A bundle that held it before it was protected opens it to nobody after.
    await reorganize(t.ctx, bo.principal, { steps: [{ thing: 'shop/supplier-contract', workspace: 'shop-legal', as: 'contract' }] });
    expect((await t.json('/api/v1/workspaces/shop-legal/documents/supplier-contract', { headers: fay.headers })).status).toBe(404);
    expect(String((await bundle('shop-legal/supplier-contract')).body['error'])).toContain('never leaves it');
    for (const slug of ['shop-everyone', 'shop-legal']) {
      const ws = (await t.ctx.db.query<{ level: string; area_of: string; settings: Record<string, unknown> }>('select level, area_of, settings from workspaces where slug = $1', [slug]))[0]!;
      expect(guestLinksAllowed({ GUEST_LINKS: true }, ws)).toBe(false);
      expect((await t.app.request(`/api/v1/workspaces/${slug}/export`, { headers: bo.headers })).status).toBe(403);
      expect((await bundle(slug)).status).toBe(403);
    }
  });

  test('an area goes out of service with its space, and comes back with it', async () => {
    const { t, ada, bo, area } = await hub();
    const fay = await t.bearer('fay');
    await area(bo.headers, 'Everyone');
    await area(bo.headers, 'Legal');
    await t.json('/api/v1/workspaces/shop-everyone/documents', { method: 'POST', headers: bo.headers, body: JSON.stringify({ name: 'How we ship', yaml: SAMPLE_YAML }) });
    await t.json('/api/v1/workspaces/shop/areas/Legal', { method: 'DELETE', headers: bo.headers });
    const seen = async () => (await t.json('/api/v1/workspaces/shop-everyone/documents/how-we-ship', { headers: fay.headers })).status;
    const live = async () => (await t.ctx.db.query<{ slug: string }>("select slug from workspaces where disabled_at is null and slug like 'shop%' order by slug")).map((w) => w.slug);
    expect(await seen()).toBe(200);
    expect((await t.json('/api/v1/workspaces/shop/archive', { method: 'POST', headers: bo.headers })).status).toBe(200);
    expect([await seen(), await live()]).toEqual([404, []]);
    await restoreWorkspace(t.ctx, ada.principal, ada.principal.userId, 'shop');
    expect([await seen(), await live()]).toEqual([200, ['shop', 'shop-everyone']]);
    // Deleted, the space and its areas purge together.
    await deleteWorkspace(t.ctx, ada.principal, ada.principal.userId, 'shop');
    await t.ctx.db.query("update workspaces set purge_after = now() - interval '1 hour' where slug like 'shop%'");
    await runPurge(t.ctx, ada.principal.orgId, { add: () => undefined } as unknown as Parameters<typeof runPurge>[2]);
    expect((await t.ctx.db.query("select 1 from workspaces where slug like 'shop%'")).length).toBe(0);
  });
});
