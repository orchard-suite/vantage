/**
 * A ruling question names every accepted record on its ground. An agent
 * that asks a person to rule before it has read every record that governs
 * the choice asks again with its pick turned around once it reads the
 * rest. So the hub reads the ground for it: each record the question
 * names, the records it names as related or is superseded by, and the
 * records that name it as related, refine it, or depart from it. Each accepted one the asker may
 * read and the question leaves out is named in the refusal, by key and title.
 */
import { keysIn } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { badRequest } from '../http.ts';
import { placedByIds, placedByRef, refOf, relatedTo, type PlacedRow } from '../decisions/repo.ts';

/** The most records a refusal names; past it, the ground is too wide for one question, and the refusal says so. */
const NAMED_MAX = 8;

/** The accepted records on the ground of the records named, which the asker may read, past those named. */
export async function groundLeftOut(ctx: AppContext, p: Principal, texts: readonly string[]): Promise<PlacedRow[]> {
  const named = (await Promise.all(keysIn(...texts).map((k) => placedByRef(ctx.db, p.orgId, k)))).filter((r): r is PlacedRow => !!r);
  if (!named.length) return [];
  const ids = new Set(named.map((r) => r.id));
  const around = new Set<string>([...named.flatMap((r) => [...r.related, ...(r.superseded_by_id ? [r.superseded_by_id] : [])]), ...(await relatedTo(ctx.db, p.orgId, [...ids])).map((r) => r.id), ...(await namedAsRelated(ctx.db, p.orgId, [...ids]))]);
  for (const id of ids) around.delete(id);
  if (!around.size) return [];
  const readable = new Set((await accessibleWorkspaces(ctx.db, p)).map((w) => w.id));
  return (await placedByIds(ctx.db, p.orgId, [...around])).filter((r) => r.status === 'accepted' && readable.has(r.workspace_id));
}

/** Refuses a ruling question that leaves out an accepted record on its ground. */
export async function requireWholeGround(ctx: AppContext, p: Principal, texts: readonly string[]): Promise<void> {
  const left = await groundLeftOut(ctx, p, texts);
  if (!left.length) return;
  const names = left.slice(0, NAMED_MAX).map((r) => `${refOf(r)} (${r.title})`);
  const more = left.length > NAMED_MAX ? `, and ${left.length - NAMED_MAX} more` : '';
  throw badRequest(`a ruling names every accepted record on its ground, so its pick weighs them all. Read ${names.join(', ')}${more}, then ask once, naming each by its key, with your pick weighed against every one`);
}

/** The records that name any of `ids` in their `related:`. */
async function namedAsRelated(db: AppContext['db'], orgId: string, ids: readonly string[]): Promise<string[]> {
  return (await db.query<{ id: string }>('select id from decisions where org_id = $1 and related ?| $2::text[]', [orgId, [...ids]])).map((r) => r.id);
}
