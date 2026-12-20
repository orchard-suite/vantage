// upstream: t3code timeline.tool-visibility@aa2b4a63d12b0b16fef7d2305bf20038624c9991
/**
 * Which of Sprout's steps the chat draws, as the person chose it
 * (sprout/chat-view.ts), from T3 Code's tool calls in chat. Hide successful
 * leaves out a step that ended well, and keeps one that failed or still
 * runs. Hide all leaves out every step. Answers only leaves out the
 * thoughts and the subagents too, and every reply but those a turn keeps
 * in view once it ends; while a turn works, its newest line shows where
 * Sprout's thinking does. A call that shows the person something (words it
 * sent, a page it drew) is no step, and stays. So do what a step made, a
 * question, a held act, and a failure.
 */
import type { ChatTools } from '../../../../hub/src/sprout/chat-view.ts';
import type { Entry } from '../state/conversation.ts';
import { liveThoughtLine, sliceThoughtPreviewSource } from '../work-log/thought-line.ts';
import { isShowCall } from './shown.ts';
import { isSubagentCall } from './subagents.ts';

/** Whether the chat leaves this entry's step out. */
export function stepHidden(entry: Entry, tools: ChatTools): boolean {
  if (tools === 'showAll') return false;
  if (entry.kind === 'thinking') return tools === 'zen';
  if (entry.kind !== 'tool') return false;
  const worked = entry.ended !== undefined && !entry.ended.error;
  if (isShowCall(entry)) return false;
  if (tools === 'zen') return true;
  if (isSubagentCall(entry)) return false;
  return tools === 'hideAll' || worked;
}

/** The newest line a turn at work has written or thought since the person last spoke, for the chat that holds its replies until the turn ends. */
export function liveAnswerPreview(entries: readonly Entry[], turn: string): string | null {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index] as Entry;
    if (entry.kind === 'message') break;
    if (entry.kind !== 'text' && entry.kind !== 'thinking') continue;
    if (entry.turn !== turn) continue;
    const line = liveThoughtLine(entry.kind === 'thinking' ? sliceThoughtPreviewSource(entry.text) : entry.text);
    if (line !== '') return line;
  }
  return null;
}
