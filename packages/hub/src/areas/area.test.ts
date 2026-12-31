/** A person's restricted area (VAN-2023): an admin turns it on, only its person opens it, nothing in it leaves, and an agent run that reads it writes nowhere else. */
import { describe, expect, test } from 'bun:test';
import { SAMPLE_YAML, world } from '../testing.ts';
import { accessibleWorkspaces, memberWorkspaces, requireWorkspace } from '../authz.ts';
import type { Principal } from '../auth/principal.ts';
import type { HttpError } from '../http.ts';
import { guestLinksAllowed } from '../guest.ts';
import { moveDocument } from '../documents/move.ts';
import { documentById, headVersion } from '../documents/repo.ts';
import { readPage } from '../documents/pages.ts';
import { openCopy } from './open-copy.ts';
import { unmark } from './mark.ts';
import { movePassage } from '../journal/passage.ts';
import { writeDay } from '../journal/store.ts';
import { receiveTurn, waitingTurns } from '../journal/turns.ts';
import { changesModel } from '../web/changes.ts';
import { createAgent } from '../auth/agents.ts';
import { createToken } from '../auth/tokens.ts';

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

/** Bob's restricted area, turned on by the admin ada, holding his Private plan. */
const restricted = world(async (t) => {
  const ada = await t.bearer('ada', { admin: true });
  const bob = await t.bearer('bob');
  const on = await t.json(`/api/v1/admin/users/${bob.principal.userId}`, { method: 'PATCH', headers: ada.headers, body: JSON.stringify({ area: true }) });
  expect(on.status).toBe(200);
  const slug = String(on.body['area']);
  const area = (await t.ctx.db.query<{ id: string; level: string; owner_user_id: string; area_of: string | null }>('select id, level, owner_user_id, area_of from workspaces where slug = $1', [slug]))[0]!;
  const home = (await t.ctx.db.query<{ slug: string }>("select slug from workspaces where kind = 'personal' and owner_user_id = $1", [bob.principal.userId]))[0]!.slug;
  const made = await t.json(`/api/v1/workspaces/${slug}/documents`, { method: 'POST', headers: bob.headers, body: JSON.stringify({ name: 'Private plan', yaml: SAMPLE_YAML }) });
  expect(made.status).toBe(201);
  const docId = (await t.ctx.db.query<{ id: string }>('select id from documents where workspace_id = $1', [area.id]))[0]!.id;
  return { ada, bob, slug, area, home, docId };
});

async function areaWorld() {
  const t = await restricted();
  return { t, ...t.made };
}

const agentOf = (p: Principal, extra: Partial<Principal> = {}): Principal => ({ ...p, agent: { id: 'agent-1', label: 'An agent' }, run: 'run-1', surface: 'mcp', ...extra });

describe('restricted areas', () => {
  test('an admin turns an area on; only its person opens it, an admin only on purpose and in the audit log, and turning it off and on brings the same area back', async () => {
    const { t, ada, bob, slug, area } = await areaWorld();
    expect(area).toMatchObject({ level: 'restricted', owner_user_id: bob.principal.userId });
    expect(area.area_of).not.toBeNull();
    expect((await memberWorkspaces(t.ctx.db, bob.principal)).some((w) => w.slug === slug)).toBe(true);
    expect((await accessibleWorkspaces(t.ctx.db, ada.principal)).some((w) => w.slug === slug)).toBe(false);
    expect((await refusal(requireWorkspace(t.ctx.db, ada.principal, slug, 'viewer'))).status).toBe(404);
    expect((await refusal(requireWorkspace(t.ctx.db, { ...bob.principal, userId: bob.principal.userId, viewAs: { by: ada.principal.userId } }, slug, 'viewer'))).status).toBe(404);
    const asked = { ...ada.principal, restrictedRead: true as const };
    expect((await requireWorkspace(t.ctx.db, asked, slug, 'viewer')).role).toBe('viewer');
    expect((await refusal(requireWorkspace(t.ctx.db, asked, slug, 'author'))).status).toBe(403);
    const audits = await t.ctx.db.query<{ who: string }>("select who from audit where what = 'restricted.read' and target = $1", [`workspace:${area.id}`]);
    expect(audits.map((a) => a.who)).toEqual([ada.principal.userId]);

    const off = await t.json(`/api/v1/admin/users/${bob.principal.userId}`, { method: 'PATCH', headers: ada.headers, body: JSON.stringify({ area: false }) });
    expect(off.body['area']).toBeNull();
    expect((await memberWorkspaces(t.ctx.db, bob.principal)).some((w) => w.slug === slug)).toBe(false);
    const back = await t.json(`/api/v1/admin/users/${bob.principal.userId}`, { method: 'PATCH', headers: ada.headers, body: JSON.stringify({ area: true }) });
    expect(back.body['area']).toBe(slug);
  });

  test('an area is never placed under a scope, archived, shared, handed over, linked for a guest, or published', async () => {
    const { t, bob, slug, area, docId } = await areaWorld();
    // Its own kind, under no scope, never placed, relabeled, or archived.
    const row = (await t.ctx.db.query<{ kind: string; scope: string | null }>('select kind, scope from workspaces where id = $1', [area.id]))[0]!;
    expect(row).toEqual({ kind: 'area', scope: null });
    for (const place of [{ level: 'general' }, { scope: 'acme' }, { program: 'acme' }]) {
      const put = await t.json(`/api/v1/workspaces/${slug}/scope`, { method: 'PUT', headers: bob.headers, body: JSON.stringify(place) });
      expect(put.status).toBe(400);
      expect(String(put.body['error'])).toContain('is an area, part of its space');
    }
    const archive = await t.json(`/api/v1/workspaces/${slug}/archive`, { method: 'POST', headers: bob.headers });
    expect(archive.status).toBe(400);
    const cy = await t.bearer('cy');
    const grant = await t.json(`/api/v1/workspaces/${slug}/grants`, { method: 'POST', headers: bob.headers, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: cy.principal.userId }) });
    expect(grant.status).toBe(403);
    expect(String(grant.body['error'])).toContain('restricted area');
    const ws = (await t.ctx.db.query<{ level: string; area_of: string; settings: Record<string, unknown> }>('select level, area_of, settings from workspaces where id = $1', [area.id]))[0]!;
    expect(guestLinksAllowed({ GUEST_LINKS: true }, ws)).toBe(false);
    const pub = await t.json(`/api/v1/workspaces/${slug}/publications`, { method: 'POST', headers: bob.headers, body: JSON.stringify({ name: 'Out', document: 'private-plan', formats: ['svg'], target: 'download', config: {}, trigger: { kind: 'manual' } }) });
    expect(pub.status).toBe(403);
    const zip = await t.app.request(`/api/v1/workspaces/${slug}/export`, { headers: bob.headers });
    expect(zip.status).toBe(403);
    const one = await t.app.request(`/api/v1/documents/${docId}/export?format=svg`, { headers: bob.headers });
    expect(one.status).toBe(403);
  });

  test('only its person takes a thing out of an area, in their own session; a background run never does', async () => {
    const { t, ada, bob, home, docId } = await areaWorld();
    const doc = (await documentById(t.ctx.db, docId))!;
    const to = await requireWorkspace(t.ctx.db, bob.principal, home, 'author');
    const actor = { orgId: bob.principal.orgId, userId: bob.principal.userId, who: bob.principal.userId, surface: 'api' as const };
    expect((await refusal(moveDocument(t.ctx, { ...actor, inSession: false }, doc, { workspace: to }))).message).toContain('never a background run');
    expect((await refusal(moveDocument(t.ctx, { ...actor, userId: ada.principal.userId, inSession: true }, doc, { workspace: to }))).message).toContain('only its person');
    const moved = await moveDocument(t.ctx, { ...actor, inSession: true }, doc, { workspace: to });
    expect(moved.workspace_id).toBe(to.id);
  });

  test('an agent finds the area only by name; once its run reads it, the run writes only there until its person clears the mark and says why', async () => {
    const { t, bob, slug, home } = await areaWorld();
    const agent = agentOf(bob.principal);
    expect((await memberWorkspaces(t.ctx.db, agent)).some((w) => w.slug === slug)).toBe(false);
    await requireWorkspace(t.ctx.db, agent, home, 'author');
    await requireWorkspace(t.ctx.db, agent, slug, 'viewer');
    expect((await refusal(requireWorkspace(t.ctx.db, agent, home, 'author'))).message).toContain(`write it in ${slug}`);
    await requireWorkspace(t.ctx.db, agent, slug, 'author');
    // The mark fences where a thing lands, never where it leaves: the marked run still moves a document and a journal passage into the area.
    const made = await t.json(`/api/v1/workspaces/${home}/documents`, { method: 'POST', headers: bob.headers, body: JSON.stringify({ name: 'Pay notes', yaml: SAMPLE_YAML }) });
    expect(made.status).toBe(201);
    const leaving = await requireWorkspace(t.ctx.db, agent, home, 'author', { leaving: true });
    const target = await requireWorkspace(t.ctx.db, agent, slug, 'author');
    const pay = (await t.ctx.db.query<{ id: string }>("select id from documents where slug = 'pay-notes'"))[0]!.id;
    const moved = await moveDocument(t.ctx, { orgId: agent.orgId, userId: agent.userId, who: 'bob', surface: 'mcp', inSession: true }, (await documentById(t.ctx.db, pay))!, { workspace: target });
    expect(moved.workspace_id).toBe(target.id);
    await writeDay(t.ctx, bob.principal, leaving, '2026-12-02', 'Shipped.\n\nThe raise is 4 percent.\n', { revision: undefined, surface: 'api' });
    expect((await movePassage(t.ctx, agent, home, '2026-12-02', 'The raise is 4 percent.')).area.slug).toBe(slug);
    // Another run of the same agent carries no mark.
    await requireWorkspace(t.ctx.db, { ...agent, run: 'run-2' }, home, 'author');
    const area = (await t.ctx.db.query<{ id: string; slug: string; area_of: string | null; owner_user_id: string | null; steward_user_id: string | null }>('select id, slug, area_of, owner_user_id, steward_user_id from workspaces where slug = $1', [slug]))[0]!;
    expect((await refusal(unmark(t.ctx.db, t.ctx.log, { ...agent, background: { kind: 'routine', ref: 'nightly' } }, area, 'done'))).status).toBe(403);
    expect((await refusal(unmark(t.ctx.db, t.ctx.log, agent, area, ' '))).status).toBe(400);
    expect(await unmark(t.ctx.db, t.ctx.log, agent, area, 'the summary holds nothing from the area')).toContain('may write outside');
    await requireWorkspace(t.ctx.db, agent, home, 'author');
    const why = await t.ctx.db.query<{ details: { why: string } }>("select details from audit where what = 'area.unmark'");
    expect(why[0]!.details.why).toBe('the summary holds nothing from the area');
  });

  test("restricted words never reach the open journal: a write into the area marks its run, the run's turn waits apart, and only a read naming the area hands it out, fencing the reader to the area", async () => {
    const { t, bob, slug, area, home } = await areaWorld();
    // A session that only writes into the area holds what it wrote, so its run is marked too.
    const session = agentOf(bob.principal, { run: 'session-9' });
    await requireWorkspace(t.ctx.db, session, slug, 'author');
    expect((await refusal(requireWorkspace(t.ctx.db, session, home, 'author'))).message).toContain(`write it in ${slug}`);
    const ws = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [home]))[0]!.id;
    const words = { source: 'laptop' as const, startedAt: '2026-12-15T16:00:00.000Z', endedAt: '2026-12-15T16:05:00.000Z', prompt: 'Keep the admin login where only I see it', messages: ['Kept it in your restricted area.'] };
    await receiveTurn(t.ctx.db, bob.principal.orgId, bob.principal.userId, ws, { ...words, conversation: 'session-9' });
    await receiveTurn(t.ctx.db, bob.principal.orgId, bob.principal.userId, ws, { ...words, conversation: 'session-8' });
    // The open read leaves the marked turn out and counts it under its area.
    const open = await waitingTurns(t.ctx.db, bob.principal.orgId, bob.principal.userId);
    expect(open.turns.map((x) => x.conversation)).toEqual(['session-8']);
    expect(open.marked).toEqual([{ area: slug, waiting: 1 }]);
    expect((await waitingTurns(t.ctx.db, bob.principal.orgId, bob.principal.userId, 50, area.id)).turns.map((x) => x.conversation)).toEqual(['session-9']);
    // The job names the area to read it, which marks its run: it writes the area's day, never the open one.
    const job = agentOf(bob.principal, { run: 'journal-job-1' });
    await requireWorkspace(t.ctx.db, job, slug, 'viewer');
    expect((await refusal(requireWorkspace(t.ctx.db, job, home, 'author'))).status).toBe(403);
    await requireWorkspace(t.ctx.db, job, slug, 'author');
  });

  test("a mark binds one conversation, never the device: a call naming no run is refused at the area, and a marked conversation's turn is kept apart while another's goes to the open journal", async () => {
    const { t, bob, slug, home } = await areaWorld();
    const agent = await createAgent(t.ctx.db, { orgId: bob.principal.orgId, userId: bob.principal.userId, name: 'journal', client: 'claude-code', host: 'laptop-1' });
    const { plaintext } = await createToken(t.ctx.db, { orgId: bob.principal.orgId, userId: bob.principal.userId, kind: 'personal', name: 'journal on laptop-1', agentId: agent.id });
    const device = { authorization: `Bearer ${plaintext}` };
    // A call that names no conversation would mark every conversation on the laptop: refused, and nothing marked.
    const bare = await t.json(`/api/v1/journal/turns?area=${slug}`, { headers: device });
    expect(bare.status).toBe(403);
    expect(String(bare.body['error'] ?? bare.body['message'] ?? JSON.stringify(bare.body))).toContain('name its conversation');
    expect(await t.ctx.db.query('select run from run_marks')).toEqual([]);
    // Conversation A reads the area; conversation B, on the same device agent, still writes its own space.
    expect((await t.json(`/api/v1/journal/turns?area=${slug}`, { headers: { ...device, 'x-vantage-run': 'session-a' } })).status).toBe(200);
    expect((await refusal(requireWorkspace(t.ctx.db, agentOf(bob.principal, { agent: { id: agent.id, label: 'journal' }, run: 'session-a' }), home, 'author'))).status).toBe(403);
    await requireWorkspace(t.ctx.db, agentOf(bob.principal, { agent: { id: agent.id, label: 'journal' }, run: 'session-b' }), home, 'author');
    // Both turns are kept: A's with its mark, waiting apart; B's in the open read.
    const turn = (conversation: string, at: string) => ({ source: 'laptop', conversation, startedAt: `2026-12-17T${at}:00.000Z`, endedAt: `2026-12-17T${at}:30.000Z`, prompt: 'Where is the admin login?', messages: ['In your restricted area.'] });
    const sent = await Promise.all([turn('session-a', '10:00'), turn('session-b', '10:01')].map((b) => t.json('/api/v1/journal/turns', { method: 'POST', headers: device, body: JSON.stringify(b) })));
    expect(sent.map((r) => [r.status, r.body['kept']])).toEqual([[200, true], [200, true]]);
    const open = (await t.json('/api/v1/journal/turns', { headers: device })).body as { turns: { conversation: string }[]; marked: { area: string; waiting: number }[] };
    expect(open.turns.map((x) => x.conversation)).toEqual(['session-b']);
    expect(open.marked).toEqual([expect.objectContaining({ area: slug, waiting: 1 })]);
    const job = { ...device, 'x-vantage-run': 'journal-job-2' };
    expect(((await t.json(`/api/v1/journal/turns?area=${slug}`, { headers: job })).body as { turns: { conversation: string }[] }).turns.map((x) => x.conversation)).toEqual(['session-a']);
    // A sweep that names no conversation cannot take on A's mark, so it is refused, never handed A's words as open.
    const carry = (headers: Record<string, string>) => t.json('/api/v1/journal/turns/carry', { method: 'POST', headers, body: JSON.stringify({ run: 'session-a' }) });
    expect((await carry(device)).status).toBe(403);
    expect((await carry({ ...device, 'x-vantage-run': 'sweep-1' })).body).toMatchObject({ areas: [slug] });
  });

  test('its person makes an open copy of a restricted document: a document in their own space without the restricted blocks; nobody else, no agent, and no run does', async () => {
    const { t, ada, bob, slug, home } = await areaWorld();
    const yaml = 'title: Week 49\nviews:\n  - { id: report, kind: doc, title: Week 49, file: pages/report.md }\n';
    const page = '# Week 49\n\nShipped the board filter.\n\n::: restricted\nThe raise is 4 percent.\n:::\n\nNext: the plan.\n';
    const made = await t.json(`/api/v1/workspaces/${slug}/documents`, { method: 'POST', headers: bob.headers, body: JSON.stringify({ name: 'Week 49', yaml, pages: { 'pages/report.md': page } }) });
    expect(made.status).toBe(201);
    const id = (await t.ctx.db.query<{ id: string }>("select id from documents where slug = 'week-49'"))[0]!.id;

    expect((await t.json(`/api/v1/documents/${id}/open-copy`, { method: 'POST', headers: ada.headers })).status).toBe(404);
    const doc = (await documentById(t.ctx.db, id))!;
    const area = await requireWorkspace(t.ctx.db, bob.principal, slug, 'author');
    expect((await refusal(openCopy(t.ctx, agentOf(bob.principal), 'bob', area, doc))).status).toBe(403);
    expect((await refusal(openCopy(t.ctx, { ...bob.principal, background: { kind: 'routine', ref: 'r1' } }, 'bob', area, doc))).status).toBe(403);

    const copy = await t.json(`/api/v1/documents/${id}/open-copy`, { method: 'POST', headers: bob.headers });
    expect(copy.status).toBe(201);
    expect(copy.body).toMatchObject({ workspace: home, cut: 1, url: `/w/${home}/week-49` });
    const open = (await documentById(t.ctx.db, String(copy.body['id'])))!;
    expect(await readPage(t.ctx, (await headVersion(t.ctx.db, open))!, 'pages/report.md')).toBe('# Week 49\n\nShipped the board filter.\n\nNext: the plan.\n');
    // The restricted document stays whole, and the copy is in the audit log.
    expect(await readPage(t.ctx, (await headVersion(t.ctx.db, doc))!, 'pages/report.md')).toBe(page);
    expect((await t.ctx.db.query("select 1 as x from audit where what = 'document.open-copy'")).length).toBe(1);
  });
  test('a Platform admin opens an area from the Control room in one click, read only, logged once a session and shown nowhere; below Platform admin no log, list, or person row tells of it (VAN-2039)', async () => {
    const { t, ada, slug, area, docId } = await areaWorld();
    const admin = { 'x-forwarded-user': 'admin@example.com' };
    await t.bearer('admin@example.com', { system: 'platform' });
    const sam = await t.bearer('sam', { system: 'reader' });

    expect((await t.app.request(`/api/v1/workspaces/${slug}/documents`, { headers: admin })).status).toBe(404);
    const opened = await t.app.request(`/admin/a/${slug}/open`, { headers: admin });
    expect(opened.status).toBe(302);
    expect(opened.headers.get('location')).toBe(`/w/${slug}`);
    const cookie = opened.headers.getSetCookie().find((c) => c.startsWith('vantage_areas='))!.split(';')[0]!;
    const inside = { ...admin, cookie };
    expect((await t.app.request(`/api/v1/workspaces/${slug}/documents`, { headers: inside })).status).toBe(200);
    expect((await t.app.request(`/api/v1/workspaces/${slug}/documents`, { method: 'POST', headers: { ...inside, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Nope', yaml: SAMPLE_YAML }) })).status).toBe(403);
    // A cookie names an area for a Platform admin's session only; a System reader's opens nothing.
    expect((await t.app.request(`/api/v1/workspaces/${slug}/documents`, { headers: { ...sam.headers, cookie } })).status).toBe(404);
    expect((await t.app.request(`/admin/a/${slug}/open`, { headers: { ...admin, cookie } })).status).toBe(302);
    const reads = await t.ctx.db.query("select 1 as x from audit where what = 'restricted.read' and target = $1", [`workspace:${area.id}`]);
    expect(reads.length).toBe(1);

    // The log keeps the read for an export; no page shows it, a Platform admin's included.
    const inArea = (rows: { what: string; target: string }[]) => rows.filter((r) => r.what === 'restricted.read' || r.target === `workspace:${area.id}` || r.target === `document:${docId}` || (r.what === 'user.update' && JSON.stringify(r).includes('area')));
    const auditOf = async (h: Record<string, string>) => (await t.json('/api/v1/audit?limit=500', { headers: h })).body['audit'] as { what: string; target: string }[];
    expect(inArea(await auditOf(sam.headers))).toEqual([]);
    const platform = inArea(await auditOf(ada.headers));
    expect(platform.some((r) => r.what === 'restricted.read')).toBe(false);
    expect(platform.length).toBeGreaterThan(0);
    const changes = JSON.stringify(await changesModel(t.ctx, sam.principal.orgId, sam.principal.userId, false, {}));
    expect(changes).not.toContain(slug);
    expect(changes).not.toContain('Private plan');

    const users = async (h: Record<string, string>) => (await t.json('/api/v1/admin/users', { headers: h })).body['users'] as Record<string, unknown>[];
    expect((await users(sam.headers)).some((u) => 'area' in u)).toBe(false);
    expect((await users(ada.headers)).some((u) => u['area'] === slug)).toBe(true);
    expect((await t.app.request(`/admin/a/${slug}/open`, { headers: sam.headers })).status).toBe(403);
  });
});
