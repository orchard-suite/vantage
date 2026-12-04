/**
 * What the Desk reads for a person (VAN-5017): their own work (My work,
 * VAN-3024), which waiting items are proposals, the mentions they have not
 * answered, and the items of theirs a release carried or a proof owes. Every
 * list reads through find or the mentions, so a row is one the reader may see.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { mine, type Mine } from '../tracking/mine.ts';
import { find } from '../tracking/read.ts';
import { kindByPrefix } from '../tracking/kinds.ts';
import { isProposal } from '../tracking/proposal.ts';
import { isInsight } from '../insights/insight.ts';
import { listMentions, type MentionItem } from '../mentions.ts';
import { deskQueue, type Desk } from './queue.ts';

/** How long a mention stays on the Desk unanswered. */
export const MENTION_DAYS = 7;

/** The most rows each check list reads. */
const CHECK_PAGE = 20;

/** The keys among these whose kind is a proposal, and those whose kind is an insight, each kind read once. */
async function formKeys(ctx: AppContext, orgId: string, keys: readonly string[]): Promise<{ proposals: Set<string>; insights: Set<string> }> {
  const kinds = new Map<string, 'proposal' | 'insight' | undefined>();
  const proposals = new Set<string>();
  const insights = new Set<string>();
  for (const key of keys) {
    const prefix = key.slice(0, key.lastIndexOf('-'));
    if (!kinds.has(prefix)) {
      const kind = await kindByPrefix(ctx.dbRead, orgId, prefix);
      kinds.set(prefix, !kind ? undefined : isProposal(kind.definition) ? 'proposal' : isInsight(kind.definition) ? 'insight' : undefined);
    }
    const form = kinds.get(prefix);
    if (form === 'proposal') proposals.add(key);
    else if (form === 'insight') insights.add(key);
  }
  return { proposals, insights };
}

/** The open, recent mentions of the reader that they have not replied to in the comment's thread. */
export async function unansweredMentions(ctx: AppContext, p: Principal, now = Date.now()): Promise<MentionItem[]> {
  const recent = (await listMentions(ctx, p)).filter((m) => !m.resolved && now - m.createdAt.getTime() < MENTION_DAYS * 86_400_000);
  if (!recent.length) return [];
  const replied = new Set((await ctx.dbRead.query<{ reply_to: string }>('select reply_to from comments where author_user_id = $1 and reply_to = any($2::text[])', [p.userId, recent.map((m) => m.commentId)])).map((r) => r.reply_to));
  return recent.filter((m) => !replied.has(m.commentId));
}

/** The reader's Desk, with the work it was folded from for the Floor column. With elsewhere false, only the rows the hub holds. */
export async function readDesk(ctx: AppContext, p: Principal, names: (slug: string) => string, opts: { readonly elsewhere?: boolean } = {}): Promise<{ desk: Desk; mine: Mine }> {
  const m = await mine(ctx, p, undefined, opts);
  const [{ proposals, insights }, mentions, unreported, unproven, freed] = await Promise.all([
    formKeys(ctx, p.orgId, m.waiting.rows.map((r) => r.key)),
    unansweredMentions(ctx, p),
    find(ctx, p, { owner: 'me', fact: 'unreported', limit: CHECK_PAGE }),
    find(ctx, p, { owner: 'me', fact: 'unproven', limit: CHECK_PAGE }),
    find(ctx, p, { owner: 'me', fact: 'freed', limit: CHECK_PAGE }),
  ]);
  const desk = deskQueue({ mine: m, proposals, insights, mentions, unreported: unreported.rows, unproven: unproven.rows, freed: freed.rows, names });
  return { desk, mine: m };
}
