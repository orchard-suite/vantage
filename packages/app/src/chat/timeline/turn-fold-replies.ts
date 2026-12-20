// upstream: t3code timeline.folds@7c6d78336c9655ac43953bbe0d82c0fa165269a2
/**
 * Which of a finished turn's replies stay in view when the turn folds,
 * besides its last one. T3 Code keeps only the last reply and rescues an
 * answer a thin sign-off followed; Sprout's people read answers, never
 * code, so every reply with substance stays (VAN-5042 point 20). Only a
 * progress line (short and plain, `isProgressLine`) that more work came
 * after folds with that work, and the reply a question followed always
 * stays. Sprout is told the same rule (chat-facts.ts), so its answer
 * comes after its work. A person who folds steps alone keeps every reply
 * (sprout/chat-view.ts).
 */
import { isProgressLine } from '../../../../hub/src/sprout/progress-line.ts';
import type { ChatFold } from '../../../../hub/src/sprout/chat-view.ts';

/** One finished turn in order, reduced to what decides which replies a fold keeps visible. */
export type TurnFoldReplyEntry =
  | { readonly kind: 'assistant'; readonly id: string; readonly text: string }
  | { readonly kind: 'question-answer' }
  | { readonly kind: 'interactive-pause' }
  | { readonly kind: 'reasoning' }
  | { readonly kind: 'work'; readonly toolName?: string | undefined };

/** Replies a folded turn keeps visible besides its last one. */
export function selectRetainedTurnFoldAssistantIds(entries: ReadonlyArray<TurnFoldReplyEntry>, fold: ChatFold = 'notes'): ReadonlySet<string> {
  const retained = new Set<string>();
  for (const [index, entry] of entries.entries()) {
    if (entry.kind !== 'assistant') continue;
    if (fold !== 'notes') {
      retained.add(entry.id);
      continue;
    }
    const after = entries.slice(index + 1);
    const next = after.find((e) => e.kind !== 'reasoning');
    // The reply a question followed says what the question is about.
    if (next?.kind === 'question-answer' || next?.kind === 'interactive-pause') retained.add(entry.id);
    else if (!isProgressLine(entry.text) || !after.some((e) => e.kind === 'work')) retained.add(entry.id);
  }
  return retained;
}
