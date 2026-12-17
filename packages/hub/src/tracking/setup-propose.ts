/**
 * A change of a space's setup by an author who does not lead it, kept as a
 * proposal for its leads (VAN-3179 point 2). Nothing is saved: the hub
 * files the change in the space's Proposals list, owned by the space's
 * owner (or its first lead), and the refusal names the leads and the
 * proposal. A lead accepts it, and it lands as their own save; or declines
 * it with a note.
 */
import { stringify } from 'yaml';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { WorkspaceRow } from '../authz.ts';
import { maybe } from '../db/db.ts';
import { leadNames, leads, leadsOf, NotALead } from '../leads.ts';
import { jobKindOf } from './kinds.ts';
import { kindToFile } from './projects.ts';
import { put } from './write.ts';
import type { SetupChange } from './setup-change.ts';

type Space = Pick<WorkspaceRow, 'id' | 'org_id' | 'slug' | 'owner_user_id'>;

/** What a setup change changes, in a person's words: the space's kinds, its boards, its shared saved queries, or its shared dashboards. */
export const setupWhat = (c: Pick<SetupChange, 'do'>): string => (c.do === 'kind' ? 'kinds' : c.do === 'query' ? 'saved queries' : c.do === 'dashboard' ? 'dashboards' : 'boards');

/** The proposal's title, as its leads read it on their Desk. */
function titleOf(c: SetupChange): string {
  if (c.do === 'kind') return c.base ? `Change the ${c.document} list of work in ${c.space}` : `Add a ${c.document} list of work in ${c.space}`;
  if (c.do === 'query') return `Stop sharing the saved query ${c.query} in ${c.space}`;
  if (c.do === 'dashboard') return `Remove the dashboard ${c.dashboard} from ${c.space}`;
  return `${c.remove ? 'Remove' : 'Set'} the ${c.board} board's view ${c.view} in ${c.space}`;
}

/** Files the change as a proposal in the space's Proposals list; answers its key. */
export async function proposeSetup(ctx: AppContext, p: Principal, ws: Space, change: SetupChange): Promise<string> {
  const kind = (await jobKindOf(ctx.db, ws.org_id, { id: ws.id }, 'proposal')) ?? (await kindToFile(ctx, p, `${ws.slug}/proposals`));
  if (!kind) throw new NotALead(ws.slug, setupWhat(change), leadNames(await leadsOf(ctx.db, ws)));
  const all = await leadsOf(ctx.db, ws);
  const owner = all.find((l) => l.email)?.email;
  const by = (await maybe<{ email: string | null }>(ctx.db, 'select email from users where id = $1', [p.userId]))?.email ?? 'an author';
  const reason = `${by} changed the ${setupWhat(change)} of ${ws.slug}, which only its leads change (VAN-3179). A lead accepts it, and it saves as their own change, or declines it with a note.`;
  const block = stringify({ reason, evidence: [], changes: [change] }, { lineWidth: 0 });
  const body = `${reason}\n\nIts leads: ${leadNames(all)}.\n\n\`\`\`proposal\n${block.trimEnd()}\n\`\`\`\n`;
  const made = await put(ctx, p, { kind: kind.address, title: titleOf(change), byHub: true, body, ...(owner ? { owner } : {}) }, undefined);
  ctx.log.info('setup.proposed', { workspaceId: ws.id, key: made.key, change: change.do });
  return made.key;
}

/** Passes a lead, the space's owner, a Platform admin, or the hub writing for itself; anyone else's change is kept as a proposal, and refused with its key. */
export async function leadOrPropose(ctx: AppContext, p: Principal, ws: Space, change: SetupChange): Promise<void> {
  if (await leads(ctx.db, p, ws)) return;
  const key = await proposeSetup(ctx, p, ws, change);
  throw new NotALead(ws.slug, setupWhat(change), leadNames(await leadsOf(ctx.db, ws)), key);
}
