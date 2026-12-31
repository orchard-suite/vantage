/**
 * What was searched for, as a table for an estate's Orrery (VAN-3127): the
 * words searched most each week, and how often they found nothing. It holds
 * no asker, no person's own words, and no restricted space's. A search of
 * the whole hub stands on no space, so only a reader of the whole estate
 * reads it.
 */
import { TOLD_SPACE, TOLD_THING } from '../searches/rules.ts';
import { NO_SPACE } from './spend-tables.ts';
import type { TableDef } from './tables.ts';

/** The most sets of words one week holds. */
const WORDS_A_WEEK = 100;

/** SQL: the searches in the shape every table's condition reads. */
const SEARCH_FACTS = `(select s.id, s.org_id, null::text as user_id, 'search' as fact, s.day, s.words, s.pattern, s.said, s.searches, s.misses, coalesce(s.place_id, '${NO_SPACE}') as workspace_id, w.scope
  from search_places s left join workspaces w on w.id = s.place_id
  where s.day >= $1::date and s.day < $2::date and (s.place_id is null or (${TOLD_SPACE} and ${TOLD_THING}))) f`;

const WEEK = "to_char(date_trunc('week', f.day::timestamp), 'YYYY-MM-DD')";

export const SEARCH_TABLE: TableDef = {
  id: 'vantage_searches_weekly',
  noSpace: true,
  title: 'Top searches by week',
  about: `What people and agents searched for most each week, up to ${WORDS_A_WEEK} sets of words: how many times, how many of those found nothing, on how many days, and the last day. Case and word order are folded. Who asked is never kept, and no personal or restricted space's words are here.`,
  columns: [
    { id: 'week', title: 'Week', type: 'datetime' },
    { id: 'words', title: 'Words', type: 'string' },
    { id: 'searches', title: 'Searches', type: 'number' },
    { id: 'missed', title: 'Found nothing', type: 'number' },
    { id: 'days', title: 'Days', type: 'number' },
    { id: 'last', title: 'Last searched', type: 'datetime' },
  ],
  sql: (where) => `select week, words, searches, missed, days, last from (
      select ${WEEK} as week, (array_agg(f.said order by f.day desc, f.id desc))[1] as words, sum(f.searches) as searches, sum(f.misses) as missed, count(distinct f.day) as days, to_char(max(f.day), 'YYYY-MM-DD') as last,
          row_number() over (partition by ${WEEK} order by sum(f.searches) desc, f.words, f.pattern) as place
        from ${SEARCH_FACTS} where ${where} group by 1, f.words, f.pattern) t
      where place <= ${WORDS_A_WEEK} order by week desc, searches desc, words`,
};
