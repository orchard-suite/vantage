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

/**
 * Counts one search in one trip, since the search waits for it. `held` is
 * what the same words missed in the same place before this one. Words that
 * find something are met: the misses before them no longer count toward an
 * insight. The search's own row is the insert's alone to change, since one
 * statement changes a row once.
 */
const COUNT = `
  with place as (
    select coalesce($3::text, (select workspace_id from documents where id = $4), (select workspace_id from decision_registries where id = $5)) as id
  ), held as (
    select s.id, s.unmet, s.day = $2::date and s.door = $6 and s.who = $7 and s.workspace_id is not distinct from $3 and s.document_id is not distinct from $4 and s.registry_id is not distinct from $5 as own
      from search_places s, place where s.org_id = $1 and s.words = $8 and s.pattern = $9 and s.unmet > 0 and s.place_id is not distinct from place.id
  ), met as (
    update search_counts set unmet = 0 where $11 = 0 and id in (select id from held where not own)
  ), kept as (
    insert into search_counts (org_id, day, workspace_id, document_id, registry_id, door, who, words, pattern, said, searches, misses, unmet) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 1, $11, $11)
    on conflict (org_id, day, words, pattern, workspace_id, document_id, registry_id, door, who) do update
      set searches = search_counts.searches + 1, misses = search_counts.misses + $11, unmet = case when $11 = 0 then 0 else search_counts.unmet + 1 end, said = excluded.said
  )
  select place.id is not null as placed, (select coalesce(sum(unmet), 0)::int from held) as held, coalesce((select (settings ->> 'searchMisses')::int from workspaces where id = place.id), $12) as line from place`;

async function count(ctx: AppContext, orgId: string, aim: Aim, s: { door: Door; who: string; words: string; said: string; pattern: boolean; found: boolean }): Promise<void> {
  const [r] = await ctx.db.query<{ placed: boolean; held: number; line: number }>(COUNT, [orgId, dayOf(), aim.workspace ?? null, aim.document ?? null, aim.registry ?? null, s.door, s.who, s.words, s.pattern, s.said, s.found ? 0 : 1, SEARCH_MISSES]);
  if (!r?.placed || r.line <= 0) return;
  // An insight begins when the misses reach the space's line, and ends when the words find something.
  if (s.found ? r.held > 0 : r.held + 1 === r.line) await queueDetectors(ctx, orgId);
}
