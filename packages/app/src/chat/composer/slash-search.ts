// upstream: t3code apps/web/src/components/chat/composerSlashCommandSearch.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
/** Which commands the `/` menu offers where the caret is, ranked by how well each matches the word typed. */
import { insertRankedSearchResult, normalizeSearchQuery, scoreQueryMatch } from '../lib/search-ranking.ts';
import type { SlashCommandItem } from './menu-items.ts';

/** `/side`, `/btw` and `/clear` work only at the message start. */
export function slashCommandItemsForPromptPosition(items: readonly SlashCommandItem[], isAtPromptStart: boolean): SlashCommandItem[] {
  if (isAtPromptStart) return [...items];
  return items.filter((item) => item.command !== 'side' && item.command !== 'btw' && item.command !== 'clear');
}

function scoreSlashCommandItem(item: SlashCommandItem, query: string): number | null {
  const commandQuery = query.normalize('NFC');
  const scores = [
    scoreQueryMatch({ value: item.command.toLowerCase(), query: commandQuery, exactBase: 0, prefixBase: 2, boundaryBase: 4, includesBase: 6, fuzzyBase: 100, boundaryMarkers: ['-', '_', '/'] }),
    scoreQueryMatch({ value: item.description.normalize('NFC').toLowerCase(), query: commandQuery, exactBase: 20, prefixBase: 22, boundaryBase: 24, includesBase: 26 }),
  ].filter((score): score is number => score !== null);
  return scores.length === 0 ? null : Math.min(...scores);
}

export function searchSlashCommandItems(items: readonly SlashCommandItem[], query: string): SlashCommandItem[] {
  const normalizedQuery = normalizeSearchQuery(query, { trimLeadingPattern: /^\/+/ });
  if (!normalizedQuery) return [...items];
  const ranked: { item: SlashCommandItem; score: number; tieBreaker: string }[] = [];
  for (const item of items) {
    const score = scoreSlashCommandItem(item, normalizedQuery);
    if (score === null) continue;
    insertRankedSearchResult(ranked, { item, score, tieBreaker: `0\u0000${item.command}` }, Number.POSITIVE_INFINITY);
  }
  return ranked.map((entry) => entry.item);
}
