/** Comments as every list answers them: each with its author's name and the names of the people it mentions, so a page draws a thread with no other read. */
import type { Db } from '../db/db.ts';
import { mentionTokens, publicComment, type CommentRow, type ProposedEdit } from '../comments.ts';
import { userLabels } from '../mentions.ts';
import type { SharedAnchor } from './locate.ts';
import type { Place } from './places.ts';
import { agentsShown } from '../auth/agents-shown.ts';
import type { AgentShown } from '../auth/agent-shown.ts';
import { SPROUT_AGENT } from '../sprout/agent.ts';
import { askedOf, type Asked } from '../sprout/comment-ask.ts';

/** One comment everyone reads, as the API answers it. */
export interface SharedComment {
  readonly id: string;
  readonly replyTo: string | null;
  readonly view: string | null;
  readonly targets: readonly string[];
  readonly text: string;
  readonly author: string | null;
  readonly authorLabel: string | null;
  /** The agent that wrote it for its author. */
  readonly agent?: string;
  /** Which AI that agent is, or the job it is; none for Sprout, or where nothing says. */
  readonly by?: Pick<AgentShown, 'ai' | 'job'>;
  /** It called Sprout: how that stands. */
  readonly sprout?: Asked;
  readonly mentionLabels: Readonly<Record<string, string>>;
  readonly resolvedAt: string | null;
  readonly resolvedBy: string | null;
  readonly resolvedLabel: string | null;
  readonly settled?: string;
  readonly anchor?: SharedAnchor;
  readonly place?: Place | null;
  readonly edit?: ProposedEdit & { readonly state: 'open' | 'accepted' | 'declined'; readonly by: string | null; readonly at: string | null };
  readonly createdAt: string;
}

/** What a thing's comments answer: them, oldest first, and whether the caller may accept an edit one proposes. */
export interface SharedComments {
  readonly comments: readonly SharedComment[];
  readonly canEdit: boolean;
}

export async function labelled(db: Db, reader: { readonly orgId: string; readonly userId: string }, rows: readonly CommentRow[]): Promise<Record<string, unknown>[]> {
  const refs = rows.flatMap((r) => (r.agent && r.agent !== SPROUT_AGENT.id ? [{ agent: r.agent }] : []));
  const [labels, asked, shown] = await Promise.all([userLabels(db, rows.flatMap((r) => [r.author_user_id, r.resolved_by, ...mentionTokens(r.text)])), askedOf(db, reader, rows), agentsShown(db, reader.orgId, refs)]);
  const by = (r: CommentRow): Pick<SharedComment, 'by'> => {
    if (!r.agent || r.agent === SPROUT_AGENT.id) return {};
    const { ai, job } = shown({ agent: r.agent });
    return { by: { ...(ai ? { ai } : {}), ...(job ? { job } : {}) } };
  };
  const label = (id: string | null): string | null => (id ? (labels.get(id) ?? null) : null);
  return rows.map((r) => ({ ...publicComment(r), ...by(r), ...(asked.has(r.id) ? { sprout: asked.get(r.id) } : {}), authorLabel: label(r.author_user_id), resolvedLabel: label(r.resolved_by), mentionLabels: Object.fromEntries(mentionTokens(r.text).map((id) => [id, label(id) ?? id])) }));
}
