/**
 * What an item is built on (VAN-3211, "The builder"; VAN-3010): the
 * finished items it waited on, each with the last word its builder left
 * for whoever builds next. That word is a run's handoff, a closing
 * commit's `Handoff:` line, or a note for the next run, whichever is
 * newest: the same word the item's own next run reads (`lastWord`). The
 * next builder of the work is also the builder of each item that waited
 * on it. So the hub delivers it: the start's opening, a claim's answer,
 * and a queue card carry these lines, and no builder searches another
 * item's history to find them. A handoff is short, and a longer note is
 * cut to a handoff's length with the read that has the rest; past
 * `BUILT_ON_MAX` items the last line names the read that goes on.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { find } from './read.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { NEXT_ROUND, RUN_TEXT_MAX } from './state.ts';

/** The most finished items a card names. */
export const BUILT_ON_MAX = 5;

/** The newest word for an item's next run: the last run's handoff, or a note a person left for the next run since, whole. */
export async function lastWord(db: Db, itemId: string): Promise<{ readonly handoff?: string; readonly next?: string }> {
  const last = await maybe<{ type: string; data: { run?: { handoff?: string }; text?: string } }>(db, `select type, data from item_events where item_id = $1 and (type = 'ran' or (type = 'noted' and data ->> 'to' = '${NEXT_ROUND}')) order by position desc limit 1`, [itemId]);
  if (last?.type === 'ran') return last.data.run?.handoff ? { handoff: last.data.run.handoff } : {};
  return last?.type === 'noted' && last.data.text ? { next: last.data.text } : {};
}

interface Row {
  readonly id: string;
  readonly key: string;
  readonly title: string;
}

/** One line for each finished item this one waited on, as the reader may see them; empty when it waited on none. */
export async function builtOn(ctx: AppContext, p: Principal, item: { readonly id: string; readonly key: string }): Promise<string[]> {
  const rows = await ctx.db.query<Row>("select w.id, w.key, w.title from item_links l join items w on w.id = l.target where l.item_id = $1 and l.rel = 'waits-on' and w.class = 'done'", [item.id]);
  if (!rows.length) return [];
  const may = new Set((await find(ctx, p, { keys: rows.map((r) => r.key), limit: rows.length })).rows.map((r) => r.key));
  const seen = rows.filter((r) => may.has(r.key)).sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true }));
  const lines: string[] = [];
  for (const r of seen.slice(0, BUILT_ON_MAX)) {
    const last = await lastWord(ctx.db, r.id);
    const word = last.handoff ?? last.next;
    const said = word && word.length > RUN_TEXT_MAX ? `${word.slice(0, RUN_TEXT_MAX - 1)}… (${r.key}#notes)` : word;
    lines.push(said ? `${r.key} (${r.title}), done. Its handoff: ${said}` : `${r.key} (${r.title}), done. It left no handoff: its notes are at ${r.key}#notes`);
  }
  if (seen.length > BUILT_ON_MAX) lines.push(`${seen.length - BUILT_ON_MAX} more: vantage_read ${item.key}#path`);
  return lines;
}
