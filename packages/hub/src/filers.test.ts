/** Who files into a space's request kind (VAN-2027): its members and the filers it names, every way in, and a filer opens nothing else. */
import { describe, expect, test } from 'bun:test';
import { headVersionOf, spaceSettings, world } from './testing.ts';
import { HttpError } from './http.ts';
import { accessibleWorkspaces, memberWorkspaces } from './authz.ts';
import { documentReaders } from './mentions.ts';
import { accessOf } from './indexing/access.ts';
import { grantUser } from './library/invites.ts';
import { attach, note, put } from './tracking/write.ts';
import { findItem } from './tracking/access.ts';
import { cardOf } from './tracking/read.ts';
import { agent } from './mcp/testing.ts';

const ASKS = `title: Shop requests
kind: { prefix: ASK, name: Shop requests, base: request }
views: []
`;

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

const shop = world(async (t) => {
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const cy = await t.bearer('cy');
  const ws = ((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) })).body) as { slug: string; id: string };
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: ASKS }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  return { ada, bob, cy, ws, wsId };
});

async function seeded() {
  const t = await shop();
  const { ada, bob, cy, ws, wsId } = t.made;
  const members = (list: { who: string; role: string }[]) => t.json(`/api/v1/workspaces/${ws.slug}/members`, { method: 'PUT', headers: ada.headers, body: JSON.stringify({ members: list }) });
  const door = async () => (await t.ctx.db.query<{ id: string }>("select id from filers where workspace_id = $1 and subject_kind = 'org'", [wsId]))[0]?.id;
  const stands = async (key: string) => (await cardOf(t.ctx, ada.principal, await findItem(t.ctx, ada.principal, key))).askerStands;
  return { t, ada, bob, cy, slug: ws.slug, wsId, members, door, stands };
}

describe('filers', () => {
  test("a space's first request kind opens its door to the organization, and its owner closes it", async () => {
    const { t, ada, bob, slug, wsId, door, stands } = await seeded();
    const open = await door();
    expect(open).toBeDefined();
    // Through the open door anyone in the organization files, as a filer.
    expect((await put(t.ctx, bob.principal, { kind: 'ASK', title: 'A refund page' }, 'p1')).line).toContain('created ASK-1');
    expect(await stands('ASK-1')).toBe('filer');
    expect((await t.json(`/api/v1/workspaces/${slug}/grants/${open}`, { method: 'DELETE', headers: ada.headers })).status).toBe(204);
    const refused = await refusal(put(t.ctx, bob.principal, { kind: 'ASK', title: 'Another' }, 'p2'));
    expect(refused.status).toBe(403);
    expect(refused.message).toContain('you may not file requests into Shop');
    expect(refused.message).toContain('ask its owner, ada@example.com, to add you as a filer');
    // The request already filed stays, and its asker now stands nowhere.
    expect(await stands('ASK-1')).toBe('neither');
    // Saving the kind again does not open the door again.
    const doc = (await t.ctx.db.query<{ slug: string }>('select slug from documents where workspace_id = $1', [wsId]))[0]!.slug;
    expect((await t.json(`/api/v1/workspaces/${slug}/documents/${doc}`, { method: 'PUT', headers: ada.headers, body: JSON.stringify({ yaml: ASKS.replace('Shop requests', 'Shop asks'), expectedVersion: await headVersionOf(t, slug, doc) }) })).status).toBeLessThan(300);
    expect(await door()).toBeUndefined();
    // The organization is granted filer again, and the door is open.
    const org = ada.principal.orgId;
    expect((await t.json(`/api/v1/workspaces/${slug}/grants`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ role: 'filer', subjectKind: 'org', subjectId: org }) })).status).toBe(201);
    expect((await put(t.ctx, bob.principal, { kind: 'ASK', title: 'Another' }, 'p3')).line).toContain('created ASK-2');
  });

  test('a named filer files every way in, and the space opens nothing else to them', async () => {
    const { t, ada, bob, cy, slug, wsId, members, door, stands } = await seeded();
    await t.json(`/api/v1/workspaces/${slug}/grants/${await door()}`, { method: 'DELETE', headers: ada.headers });
    expect((await members([{ who: 'bob@example.com', role: 'filer' }, { who: 'cy@example.com', role: 'viewer' }])).status).toBe(200);
    expect((await put(t.ctx, bob.principal, { kind: 'ASK', title: 'A refund page' }, 'p1')).line).toContain('created ASK-1');
    expect((await put(t.ctx, cy.principal, { kind: 'ASK', title: 'A gift card page' }, 'p2')).line).toContain('created ASK-2');
    expect(await stands('ASK-1')).toBe('filer');
    expect(await stands('ASK-2')).toBe('member');
    // The request page opens to a filer and a member, and refuses anyone else with whom to ask.
    expect((await t.app.request(`/request/${slug}`, { headers: bob.headers })).status).toBe(200);
    expect((await t.app.request(`/request/${slug}`, { headers: cy.headers })).status).toBe(200);
    const dan = await t.bearer('dan');
    expect((await t.app.request(`/request/${slug}`, { headers: dan.headers })).status).toBe(403);
    // A filer files with a title and a body only; triage sets the rest.
    expect((await refusal(put(t.ctx, bob.principal, { kind: 'ASK', title: 'Sized', labels: { size: 'small' } }, 'p3'))).message).toContain('its labels are set in triage');
    // No list, readers list, or index opens the space to a filer; they see their own request as its asker.
    expect((await accessibleWorkspaces(t.ctx.db, bob.principal)).some((w) => w.id === wsId)).toBe(false);
    expect((await memberWorkspaces(t.ctx.db, bob.principal)).some((w) => w.id === wsId)).toBe(false);
    expect((await documentReaders(t.ctx.db, ada.principal.orgId, wsId)).map((r) => r.email)).not.toContain('bob@example.com');
    await t.ctx.db.query("update users set object_id = '00000000-0000-4000-8000-00000000000b' where id = $1", [bob.principal.userId]);
    await t.ctx.db.query("update users set object_id = '00000000-0000-4000-8000-00000000000c' where id = $1", [cy.principal.userId]);
    const index = await accessOf(t.ctx.db, { id: wsId, org_id: ada.principal.orgId, kind: 'team', owner_user_id: ada.principal.userId });
    expect(index.members).toContain('00000000-0000-4000-8000-00000000000c');
    expect(index.members).not.toContain('00000000-0000-4000-8000-00000000000b');
    expect((await findItem(t.ctx, bob.principal, 'ASK-1')).item.title).toBe('A refund page');
    expect((await refusal(findItem(t.ctx, bob.principal, 'ASK-2'))).status).toBe(404);
    // An asker who cannot write the space adds a note and a file to their own request, and to no other (VAN-3155 point 12).
    expect((await note(t.ctx, bob.principal, 'ASK-1', 'A screenshot of the error', 'n1')).line).toContain('noted on ASK-1');
    expect((await attach(t.ctx, bob.principal, 'ASK-1', { name: 'error.png', contentType: 'image/png', body: new Uint8Array([1, 2, 3]) }, 'f1')).line).toContain('attached error.png to ASK-1');
    expect((await refusal(note(t.ctx, cy.principal, 'ASK-1', 'Not mine', 'n2'))).status).toBe(403);
    // The Members page and the API list the filer beside the members.
    const roster = (await t.json(`/api/v1/workspaces/${slug}`, { headers: ada.headers })).body['grants'] as { role: string; subject_id: string }[];
    expect(roster.find((g) => g.subject_id === bob.principal.userId)?.role).toBe('filer');
    expect((await spaceSettings(t, slug, ada.headers)).members?.roles).toContain('filer');
  });

  test('a subject holds one role: a filer and a grant take each other\'s place, and an invite never lowers one', async () => {
    const { t, cy, slug, wsId, members } = await seeded();
    const roles = async (userId: string) => [
      ...(await t.ctx.db.query<{ role: string }>("select role from grants where workspace_id = $1 and subject_kind = 'user' and subject_id = $2", [wsId, userId])).map((r) => r.role),
      ...(await t.ctx.db.query<{ id: string }>("select id from filers where workspace_id = $1 and subject_kind = 'user' and subject_id = $2", [wsId, userId])).map(() => 'filer'),
    ];
    await members([{ who: 'cy@example.com', role: 'viewer' }]);
    await grantUser(t.ctx.db, cy.principal.orgId, wsId, cy.principal.userId, 'filer');
    expect(await roles(cy.principal.userId)).toEqual(['viewer']);
    await members([{ who: 'cy@example.com', role: 'filer' }]);
    expect(await roles(cy.principal.userId)).toEqual(['filer']);
    await members([{ who: 'cy@example.com', role: 'author' }]);
    expect(await roles(cy.principal.userId)).toEqual(['author']);
    // An invite to an address not yet signed in names a filer on its first sign-in.
    expect((await t.json(`/api/v1/workspaces/${slug}/invites`, { method: 'POST', headers: (await t.bearer('ada')).headers, body: JSON.stringify({ email: 'eve@example.com', role: 'filer' }) })).status).toBe(201);
    const eve = await t.bearer('eve');
    expect(await roles(eve.principal.userId)).toEqual(['filer']);
  });
  test("a filer's agent files a title-and-body request through vantage_write, and setting what triage sets is refused", async () => {
    const { t, bob, stands } = await seeded();
    const hub = await agent(t, bob.headers);
    const filed = await hub.call('vantage_write', { writes: [{ address: 'ASK', text: '---\ntitle: A refund page\n---\n\nCustomers ask for one.\n' }] });
    expect(filed).toContain('ASK-1');
    expect(await stands('ASK-1')).toBe('filer');
    for (const [field, head] of [['labels', 'labels:\n  size: small'], ['owner', 'owner: bob@example.com'], ['scope', 'scope: program:shop']] as const) {
      const refused = (await hub.attempt('vantage_write', { writes: [{ address: 'ASK', text: `---\ntitle: Set ${field}\n${head}\n---\n\nA body.\n` }] })).text;
      expect(refused).toContain(`its ${field} are set in triage`);
    }
  });
});
