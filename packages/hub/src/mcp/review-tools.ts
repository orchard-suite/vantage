/**
 * The review tools: comments on a document or a record (VAN-3022), who a
 * comment may mention, where the caller was mentioned, reactions on boxes,
 * and voice walkthroughs. Each call runs as the bearer's principal with the same checks as
 * the API.
 */
import { shownDocument } from '../access/narrowing.ts';
import { DATED, nextPage, windowOf, type Dated } from './dated.ts';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { requireWorkspace } from '../authz.ts';

import { badRequest, HttpError } from '../http.ts';
import { BUDGET } from '@vantage/mcp';
import { guardFor } from './run.ts';
import { OUTCOME_MAX } from '../tracking/note-events.ts';
import { listComments, mentionTokens, type CommentRow, type ProposedEdit } from '../comments.ts';
import { documentReaders, listMentions, recordMentionScope, renderMentions, scopeName, settleComment, subjectOf, userLabels, type MentionScope } from '../mentions.ts';
import { addReaction, listReactions, reactionsText, ReactionKindSchema, removeReaction, type ReactionKind } from '../reactions.ts';
import { clockOf } from '../day.ts';
import { Edit, postShared } from '../page-comments/post.ts';
import { anchorLabel } from '../page-comments/contract.ts';
import { listRecordings } from '../recordings.ts';
import { plainText } from '../writing/words-door.ts';

interface On {
  readonly workspace?: string | undefined;
  readonly document?: string | undefined;
  readonly record?: string | undefined;
}

type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };

const text = (t: string, isError = false): ToolResult => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError } : {}) });

export function registerReviewTools(server: McpServer, ctx: AppContext, p: Principal): void {
  const log = ctx.log.child({ surface: 'mcp', userId: p.userId });
  const actor = { orgId: p.orgId, userId: p.userId, who: p.token ? `${p.userId} via token ${p.token.id}` : p.userId, surface: 'mcp' as const, agent: p.agent?.id };
  const guarded = guardFor(log);
  const doc = async (workspace: string, document: string) => {
    const ws = await requireWorkspace(ctx.db, p, workspace, 'viewer');
    const d = await shownDocument(ctx.db, p, ws.id, document);
    if (!d) throw new HttpError(404, `document ${workspace}/${document} not found`);
    return { workspace: ws, document: d };
  };
  const ref = { workspace: z.string().describe('Space slug'), document: z.string().describe('Document slug') };
  // A comment lives on a document or on a record: name one.
  const on = {
    workspace: z.string().optional().describe('Space slug, with document'),
    document: z.string().optional().describe('Document slug'),
    record: z.string().optional().describe('A decision record by citation (SHOP-2001), in place of space and document'),
  };
  const place = async (a: On): Promise<MentionScope> => {
    if (a.record !== undefined) {
      if (a.workspace !== undefined || a.document !== undefined) throw badRequest('name a document (space and document) or a record, not both');
      return recordMentionScope(ctx, p, a.record, 'viewer');
    }
    if (a.workspace === undefined || a.document === undefined) throw badRequest('name a document with space and document, or a record with record');
    const s = await doc(a.workspace, a.document);
    return { workspace: { id: s.workspace.id, slug: s.workspace.slug }, document: s.document };
  };
  const where = (a: On): Record<string, string> => (a.record !== undefined ? { record: a.record } : { workspace: a.workspace ?? '', document: a.document ?? '' });

  /** The words a comment is on, and whether they are still there. */
  const partOf = (c: CommentRow): string => {
    if (!c.anchor || c.anchor.kind === 'box') return c.place === 'changed' ? '\n  its boxes are no longer there' : '';
    const said = JSON.stringify(anchorLabel(c.anchor));
    const words = c.anchor.kind === 'slide' && c.anchor.words ? `, ${JSON.stringify(c.anchor.words)}` : '';
    return c.place === 'changed' ? `\n  its passage changed; it was on ${said}${words}` : `\n  on ${said}${words}`;
  };
  const editOf = (c: CommentRow): string => `${c.edit ? `\n  proposes an edit${c.edit.page ? ` to ${c.edit.page}` : ''}, ${c.edit_state === 'open' ? 'waiting for a yes' : c.edit_state}: ${JSON.stringify(c.edit.old)} -> ${JSON.stringify(c.edit.new)}` : ''}${c.settled ? `\n  settled: ${c.settled}` : ''}`;

  server.registerTool(
    'vantage_comments',
    { description: 'Comments on a document or a decision record, oldest first, a page at a time; open ones by default. A reply names the comment it answers as reply-to. One on a passage quotes it; one whose passage is gone says it changed and shows what it said.', inputSchema: { ...on, view: z.string().optional(), include_resolved: z.boolean().optional(), from: z.number().int().min(0).optional().describe('Skip this many; the answer names the next') } },
    guarded<On & { view?: string | undefined; include_resolved?: boolean | undefined; from?: number | undefined }>('vantage_comments', async (args) => {
      const s = await place(args);
      const all = await listComments(ctx.db, subjectOf(s), { view: args.view, open: !args.include_resolved });
      const settled = new Set(all.filter((c) => c.resolved_at).map((c) => c.id));
      const from = args.from ?? 0;
      const rows = all.slice(from, from + BUDGET.listRows);
      const more = all.length - from - rows.length;
      const labels = await userLabels(ctx.db, rows.flatMap((c) => mentionTokens(c.text)));
      const mentions = (c: (typeof rows)[number]): string => {
        const ids = mentionTokens(c.text);
        return ids.length ? `  mentions=${ids.map((id) => `${labels.get(id) ?? id} <@${id}>`).join(',')}` : '';
      };
      const at = (c: (typeof rows)[number]): string => ('record' in s ? '' : `  view=${c.view_id ?? '-'} boxes=${c.targets.join(',') || '-'}`);
      const lines = rows.map((c) => `${c.id}  ${settled.has(c.reply_to ?? c.id) ? 'settled' : 'open'}${c.reply_to ? `  reply-to=${c.reply_to}` : ''}${at(c)}  by ${c.author_user_id ?? '-'}${c.agent ? ` (${c.agent} for them)` : ''}${mentions(c)}\n${partOf(c)}\n  ${renderMentions(c.text, labels).replace(/\n/g, '\n  ')}${editOf(c)}`);
      if (more > 0) lines.push(`${more} more comment${more === 1 ? '' : 's'}. more: vantage_comments ${JSON.stringify({ ...where(args), ...(args.view ? { view: args.view } : {}), ...(args.include_resolved ? { include_resolved: true } : {}), from: from + rows.length })}`);
      return text(lines.join('\n') || 'no comments');
    }),
  );

  server.registerTool(
    'vantage_comment',
    {
      description:
        'Add a comment to a document, a view, boxes in a view, or a decision record, or reply to one with reply_to. A comment on a passage quotes its words in quote; it stays on them as the text around them changes. To propose a change to the text, send edit with a reply: a person accepts it in one act, and nothing changes until then. A comment on boxes names the view and the ids of the nodes or groups it is about; a comment on a record names the record and no view. To mention a person, write <@id> or <@email> in the text with an id from vantage_people; they are told by the hub. Only people who can read what the comment is on can be mentioned; any other mention refuses the comment.',
      inputSchema: { ...on, text: z.string().describe('The comment; <@id> mentions a person'), view: z.string().optional(), targets: z.array(z.string()).optional().describe('Ids of the nodes or groups in the view the comment is about'), reply_to: z.string().optional().describe('The comment this answers; a reply sits where its thread does'), quote: z.string().min(1).max(8000).optional().describe('The passage it is on, word for word as the page or record reads; with a page, name it in view'), edit: Edit.optional().describe('A change to propose: old is the exact text as vantage_read gives it, there once, and new is what to say instead; page is the file, when it is not the one the thread is on') },
    },
    guarded<On & { text: string; view?: string | undefined; targets?: string[] | undefined; reply_to?: string | undefined; quote?: string | undefined; edit?: ProposedEdit | undefined }>('vantage_comment', async (args) => {
      const r = await postShared(ctx, p, actor, await place(args), { text: args.text, view: args.view, targets: args.targets, replyTo: args.reply_to, quote: args.quote, edit: args.edit });
      return text(`comment ${r.comment.id} added${r.comment.edit ? ', its edit waiting for a person to accept' : ''}${r.notified.length ? `; told ${r.notified.length} mentioned ${r.notified.length === 1 ? 'person' : 'people'}` : ''}${r.said}`);
    }),
  );

  server.registerTool(
    'vantage_resolve_comment',
    { description: 'Settle the thread of a comment on a document or a record after addressing it, or open it again with reopen: true. note says what came of it, and stays in sight when the thread folds away.', inputSchema: { ...on, comment: z.string(), note: z.string().max(OUTCOME_MAX).optional().describe('What came of it, in one line: whoever began the thread is told'), reopen: z.boolean().optional() } },
    guarded<On & { comment: string; note?: string | undefined; reopen?: boolean | undefined }>('vantage_resolve_comment', async (args) => {
      const at = await place(args);
      const plain = args.note?.trim() ? await plainText(ctx, p, `settle:${args.comment}`, { is: 'What came of the comment', text: args.note, max: OUTCOME_MAX }, scopeName(at)) : undefined;
      await settleComment(ctx, actor, at, args.comment, { resolved: !args.reopen, note: plain?.text ?? args.note });
      return text(`comment ${args.comment} ${args.reopen ? 'open again' : 'settled'}${plain?.said ?? ''}`);
    }),
  );

  server.registerTool(
    'vantage_people',
    { description: 'People who can read a document or a decision record, with the id to mention each in a comment as <@id>.', inputSchema: on },
    guarded<On>('vantage_people', async (args) => {
      const s = await place(args);
      const people = await documentReaders(ctx.db, p.orgId, s.workspace.id);
      return text(people.map((r) => `<@${r.id}>  ${r.label}${r.email ? `  ${r.email}` : ''}`).join('\n') || 'nobody');
    }),
  );

  server.registerTool(
    'vantage_mentions',
    { description: 'Comments that mention the person you act for, newest first, each with its record, or its document, view, and boxes, and a link that opens it. from and to keep the days between; a long list answers a page and names the call for the next.', inputSchema: { limit: z.number().int().min(1).max(200).optional(), ...DATED } },
    guarded<{ limit?: number | undefined } & Dated>('vantage_mentions', async (args) => {
      const limit = args.limit ?? 20;
      const found = await listMentions(ctx, p, limit + 1, windowOf(args), args.skip ?? 0);
      const rows = found.slice(0, limit);
      const more = found.length > limit ? `\n${nextPage('vantage_mentions', args.limit ? { limit } : {}, args, rows.length)}` : '';
      return text(rows.map((m) => `${m.commentId}  ${m.resolved ? 'resolved' : 'open'}  ${m.record ?? `${m.workspace}/${m.document} view=${m.view ?? '-'} boxes=${m.targets.join(',') || '-'}`}  by ${m.authorLabel ?? '-'}  ${clockOf(m.createdAt)}\n  ${m.text.replace(/\n/g, '\n  ')}\n  ${m.link}`).join('\n') + more || 'no mentions');
    }),
  );

  server.registerTool(
    'vantage_reactions',
    {
      description:
        'Reactions on boxes from review sessions: up (thumbs up), wrong (looks wrong), question. list shows each box with its counts and who, most flagged first; a box marked orphaned is no longer in the view. add puts your reaction on a box (wrong takes an optional sentence and also files a comment on the box); remove takes it off.',
      inputSchema: {
        ...ref,
        action: z.enum(['list', 'add', 'remove']),
        view: z.string().optional().describe('View id; filters list, required for add and remove'),
        box: z.string().optional().describe('Box id (node or group) in the view; for add and remove'),
        kind: ReactionKindSchema.optional().describe('up, wrong, or question; for add and remove'),
        text: z.string().optional().describe('For add with wrong: the sentence for its comment'),
      },
    },
    guarded<{ workspace: string; document: string; action: 'list' | 'add' | 'remove'; view?: string | undefined; box?: string | undefined; kind?: ReactionKind | undefined; text?: string | undefined }>('vantage_reactions', async (args) => {
      const s = await doc(args.workspace, args.document);
      if (args.action === 'list') return text(reactionsText(await listReactions(ctx, s.document, p.userId, args.view)));
      if (!args.view || !args.box || !args.kind) return text('view, box, and kind are required for add and remove', true);
      if (args.action === 'remove') {
        const removed = await removeReaction(ctx, actor, s.document.id, { view: args.view, box: args.box, kind: args.kind });
        return text(removed ? `removed ${args.kind} from ${args.view}/${args.box}` : `you had no ${args.kind} on ${args.view}/${args.box}`);
      }
      const r = await addReaction(ctx, actor, { workspace: s.workspace, document: s.document }, { view: args.view, box: args.box, kind: args.kind, ...(args.text !== undefined ? { text: args.text } : {}) });
      if (!r.added) return text(`you already had ${args.kind} on ${args.view}/${args.box}`);
      return text(`added ${args.kind} on ${args.view}/${args.box}${r.comment ? `; filed comment ${r.comment.id}` : ''}`);
    }),
  );

  server.registerTool(
    'vantage_recordings',
    { description: 'Voice walkthroughs recorded over a document: per recording its view, length, steps, author, and whether it was made on an older version. Recording and playback happen in the hub viewer.', inputSchema: { ...ref, view: z.string().optional() } },
    guarded<{ workspace: string; document: string; view?: string | undefined }>('vantage_recordings', async (args) => {
      const { document: d } = await doc(args.workspace, args.document);
      const rows = await listRecordings(ctx.db, d.id, { view: args.view });
      const len = (ms: number): string => `${Math.floor(ms / 60_000)}:${String(Math.round((ms % 60_000) / 1000)).padStart(2, '0')}`;
      return text(rows.map((r) => `${r.id}  view=${r.view_id}  ${len(r.duration_ms)}  ${r.timeline.length} steps  by ${r.author_user_id ?? '-'}  ${r.version_id === d.head_version_id ? 'current version' : `older version ${r.version_id}`}  ${clockOf(r.created_at)}`).join('\n') || 'no recordings');
    }),
  );
}
