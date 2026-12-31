/**
 * What a space may set about its searches (VAN-3127), and what it gets when
 * it sets nothing: how many times words may find nothing before the space's
 * steward hears of it, and how many days its searches are kept. Also whose
 * words may be told outside the place they were aimed at.
 */
import type { Db } from '../db/db.ts';
import { dayOf } from '../day.ts';

/** How many misses in a row raise an insight, when a space says nothing; 0 raises none. */
export const SEARCH_MISSES = 5;
export const SEARCH_MISSES_MAX = 1000;
/** The longest a space may keep its searches, in days. */
export const SEARCH_DAYS_MAX = 365;

/** The detector whose cards name the words that keep finding nothing. */
export const MISSES_DETECTOR = 'search-misses';
/** Whether an item is such a card. It quotes the words, so it is no answer to them: a search that finds it alone found nothing. */
export const quotesSearch = (labels: Readonly<Record<string, unknown>>): boolean => labels['detector'] === MISSES_DETECTOR;

/** SQL: whether a space (aliased `w`) is shared and may have its words told outside it: no person's own, and none restricted. */
export const TOLD_SPACE = "(w.kind <> 'personal' and not (w.kind = 'area' and w.owner_user_id is not null) and w.level is distinct from 'restricted')";
/** SQL: whether a search (aliased `s`) was aimed at a document no restriction may cover. */
export const TOLD_THING = '(s.document_id is null or not exists (select 1 from restrictions x where x.workspace_id = s.place_id))';

/** Drops each search past the days its space keeps them; the whole hub's, and a space's that says nothing, past the hub's own. */
export async function pruneSearches(db: Db, orgId: string, days: number, now = new Date()): Promise<number> {
  const gone = await db.query(
    `delete from search_counts s using (select c.id, coalesce((w.settings ->> 'searchDays')::int, $2::int) as keep from search_places c left join workspaces w on w.id = c.place_id where c.org_id = $1) k
      where s.id = k.id and s.day <= $3::date - k.keep returning s.id`,
    [orgId, days, dayOf(now)],
  );
  return gone.length;
}
