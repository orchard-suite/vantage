/** Search, comments, guest links, and the audit list. */
import { searchDecisions } from '../decisions/read.ts';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal, scopedDocument, who } from './common.ts';
import { searchDocuments } from '../search.ts';
import { keepSearch } from '../searches/keep.ts';
import { asideAmong } from '../pages/aside.ts';
import { staleAmong } from '../pages/read.ts';
import { commentOn, deleteComment, listComments, onDocument, onRecord, publicComment, resolveComment } from '../comments.ts';
import { DocumentComment, EDIT_BODY, postShared, RecordComment, Settle } from '../page-comments/post.ts';
import { ruleEdit } from '../page-comments/edits.ts';
import { labelled } from '../page-comments/threads.ts';
import { documentReaders, editComment, recordMentionScope } from '../mentions.ts';
import { mentionScope } from './review.ts';
import { createGuestLink, guestLinksAllowed, listGuestLinks, publicGuestLink, revokeGuestLink, PASSCODE_MIN } from '../guest.ts';
import { listAudit } from '../audit.ts';
import { mayWrite, requireWorkspace } from '../authz.ts';
import { requireRoom } from '../roles.ts';
import { forbidden } from '../http.ts';
import { overrides } from '../roles.ts';

const DOC = '/workspaces/:workspace/documents/:doc';
const RECORD = '/decisions/:ref';
const TEXT = z.string().min(1).max(10_000);

export function collabRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/search', summary: 'Full-text search across names, subtitles, facts, descriptions, questions, and view titles (hits), and decision records (decisions), scoped to the spaces the caller owns or was shared', tag: 'search', query: ['q', 'limit'] });
  app.get('/search', async (c) => {
    const p = principal(c);
    const q = c.req.query('q') ?? '';
    const limit = Number(c.req.query('limit') ?? 20);
    const [hits, decisions] = await Promise.all([searchDocuments(ctx.dbRead, p, q, limit), searchDecisions(ctx, p, q, limit)]);
    const found = hits.map((h) => `${h.workspaceSlug}/${h.documentSlug}`);
    const [stale, aside] = await Promise.all([staleAmong(ctx, p, found), asideAmong(ctx, p, found)]);
    ctx.log.info('search', { userId: p.userId, hits: hits.length, decisions: decisions.length });
    await keepSearch(ctx, p, { door: 'api', query: q, found: hits.length + decisions.length > 0, at: { kind: 'root' } });
    const marked = hits.map((h) => {
      const at = `${h.workspaceSlug}/${h.documentSlug}`;
      const why = stale.get(at);
      return { ...h, ...(why ? { stale: why.map((r) => r.line) } : {}), ...(aside.has(at) ? { aside: aside.get(at) } : {}) };
    });
    return c.json({ query: q, hits: marked, decisions });
  });

  reg.add({ method: 'get', path: `${DOC}/comments`, summary: 'Comments on a document; ?view= and ?open=true filter. One on a part of it carries the part in anchor, and in place whether the last save still held it (found, changed, or null where the hub cannot read it)', tag: 'comments', params: ['workspace', 'doc'], query: ['view', 'open'], auth: 'viewer' });
  app.get(`${DOC}/comments`, async (c) => {
    const { p, workspace, document } = await scopedDocument(ctx, c, 'viewer');
    const rows = await listComments(ctx.db, onDocument(document.id), { view: c.req.query('view'), open: c.req.query('open') === 'true' });
    return c.json({ comments: await labelled(ctx.db, p, rows), canEdit: workspace.role !== 'viewer' });
  });

  reg.add({ method: 'post', path: `${DOC}/comments`, summary: 'Add a comment to a document, a view, or boxes in a view, or a reply to one. <@id> or <@email> in the text mentions a person who can read the document (see .../people) and tells them; a mention of anyone else is refused with 400', tag: 'comments', params: ['workspace', 'doc'], body: { text: 'markdown; <@id> mentions a person', view: 'optional view id', targets: 'optional box ids (nodes and groups) in the view', replyTo: 'optional: the comment this answers; a reply sits where its thread does', anchor: 'optional: the part it is on, as { kind: passage | box | line | slide }; a passage names its page in view', edit: EDIT_BODY }, auth: 'viewer', responses: { '201': 'created; mentions lists the user ids it names', '400': 'a mention names someone who cannot read the document, or the edit is to words that are not there' } });
  app.post(`${DOC}/comments`, async (c) => {
    const s = await scopedDocument(ctx, c, 'viewer');
    const { comment } = await postShared(ctx, s.p, actor(s.p), mentionScope(s), await body(c, DocumentComment));
    return c.json(publicComment(comment), 201);
  });

  reg.add({ method: 'patch', path: `${DOC}/comments/:comment`, summary: 'Edit the text of a comment; only people it newly mentions are told', tag: 'comments', params: ['workspace', 'doc', 'comment'], body: { text: 'markdown; <@id> mentions a person' }, auth: 'viewer', responses: { '200': 'changed', '400': 'a mention names someone who cannot read the document' } });
  app.patch(`${DOC}/comments/:comment`, async (c) => {
    const s = await scopedDocument(ctx, c, 'viewer');
    const input = await body(c, z.object({ text: TEXT }));
    const existing = await commentOn(ctx.db, onDocument(s.document.id), c.req.param('comment'));
    if (existing && existing.author_user_id !== s.p.userId && !overrides(s.p)) throw forbidden('only the author may edit a comment');
    return c.json(publicComment((await editComment(ctx, actor(s.p), mentionScope(s), c.req.param('comment'), input.text)).comment));
  });

  reg.add({ method: 'post', path: `${DOC}/comments/:comment/resolve`, summary: 'Resolve (or reopen with {"resolved": false}) a comment', tag: 'comments', params: ['workspace', 'doc', 'comment'], body: { resolved: 'true or false', note: 'optional: what came of it, in a line, which stays in sight when the thread folds away' }, auth: 'viewer' });
  app.post(`${DOC}/comments/:comment/resolve`, async (c) => {
    const { p, document } = await scopedDocument(ctx, c, 'viewer');
    const input = await body(c, Settle);
    return c.json(publicComment(await resolveComment(ctx.db, ctx.log, actor(p), onDocument(document.id), c.req.param('comment'), input.resolved, input.note)));
  });

  reg.add({ method: 'post', path: `${DOC}/comments/:comment/edit`, summary: 'Accept or decline the edit a comment proposes. Accepting saves it as the caller\'s change and settles the thread', tag: 'comments', params: ['workspace', 'doc', 'comment'], body: { accept: 'true or false' }, auth: 'author', responses: { '200': 'the comment, ruled on', '409': 'it was ruled on already, or the words it changes are no longer there' } });
  app.post(`${DOC}/comments/:comment/edit`, async (c) => {
    const s = await scopedDocument(ctx, c, 'author');
    const { accept } = await body(c, z.object({ accept: z.boolean() }).strict());
    return c.json(publicComment(await ruleEdit(ctx, s.p, actor(s.p), mentionScope(s), c.req.param('comment'), accept)));
  });

  reg.add({ method: 'delete', path: `${DOC}/comments/:comment`, summary: 'Delete a comment', tag: 'comments', params: ['workspace', 'doc', 'comment'], auth: 'author', responses: { '204': 'deleted' } });
  app.delete(`${DOC}/comments/:comment`, async (c) => {
    const { p, document } = await scopedDocument(ctx, c, 'author');
    await deleteComment(ctx.db, ctx.log, actor(p), onDocument(document.id), c.req.param('comment'));
    return c.body(null, 204);
  });

  // A record takes the same comments a document does (VAN-3022): replies and mentions, with no view or boxes.
  reg.add({ method: 'get', path: `${RECORD}/comments`, summary: 'Comments on a decision record, oldest first; ?open=true keeps the open ones. A reply names the comment it answers in replyTo', tag: 'comments', params: ['ref'], query: ['open'], auth: 'viewer' });
  app.get(`${RECORD}/comments`, async (c) => {
    const p = principal(c);
    const s = await recordMentionScope(ctx, p, c.req.param('ref'), 'viewer');
    const rows = await listComments(ctx.db, onRecord(s.record.id), { open: c.req.query('open') === 'true' });
    return c.json({ comments: await labelled(ctx.db, p, rows), canEdit: await mayWrite(ctx, p, s.workspace.slug) });
  });

  reg.add({ method: 'get', path: `${RECORD}/people`, summary: 'People who can read the record, so a comment can mention them as <@id>', tag: 'comments', params: ['ref'], auth: 'viewer' });
  app.get(`${RECORD}/people`, async (c) => {
    const p = principal(c);
    const s = await recordMentionScope(ctx, p, c.req.param('ref'), 'viewer');
    return c.json({ people: (await documentReaders(ctx.db, p.orgId, s.workspace.id)).map((r) => ({ id: r.id, label: r.label })) });
  });

  reg.add({ method: 'post', path: `${RECORD}/comments`, summary: 'Comment on a decision record, or reply to a comment on it. <@id> or <@email> mentions a person who can read the record (see .../people) and tells them; a mention of anyone else is refused with 400', tag: 'comments', params: ['ref'], body: { text: 'markdown; <@id> mentions a person', replyTo: 'optional: the comment this answers', anchor: 'optional: the passage it is on, as { kind: passage }', edit: EDIT_BODY }, auth: 'viewer', responses: { '201': 'created; mentions lists the user ids it names', '400': 'a mention names someone who cannot read the record' } });
  app.post(`${RECORD}/comments`, async (c) => {
    const p = principal(c);
    const s = await recordMentionScope(ctx, p, c.req.param('ref'), 'viewer');
    const { comment } = await postShared(ctx, p, actor(p), s, await body(c, RecordComment));
    return c.json(publicComment(comment), 201);
  });

  reg.add({ method: 'patch', path: `${RECORD}/comments/:comment`, summary: 'Edit the text of a comment on a record; only people it newly mentions are told', tag: 'comments', params: ['ref', 'comment'], body: { text: 'markdown; <@id> mentions a person' }, auth: 'viewer' });
  app.patch(`${RECORD}/comments/:comment`, async (c) => {
    const p = principal(c);
    const s = await recordMentionScope(ctx, p, c.req.param('ref'), 'viewer');
    const input = await body(c, z.object({ text: TEXT }));
    const existing = await commentOn(ctx.db, onRecord(s.record.id), c.req.param('comment'));
    if (existing && existing.author_user_id !== p.userId && !overrides(p)) throw forbidden('only the author may edit a comment');
    return c.json(publicComment((await editComment(ctx, actor(p), s, c.req.param('comment'), input.text)).comment));
  });

  reg.add({ method: 'post', path: `${RECORD}/comments/:comment/resolve`, summary: 'Resolve (or reopen with {"resolved": false}) a comment on a record', tag: 'comments', params: ['ref', 'comment'], body: { resolved: 'true or false', note: 'optional: what came of it, in a line, which stays in sight when the thread folds away' }, auth: 'viewer' });
  app.post(`${RECORD}/comments/:comment/resolve`, async (c) => {
    const p = principal(c);
    const s = await recordMentionScope(ctx, p, c.req.param('ref'), 'viewer');
    const input = await body(c, Settle);
    return c.json(publicComment(await resolveComment(ctx.db, ctx.log, actor(p), onRecord(s.record.id), c.req.param('comment'), input.resolved, input.note)));
  });

  reg.add({ method: 'post', path: `${RECORD}/comments/:comment/edit`, summary: 'Accept or decline the edit a comment on a record proposes. Accepting saves it as the caller\'s change, under the same rules as any change to the record, and settles the thread', tag: 'comments', params: ['ref', 'comment'], body: { accept: 'true or false' }, auth: 'author', responses: { '200': 'the comment, ruled on', '409': 'it was ruled on already, or the words it changes are no longer there' } });
  app.post(`${RECORD}/comments/:comment/edit`, async (c) => {
    const p = principal(c);
    const s = await recordMentionScope(ctx, p, c.req.param('ref'), 'author');
    const { accept } = await body(c, z.object({ accept: z.boolean() }).strict());
    return c.json(publicComment(await ruleEdit(ctx, p, actor(p), s, c.req.param('comment'), accept)));
  });

  reg.add({ method: 'delete', path: `${RECORD}/comments/:comment`, summary: 'Delete a comment on a record, with its replies', tag: 'comments', params: ['ref', 'comment'], auth: 'author', responses: { '204': 'deleted' } });
  app.delete(`${RECORD}/comments/:comment`, async (c) => {
    const p = principal(c);
    const s = await recordMentionScope(ctx, p, c.req.param('ref'), 'author');
    await deleteComment(ctx.db, ctx.log, actor(p), onRecord(s.record.id), c.req.param('comment'));
    return c.body(null, 204);
  });

  reg.add({ method: 'get', path: `${DOC}/guest-links`, summary: 'Guest links of a document', tag: 'guest-links', params: ['workspace', 'doc'], auth: 'author' });
  app.get(`${DOC}/guest-links`, async (c) => {
    const { document } = await scopedDocument(ctx, c, 'author');
    return c.json({ guestLinks: (await listGuestLinks(ctx.db, document.id)).map(publicGuestLink) });
  });

  reg.add({ method: 'post', path: `${DOC}/guest-links`, summary: 'Create a signed guest link with expiry and optional passcode and view', tag: 'guest-links', params: ['workspace', 'doc'], body: { expiresInHours: 'default 168', passcode: `optional, ${PASSCODE_MIN} characters or more`, view: 'optional view id to limit to' }, auth: 'author', responses: { '201': 'created with url' } });
  app.post(`${DOC}/guest-links`, async (c) => {
    const { p, workspace, document } = await scopedDocument(ctx, c, 'author');
    if (!guestLinksAllowed(ctx.config, workspace)) throw forbidden(ctx.config.GUEST_LINKS ? 'guest links are disabled for this space' : 'guest links are turned off on this hub');
    const input = await body(c, z.object({ expiresInHours: z.number().min(1).max(24 * 365).default(168), passcode: z.string().min(PASSCODE_MIN).max(100).optional(), view: z.string().optional() }));
    const { row, token } = await createGuestLink(ctx.db, ctx.log, ctx.config.SESSION_SECRET, { orgId: p.orgId, documentId: document.id, viewId: input.view, createdBy: p.userId, expiresAt: new Date(Date.now() + input.expiresInHours * 3_600_000), passcode: input.passcode }, p.surface);
    return c.json({ ...publicGuestLink(row), url: `${ctx.config.PUBLIC_URL}/g/${token}` }, 201);
  });

  reg.add({ method: 'delete', path: `${DOC}/guest-links/:link`, summary: 'Revoke a guest link', tag: 'guest-links', params: ['workspace', 'doc', 'link'], auth: 'author', responses: { '204': 'revoked' } });
  app.delete(`${DOC}/guest-links/:link`, async (c) => {
    const { p, document } = await scopedDocument(ctx, c, 'author');
    await revokeGuestLink(ctx.db, ctx.log, p.orgId, document.id, c.req.param('link'), who(p), p.surface);
    return c.body(null, 204);
  });

  reg.add({ method: 'get', path: '/audit', summary: 'Audit entries, newest first; admins see the org, authors see their space with ?workspace=', tag: 'audit', query: ['workspace', 'target', 'limit', 'before'] });
  app.get('/audit', async (c) => {
    const p = principal(c);
    const limit = Number(c.req.query('limit') ?? 100);
    const before = c.req.query('before') ? new Date(c.req.query('before')!) : undefined;
    const workspace = c.req.query('workspace');
    if (workspace) {
      const ws = await requireWorkspace(ctx.db, p, workspace, 'author');
      const docIds = (await ctx.db.query<{ id: string }>('select id from documents where workspace_id = $1', [ws.id])).map((d) => d.id);
      const rows = (await listAudit(ctx.db, p.orgId, p.userId, true, { limit: 500, ...(before ? { before } : {}) })).filter((r) => r.target === `workspace:${ws.id}` || docIds.some((d) => r.target === `document:${d}`)).slice(0, limit);
      return c.json({ audit: rows });
    }
    requireRoom(p, 'changes', 'read');
    return c.json({ audit: await listAudit(ctx.db, p.orgId, p.userId, overrides(p), { limit, ...(c.req.query('target') ? { target: c.req.query('target')! } : {}), ...(before ? { before } : {}) }) });
  });

  return app;
}

function actor(p: { orgId: string; userId: string; surface: import('../audit.ts').Surface; token?: { id: string } }): { orgId: string; userId: string; who: string; surface: import('../audit.ts').Surface } {
  return { orgId: p.orgId, userId: p.userId, who: p.token ? `${p.userId} via token ${p.token.id}` : p.userId, surface: p.surface };
}
