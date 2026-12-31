/**
 * `<key>#stage` and `<record>#stage`: what a thing is and where it stands,
 * in one line a list of records and work items copies whole, so a finished
 * job tells its person what it touched without a second read.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { findReadable } from '../tracking/access.ts';
import { people } from '../tracking/item-turn.ts';
import { rowFacts } from '../tracking/row-facts.ts';
import { itemStanding, recordStanding, standingText } from '../tracking/stages.ts';
import { itemLink, recordLink, titledLink, workspaceSlug } from './links.ts';
import { publicStage } from './public-text.ts';
import { recordAt } from './things.ts';
import { requestWork } from '../tracking/request-status.ts';
import { STAGE_WORDS, WORK_STAGES } from '../tracking/work-behind.ts';

/** The part name, on an item and on a record. */
export const STAGE = 'stage';

const emailOf = async (ctx: AppContext, userId: string): Promise<string | undefined> => (await ctx.dbRead.query<{ email: string | null }>('select email from users where id = $1', [userId]))[0]?.email ?? undefined;

/** The word a list's badge says for an item, as the line may carry it: none for work nobody gave a type. */
async function typeWordOf(ctx: AppContext, p: Principal, key: string): Promise<string> {
  const text = (await rowFacts(ctx, p, [key])).get(key)?.type.text.replace(/[|·,\s]+/g, ' ').trim() ?? '';
  return text && text !== 'Work' ? `, ${text}` : '';
}

/** An item's stage line: its link, `Work item` with its type, and where it stands on its kind's path. */
export async function itemStage(ctx: AppContext, p: Principal, key: string): Promise<string> {
  const f = await findReadable(ctx, p, key);
  if (f.publicly) return publicStage(ctx, p, f);
  const { item, kind } = f;
  const claim = item.claim && Date.parse(item.claim.until) > Date.now() ? item.claim : null;
  const other = item.holders.find((h) => h !== p.userId);
  const named = other ? (await people(ctx, [other])).get(other) : undefined;
  const holding = { agent: !!claim?.agentId, you: item.holders.includes(p.userId), ...(named ? { person: named } : {}) };
  // A request that waits on its work stands where that work does (VAN-3211).
  const stage = (await requestWork(ctx, p, kind.definition, item))?.stage;
  const at = stage ? WORK_STAGES.indexOf(stage) : -1;
  const standing = stage
    ? { state: STAGE_WORDS[stage], words: 'as its work stands', stages: WORK_STAGES.map((s, i) => ({ name: STAGE_WORDS[s], mark: i < at || stage === 'shipped' ? ('done' as const) : i === at ? ('now' as const) : ('next' as const) })) }
    : itemStanding(kind.definition, { state: item.state, class: item.class, worked: item.workedBy.length > 0 }, holding);
  const link = itemLink(ctx, await workspaceSlug(ctx, item.workspaceId), item.key);
  return `${titledLink(item.key, item.title, link)} · Work item${await typeWordOf(ctx, p, item.key)} · ${standingText(standing)}`;
}

/** A record's stage line: its link, `Decision record`, and where it stands: proposed, then accepted, its last stage. */
export async function recordStage(ctx: AppContext, p: Principal, ref: string): Promise<string> {
  const { decision: d } = await recordAt(ctx, p, ref);
  const you = d.owner !== null && d.owner === (await emailOf(ctx, p.userId));
  const standing = recordStanding(d.status, you ? 'you' : (d.owner ?? 'its owner'), d.revision !== null || d.promotion !== null);
  return `${titledLink(d.ref, d.title, recordLink(ctx, d.workspace, d.ref))} · Decision record · ${standingText(standing)}`;
}
