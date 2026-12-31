/**
 * How a reader keeps their library in order: stars (theirs alone),
 * folders inside a workspace (authors make and fill them, everyone sees
 * them), and invites by email (authors). The home and workspace pages
 * call these from the browser with the session's CSRF token.
 */
import { MemberSchema } from '../workspace-members.ts';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal, scopedDocumentById, who } from './common.ts';
import { requireWorkspace } from '../authz.ts';
import { audit } from '../audit.ts';
import { randomId } from '../crypto.ts';
import { maybe } from '../db/db.ts';
import { HttpError, badRequest, notFound } from '../http.ts';
import { refuseOwnRoster } from '../filers.ts';
import { grantUser, normalEmail, userByEmail, type InviteRow } from '../library/invites.ts';
import { fileDocument } from '../documents/folders.ts';
import { folderTemplateNamed } from '../documents/folder-template.ts';
import { moveInTree, readTree, TreeMoveSchema } from '../documents/tree.ts';
import { alone } from '../areas/area.ts';
import { FOLDER_NAME_MAX, FolderModel, folderLabel } from '../documents/folder-moves.ts';

// A path splits folder names on a slash (VAN-3045), so a name holds none.
const FolderName = z.string().trim().min(1).max(FOLDER_NAME_MAX).refine((n) => !n.includes('/'), 'a folder name holds no slash');

interface FolderRow {
  readonly id: string;
  readonly name: string;
  readonly parent_id: string | null;
  readonly template: string | null;
  readonly created_at: Date;
}

export function libraryRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'put', path: '/documents/:id/star', summary: 'Star a document for yourself', tag: 'library', params: ['id'], auth: 'viewer', responses: { '204': 'starred' } });
  app.put('/documents/:id/star', async (c) => {
    const { p, document } = await scopedDocumentById(ctx, c, 'viewer');
    await ctx.db.query('insert into stars (user_id, document_id) values ($1, $2) on conflict do nothing', [p.userId, document.id]);
    return c.body(null, 204);
  });

  reg.add({ method: 'delete', path: '/documents/:id/star', summary: 'Remove your star', tag: 'library', params: ['id'], auth: 'viewer', responses: { '204': 'unstarred' } });
  app.delete('/documents/:id/star', async (c) => {
    const { p, document } = await scopedDocumentById(ctx, c, 'viewer');
    await ctx.db.query('delete from stars where user_id = $1 and document_id = $2', [p.userId, document.id]);
    return c.body(null, 204);
  });

  const folders = '/workspaces/:workspace/folders';
  reg.add({ method: 'get', path: folders, summary: 'Folders in a space, each with the folder it sits in, how many documents it holds itself, and its page template', tag: 'library', params: ['workspace'], auth: 'viewer' });
  app.get(folders, async (c) => {
    const ws = await requireWorkspace(ctx.db, principal(c), c.req.param('workspace'), 'viewer');
    const rows = await ctx.db.query<FolderRow & { n: string }>('select f.id, f.name, f.parent_id, f.template, f.created_at, count(d.id)::text as n from folders f left join documents d on d.folder_id = f.id where f.workspace_id = $1 group by f.id order by lower(f.name)', [ws.id]);
    return c.json({ folders: rows.map((r) => ({ id: r.id, name: r.name, parent: r.parent_id, documents: Number(r.n), template: r.template, createdAt: r.created_at })) });
  });

  reg.add({ method: 'post', path: folders, summary: 'Make a folder', tag: 'library', params: ['workspace'], body: { name: 'up to 80 characters, unique among the folders beside it', parent: 'the folder it sits in, by id; leave out for the top' }, auth: 'author', responses: { '201': 'created', '409': 'the name is taken' } });
  app.post(folders, async (c) => {
    const p = principal(c);
    const ws = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'author');
    const { name, parent } = await body(c, z.object({ name: FolderName, parent: z.string().min(1).nullish() }));
    const inside = parent ?? null;
    if (inside !== null && !(await maybe(ctx.db, 'select 1 as x from folders where id = $1 and workspace_id = $2', [inside, ws.id]))) throw badRequest('that folder is not in this space');
    if (await maybe(ctx.db, "select 1 as x from folders where workspace_id = $1 and coalesce(parent_id, '') = coalesce($3, '') and lower(name) = lower($2)", [ws.id, name, inside])) throw new HttpError(409, `there is already a folder called ${name}`);
    const id = randomId();
    await ctx.db.query('insert into folders (id, org_id, workspace_id, parent_id, name) values ($1, $2, $3, $4, $5)', [id, p.orgId, ws.id, inside, name]);
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'folder.create', surface: p.surface, target: `workspace:${ws.id}`, details: { folderId: id, name, ...(inside !== null ? { parent: inside } : {}) } });
    return c.json({ id, name, parent: inside, documents: 0 }, 201);
  });

  reg.add({ method: 'patch', path: `${folders}/:folder`, summary: 'Rename a folder, move it into another (parent, by id; null for the top), or set the page template its pages take their fields from and new pages start from (VAN-3046); what it holds goes with it', tag: 'library', params: ['workspace', 'folder'], body: { name: 'the new name', parent: 'the folder it goes in, by id; null for the top', template: 'a page template by name (runbook, shop/release-note), or null to take the one of the folder it sits in' }, auth: 'author', responses: { '400': 'into itself, or no template of that name reaches the space', '409': 'the name is taken there' } });
  app.patch(`${folders}/:folder`, async (c) => {
    const p = principal(c);
    const ws = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'author');
    const input = await body(c, z.object({ name: FolderName.optional(), parent: z.string().min(1).nullable().optional(), template: z.string().min(1).max(200).nullable().optional() }).refine((x) => x.name !== undefined || x.parent !== undefined || x.template !== undefined, 'name a new name, a parent, or a template'));
    const model = await FolderModel.load(ctx.db, p, ws);
    const id = model.locate(`x/${c.req.param('folder')}`);
    const now = model.namesOf(id);
    const parent = input.parent === undefined ? now.slice(0, -1) : input.parent === null ? [] : model.namesOf(model.locate(`x/${input.parent}`));
    const name = input.name ?? now[now.length - 1]!;
    const actor = { orgId: p.orgId, who: who(p), surface: p.surface };
    const moves = input.name !== undefined || input.parent !== undefined;
    if (moves) model.move(id, [...parent, name]);
    if (input.template !== undefined) model.setTemplate(id, await folderTemplateNamed(ctx, p.orgId, ws, input.template ?? ''));
    await ctx.db.transaction((tx) => model.write(tx, actor, ctx.log));
    if (moves) await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'folder.update', surface: p.surface, target: `workspace:${ws.id}`, details: { folderId: id, name, path: folderLabel(model.namesOf(id)) } });
    return c.json({ id, name, path: folderLabel(model.namesOf(id)) });
  });

  reg.add({ method: 'delete', path: `${folders}/:folder`, summary: 'Remove a folder and the folders inside it; their documents stay in the space, outside any folder', tag: 'library', params: ['workspace', 'folder'], auth: 'author', responses: { '204': 'removed' } });
  app.delete(`${folders}/:folder`, async (c) => {
    const p = principal(c);
    const ws = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'author');
    // What it held stands at the top of the space, with no place there yet.
    const rows = await ctx.db.transaction(async (tx) => {
      await tx.query('with recursive tree as (select id from folders where workspace_id = $1 and id = $2 union select f.id from folders f join tree t on f.parent_id = t.id) update documents set place = null where folder_id in (select id from tree)', [ws.id, c.req.param('folder')]);
      return tx.query('delete from folders where workspace_id = $1 and id = $2 returning id', [ws.id, c.req.param('folder')]);
    });
    if (!rows.length) throw notFound('folder');
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'folder.delete', surface: p.surface, target: `workspace:${ws.id}`, details: { folderId: c.req.param('folder') } });
    return c.body(null, 204);
  });

  reg.add({ method: 'put', path: '/documents/:id/folder', summary: 'Move a document into a folder of its space, or out of any (folderId null)', tag: 'library', params: ['id'], body: { folderId: 'a folder id, or null' }, auth: 'author' });
  app.put('/documents/:id/folder', async (c) => {
    const { p, document } = await scopedDocumentById(ctx, c, 'author');
    const { folderId } = await body(c, z.object({ folderId: z.string().min(1).nullable() }));
    if (folderId && !(await maybe(ctx.db, 'select 1 as x from folders where id = $1 and workspace_id = $2', [folderId, document.workspace_id]))) throw badRequest('that folder is not in this document\'s space');
    await fileDocument(ctx.db, document.id, folderId);
    ctx.log.info('document.folder', { documentId: document.id, folderId, by: p.userId });
    return c.json({ id: document.id, folderId });
  });

  const tree = '/workspaces/:workspace/tree';
  reg.add({ method: 'get', path: tree, summary: "A space's tree (VAN-3046): its folders and documents nested to any depth, in their saved order, as the caller may see them. A page that walks a picture, a kind, and a style are left out; what is archived and what is for agents come beside the nodes, by name", tag: 'library', params: ['workspace'], auth: 'viewer', responses: { '200': '{ nodes: [{ key, name, parent, place, slug?, form?, children? }], archived: [...], agents: [...] }' } });
  app.get(tree, async (c) => {
    const p = principal(c);
    return c.json(await readTree(ctx, p, await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'viewer')));
  });

  reg.add({ method: 'post', path: `${tree}/move`, summary: 'Move a folder or a document in the tree, to a place among what is there; no address changes. Into a document nests the thing under that page: a folder takes the page\'s name and holds it first', tag: 'library', params: ['workspace'], body: { thing: 'folder:<id> or document:<id>', into: 'folder:<id>, document:<id>, or null for the top', before: 'the key it goes just before; left out or null for last' }, auth: 'author', responses: { '200': '{ thing, into, path }', '400': 'into itself', '409': 'the name is taken there' } });
  app.post(`${tree}/move`, async (c) => {
    const p = principal(c);
    const ws = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'author');
    return c.json(await moveInTree(ctx, p, ws, await body(c, TreeMoveSchema)));
  });

  const invites = '/workspaces/:workspace/invites';
  reg.add({ method: 'get', path: invites, summary: 'Invites still waiting for their first sign-in', tag: 'workspaces', params: ['workspace'], auth: 'author' });
  app.get(invites, async (c) => {
    const ws = await requireWorkspace(ctx.db, principal(c), c.req.param('workspace'), 'author', { over: 'membership' });
    const rows = await ctx.db.query<InviteRow>('select * from invites where workspace_id = $1 and accepted_at is null order by created_at desc', [ws.id]);
    return c.json({ invites: rows.map((r) => ({ id: r.id, email: r.email, role: r.role, createdAt: r.created_at })) });
  });

  reg.add({ method: 'post', path: invites, summary: 'Invite by email: a grant now when the address has signed in before, else on its first sign-in', tag: 'workspaces', params: ['workspace'], body: { email: 'the address', role: 'filer|stakeholder|viewer|author' }, auth: 'author', responses: { '200': 'granted at once', '201': 'invite waiting' } });
  app.post(invites, async (c) => {
    const p = principal(c);
    const ws = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'author', { over: 'membership' });
    alone(ws);
    const input = await body(c, z.object({ email: z.string().trim().email().max(254), role: MemberSchema.shape.role }));
    refuseOwnRoster(ws, input.role);
    const email = normalEmail(input.email);
    const user = await userByEmail(ctx.db, p.orgId, email);
    if (user) {
      await grantUser(ctx.db, p.orgId, ws.id, user.id, input.role);
      await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'grant.set', surface: p.surface, target: `workspace:${ws.id}`, details: { role: input.role, subjectKind: 'user', subjectId: user.id, via: 'invite' } });
      return c.json({ status: 'granted', email, role: input.role, userId: user.id }, 200);
    }
    const id = randomId();
    await ctx.db.query(
      `insert into invites (id, org_id, workspace_id, email, role, invited_by) values ($1, $2, $3, $4, $5, $6)
       on conflict (workspace_id, email) do update set role = excluded.role, accepted_at = null, invited_by = excluded.invited_by`,
      [id, p.orgId, ws.id, email, input.role, p.userId.startsWith('source:') ? null : p.userId],
    );
    const row = await maybe<{ id: string }>(ctx.db, 'select id from invites where workspace_id = $1 and email = $2', [ws.id, email]);
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'invite.create', surface: p.surface, target: `workspace:${ws.id}`, details: { email, role: input.role } });
    return c.json({ status: 'invited', id: row!.id, email, role: input.role }, 201);
  });

  reg.add({ method: 'delete', path: `${invites}/:invite`, summary: 'Withdraw an invite', tag: 'workspaces', params: ['workspace', 'invite'], auth: 'author', responses: { '204': 'withdrawn' } });
  app.delete(`${invites}/:invite`, async (c) => {
    const p = principal(c);
    const ws = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'author', { over: 'membership' });
    const rows = await ctx.db.query('delete from invites where workspace_id = $1 and id = $2 and accepted_at is null returning email', [ws.id, c.req.param('invite')]);
    if (!rows.length) throw notFound('invite');
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'invite.delete', surface: p.surface, target: `workspace:${ws.id}`, details: { inviteId: c.req.param('invite') } });
    return c.body(null, 204);
  });

  return app;
}
