/**
 * The words that keep finding nothing in a space (VAN-3127), for the
 * search-misses insight: each set of words missed as often as the space's
 * line since it last found something. Shared spaces only: a personal space
 * and a restricted one raise nothing. The insight may be filed in another
 * space, whose readers may not open this one, so its words go in only when
 * the whole organization may read the space or the insight is filed in it.
 */
import type { Db } from '../db/db.ts';
import { inService } from '../in-service.ts';
import { levelOf } from '../scopes/level.ts';
import { insightKindFor } from '../insights/raise.ts';
import { SEARCH_MISSES, TOLD_SPACE, TOLD_THING } from './rules.ts';

export interface MissedWords {
  readonly workspace: string;
  readonly name: string;
  readonly scope: string | null;
  /** How many misses the space's line is. */
  readonly line: number;
  /** Whether the words may be named where the insight is filed. */
  readonly named: boolean;
  readonly words: readonly { readonly words: string; readonly said: string; readonly last: string }[];
}

export async function missedWords(db: Db, orgId: string): Promise<MissedWords[]> {
  const rows = await db.query<{ id: string; slug: string; name: string; scope: string | null; level: string | null; line: number; words: string; said: string; last: string }>(
    `select w.id, w.slug, w.name, w.scope, w.level, l.line, s.words, (array_agg(s.said order by s.day desc, s.id desc))[1] as said, to_char(max(s.day), 'YYYY-MM-DD') as last
       from search_places s join workspaces w on w.id = s.place_id cross join lateral (select coalesce((w.settings ->> 'searchMisses')::int, $2) as line) l
      where s.org_id = $1 and s.unmet > 0 and l.line > 0 and ${inService('w.id')} and ${TOLD_SPACE} and ${TOLD_THING}
      group by w.id, l.line, s.words, s.pattern having sum(s.unmet) >= l.line order by w.slug, s.words`,
    [orgId, SEARCH_MISSES],
  );
  const out = new Map<string, MissedWords & { words: { words: string; said: string; last: string }[] }>();
  for (const r of rows) {
    const was = out.get(r.id) ?? { workspace: r.slug, name: r.name, scope: r.scope, line: r.line, named: levelOf(r.level) === 'general' || (await insightKindFor(db, orgId, r.scope))?.workspace_id === r.id, words: [] };
    was.words.push({ words: r.words, said: r.said, last: r.last });
    out.set(r.id, was);
  }
  return [...out.values()];
}
