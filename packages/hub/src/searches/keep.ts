/**
 * Keeps each search the hub answered (VAN-3127, VAN-3199): its words, where
 * it was aimed, the door it came by, whether a person or an agent asked,
 * the day, and whether it found anything. Never who asked: no name, address,
 * agent, or token goes in, and no log line or metric holds the words. The
 * telemetry counts searches by door alone. Keeping one never fails the
 * search it counts.
 */
import type { AppContext } from '../context.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { dayOf } from '../day.ts';
import { queueDetectors } from '../insights/queue.ts';
import type { Address } from '../text/address.ts';
import { aimOf, type Aim } from './aim.ts';
import { SEARCH_MISSES } from './rules.ts';
import { foldWords, saidWords } from './words.ts';

/** How a search reached the hub: its pages, the hub's tools, the plugin's own bridge on a machine, the API, or Sprout. */
export type Door = 'web' | 'tools' | 'cli' | 'api' | 'sprout';

export interface Search {
  readonly door: Door;
  readonly query: string;
  /** The query is a pattern, not words. */
  readonly pattern?: boolean;
  readonly found: boolean;
  /** What it looked in. */
  readonly at: Address;
}

/** The door a find through the tools came by. */
export const findDoor = (p: Principal): Door => (p.conversation ? 'sprout' : p.bridge ? 'cli' : 'tools');

export async function keepSearch(ctx: AppContext, p: Principal, s: Search): Promise<void> {
  // An admin who views the hub as someone is not that person searching.
  if (p.viewAs) return;
  const words = foldWords(s.query, s.pattern);
  if (!words) return;
  const who = isAgent(p) || p.token?.kind === 'automation' || (s.door !== 'web' && s.door !== 'api') ? 'agent' : 'person';
  ctx.metrics.searches.add(1, { door: s.door, who, outcome: s.found ? 'found' : 'missed' });
  try {
    const aim = await aimOf(ctx, p, s.at);
    if (aim) await count(ctx, p.orgId, aim, { ...s, who, words, said: saidWords(s.query), pattern: s.pattern ?? false });
  } catch (err) {
    ctx.log.warn('search.keep.failed', { door: s.door, error: (err as Error).message });
  }
}

/** The rows of the same words in the same place now. */
const SAME = 'org_id = $1 and words = $2 and pattern = $3 and unmet > 0 and place_id is not distinct from $4';

async function count(ctx: AppContext, orgId: string, aim: Aim, s: { door: Door; who: string; words: string; said: string; pattern: boolean; found: boolean }): Promise<void> {
  const place = await placeOf(ctx, aim);
  // Words that find something are met: the misses before them no longer count toward an insight.
  const met = s.found ? await ctx.db.query(`update search_counts set unmet = 0 where id in (select id from search_places where ${SAME}) returning id`, [orgId, s.words, s.pattern, place]) : [];
  const miss = s.found ? 0 : 1;
  await ctx.db.query(
    `insert into search_counts (org_id, day, workspace_id, document_id, registry_id, door, who, words, pattern, said, searches, misses, unmet) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 1, $11, $11)
     on conflict (org_id, day, words, pattern, workspace_id, document_id, registry_id, door, who) do update set searches = search_counts.searches + 1, misses = search_counts.misses + $11, unmet = search_counts.unmet + $11, said = excluded.said`,
    [orgId, dayOf(), aim.workspace ?? null, aim.document ?? null, aim.registry ?? null, s.door, s.who, s.words, s.pattern, s.said, miss],
  );
  if (place === null) return;
  // An insight begins when the misses reach the space's line, and ends when the words find something.
  if (met.length || (miss && (await reached(ctx, orgId, place, s)))) await queueDetectors(ctx, orgId);
}

async function placeOf(ctx: AppContext, aim: Aim): Promise<string | null> {
  if (aim.document) return (await ctx.db.query<{ w: string }>('select workspace_id as w from documents where id = $1', [aim.document]))[0]?.w ?? null;
  if (aim.registry) return (await ctx.db.query<{ w: string }>('select workspace_id as w from decision_registries where id = $1', [aim.registry]))[0]?.w ?? null;
  return aim.workspace ?? null;
}

/** Whether this miss is the one that reaches the space's line. */
async function reached(ctx: AppContext, orgId: string, place: string, s: { words: string; pattern: boolean }): Promise<boolean> {
  const [r] = await ctx.db.query<{ n: number; line: number }>(`select (select coalesce(sum(unmet), 0)::int from search_places where ${SAME}) as n, coalesce((settings ->> 'searchMisses')::int, $5) as line from workspaces where id = $4`, [orgId, s.words, s.pattern, place, SEARCH_MISSES]);
  return r !== undefined && r.line > 0 && r.n === r.line;
}
