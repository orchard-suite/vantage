/**
 * Explain with Sprout on an approval that waits in another system: one press
 * tells what the change does, what goes away, and why it was asked, for a
 * person who holds its yes. The hub's own approval page asks from the copy
 * it keeps of what waits on the reader (catalog/waits.ts). The system that
 * owns the approval asks from its own page, as the person signed in there,
 * and hands over what that page shows them; the story of the work behind it
 * is the hub's to add, as that person may see it. The words are kept with
 * their facts (kept-words.ts), so both pages read the same ones while the
 * facts are the same.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { goLink } from '../go/acts.ts';
import { askedChange, type AskedChange } from '../catalog/approval-asked.ts';
import { keptApproval } from '../catalog/waits.ts';
import { allowance, refusal } from '../revise/limits.ts';
import { sproutConfigured } from '../sprout/credential.ts';
import { approvalFacts, type ApprovalHeld } from './approval-facts.ts';
import { APPROVAL_JOB, readApproval } from './approval-words.ts';
import { writePlain, type ExplainRun } from './explain-write.ts';
import { askedWords, keptWords, pressWords, wordsPass, type Shelf } from './kept-words.ts';
import type { ApprovalText, ApprovalWords } from './summary-shape.ts';

const EXPLAINS: Shelf<ApprovalText, ApprovalHeld> = {
  table: 'approval_summaries',
  subject: 'subject',
  held: 'held',
  open: 'org_id, subject, print',
  failed: 'approval.explain.failed',
  days: 90,
  write: (ctx, w, o) => writePlain<ApprovalText>(ctx, { orgId: w.org_id, userId: w.user_id }, o, APPROVAL_JOB, w.facts, (text) => readApproval(text, w.facts, w.held), 'approval'),
};

/** Where a reader of an approval's page elsewhere asks Sprout more: a conversation here with that page in hand. */
export const askMore = (ctx: AppContext, page: string | undefined): string => goLink(ctx.config.PUBLIC_URL, 'ask', page && /^https?:\/\//.test(page) ? { url: page } : {});

/** Refuses who may not have words at all, so a page that asks may leave the line out: an agent, a hub with no Sprout, and a person an admin turned it off for. */
async function mayExplain(ctx: AppContext, p: Principal): Promise<void> {
  if (p.agent) throw new HttpError(403, "an explanation is a person's press on an approval's page; an agent reads the change itself");
  if (!sproutConfigured(ctx.config)) throw new HttpError(404, 'this hub has no Sprout to explain an approval');
  const a = await allowance(ctx.db, ctx.config, p.orgId, p.userId);
  const refused = a.blocked ? refusal(a) : undefined;
  if (refused) throw refused;
}

/**
 * The words on one approval. A press writes them when none hold; without
 * one, only words that still hold are answered, with no model call. `change`
 * is what the system that owns it tells of it; left out, the hub reads its
 * own copy of what waits on the caller.
 */
export async function explainApproval(ctx: AppContext, p: Principal, key: string, o: { readonly press: boolean; readonly change?: AskedChange; readonly page?: string }): Promise<ApprovalWords> {
  await mayExplain(ctx, p);
  const own = o.change ? undefined : await keptApproval(ctx, p, key);
  const change = o.change ?? (own && askedChange(own));
  if (!change) throw new HttpError(404, 'no change with a plan waits on you by that name');
  const { text, held, print } = await approvalFacts(ctx, p, change);
  const asked = { subject: key, print, facts: text, held };
  return { ...(await (o.press ? pressWords(ctx, EXPLAINS, p, asked) : keptWords(ctx, EXPLAINS, p.orgId, asked))), more: askMore(ctx, o.page ?? own?.url) };
}

/** How one ask stands, for whoever holds its id: it was given only to people whose facts were the same. */
export const explainAsked = (ctx: AppContext, p: Principal, ask: string): Promise<ApprovalWords> => askedWords(ctx, EXPLAINS, p.orgId, ask);

/** Writes the explanations that wait. */
export const approvalPass = (ctx: AppContext, o: ExplainRun): Promise<number> => wordsPass(ctx, EXPLAINS, o);
