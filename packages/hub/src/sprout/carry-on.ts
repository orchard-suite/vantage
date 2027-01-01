/**
 * What a builder is told when the hub starts it again in its own
 * conversation: why it stopped, what its person said as they started it
 * again, what was answered or taken back, which lines of its item are
 * still open, which of those nobody can prove now, and the ways a turn
 * may end. It read the rest when it began.
 */
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { answerLines, startWords } from '../tracking/answer-words.ts';
import { openCriteria } from '../tracking/criteria.ts';
import { bodyOf } from '../tracking/read.ts';
import type { EventData, ItemState } from '../tracking/state.ts';
import { stopWords } from '../tracking/stop-words.ts';
import { rewordFirst } from '../writing/prove-judge.ts';
import { RUN_RESUMED, TURN_ENDS } from './about.ts';

/** The most open lines it names; the item has the rest. */
const LINES = 12;

/** The hub's message that starts the item's builder again. */
export async function carryOnWords(ctx: AppContext, item: ItemState): Promise<string> {
  const end = await maybe<{ data: Extract<EventData, { type: 'run-ended' } | { type: 'released' }> }>(ctx.db, "select data from item_events where item_id = $1 and type in ('run-ended', 'released') order by position desc limit 1", [item.id]);
  const why = end ? stopWords(end.data) : undefined;
  const answers = await answerLines(ctx.db, item);
  const said = await startWords(ctx.db, item);
  const body = (await bodyOf(ctx, item)) ?? '';
  const open = openCriteria(body, item.ticks);
  const reword = await rewordFirst(ctx, item.orgId, item.key, body, item.ticks);
  return [
    RUN_RESUMED,
    ...(why ? [`Why it stopped: ${why}`] : []),
    ...(said ? ['', 'Your person started it again, and said:', said] : []),
    ...(answers.length ? ['', 'Answered since you last took it up:', ...answers] : []),
    ...(open.length ? ['', 'Still open in its Done when:', ...open.slice(0, LINES), ...(open.length > LINES ? [`and ${open.length - LINES} more on the item`] : [])] : []),
    ...(reword.length ? ['', ...reword] : []),
    '',
    TURN_ENDS,
  ].join('\n');
}
