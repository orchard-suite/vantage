// upstream: t3code timeline.folds@7c6d78336c9655ac43953bbe0d82c0fa165269a2
/**
 * Which finished turns fold, and what each fold hides. A turn that ended
 * keeps its last reply in view and folds what led to it behind one row
 * that says how long it took; a failed turn folds the same way, and what
 * failed after its last reply stays in view. A turn the person stopped stays
 * whole until a newer turn starts. What a fold takes is the person's to
 * choose (sprout/chat-view.ts): its steps and short notes, its steps alone,
 * or nothing, when no turn folds.
 */
import type { Conversation, Entry } from '../state/conversation.ts';
import { formatDuration } from './timestamp-format.ts';
import { selectRetainedTurnFoldAssistantIds, type TurnFoldReplyEntry } from './turn-fold-replies.ts';
import type { ChatFold } from '../../../../hub/src/sprout/chat-view.ts';

/** One turn's rows, in the order they happened. */
export interface TurnGroup {
  readonly turn: string;
  readonly entries: readonly Entry[];
}

export interface TurnFold {
  readonly turn: string;
  /** The turn's first row: the fold's row goes before it. */
  readonly anchorEntryId: string;
  /** When the turn started. */
  readonly at: string;
  /** The rows out of view while the fold is closed. */
  readonly hiddenEntryIds: ReadonlySet<string>;
  readonly label: string;
}

const isBlank = (text: string): boolean => text.trim() === '';

/**
 * Each turn's rows under it. A message ends the turn before it, and a
 * compaction joins the turn it happened in: the one running, or the one
 * about to say its first word.
 */
export function groupEntriesByTurn(entries: readonly Entry[]): TurnGroup[] {
  const groups: { turn: string; entries: Entry[] }[] = [];
  const byTurn = new Map<string, { turn: string; entries: Entry[] }>();
  let current: { turn: string; entries: Entry[] } | null = null;
  let ahead: Entry[] = [];
  for (const entry of entries) {
    if (entry.kind === 'message' || entry.kind === 'about' || entry.kind === 'forked') {
      current = null;
      ahead = [];
      continue;
    }
    // A note from an admin, what shipped, and where the model changed belong to no turn, so no fold takes them.
    if (entry.kind === 'note' || entry.kind === 'news' || entry.kind === 'switched') continue;
    if (entry.kind === 'compacted' || entry.kind === 'persona') {
      if (current) current.entries.push(entry);
      else ahead.push(entry);
      continue;
    }
    let group = byTurn.get(entry.turn);
    if (!group) {
      group = { turn: entry.turn, entries: ahead };
      ahead = [];
      byTurn.set(entry.turn, group);
      groups.push(group);
    }
    group.entries.push(entry);
    current = group;
  }
  return groups;
}

/** The last thing a turn said, if it said anything. */
export function terminalReplyIndex(group: TurnGroup): number {
  return group.entries.findLastIndex((entry) => entry.kind === 'text' && !isBlank(entry.text));
}

function replyEntry(entry: Entry): TurnFoldReplyEntry[] {
  switch (entry.kind) {
    case 'text':
      return isBlank(entry.text) ? [] : [{ kind: 'assistant', id: entry.id, text: entry.text }];
    case 'thinking':
      return [{ kind: 'reasoning' }];
    case 'ask':
      return [{ kind: entry.answer === undefined ? 'interactive-pause' : 'question-answer' }];
    case 'act':
    case 'offer':
    case 'form':
      return [{ kind: 'interactive-pause' }];
    case 'tool':
      return [{ kind: 'work', toolName: entry.name }];
    default:
      return [{ kind: 'work' }];
  }
}

/** The replies of a turn that stay in view once it ends: its last, and those the fold keeps. */
export function keptReplyIds(group: TurnGroup, fold: ChatFold): ReadonlySet<string> {
  const kept = new Set(selectRetainedTurnFoldAssistantIds(group.entries.flatMap(replyEntry), fold));
  const terminal = group.entries[terminalReplyIndex(group)];
  if (terminal) kept.add(terminal.id);
  return kept;
}

/** The fold of each finished turn that has something to fold, by the id of the first row it hides. */
export function deriveTurnFolds(conversation: Pick<Conversation, 'turns'>, groups: readonly TurnGroup[], fold: ChatFold = 'notes'): ReadonlyMap<string, TurnFold> {
  if (fold === 'off') return new Map();
  const turns = new Map(conversation.turns.map((turn) => [turn.id, turn] as const));
  const latest = conversation.turns[conversation.turns.length - 1];
  const folds = new Map<string, TurnFold>();
  for (const group of groups) {
    const turn = turns.get(group.turn);
    const ended = turn?.ended;
    const first = group.entries[0];
    if (!turn || !ended || !first) continue;
    // A stopped turn stays itemized only until a newer turn starts.
    if (ended.outcome === 'stopped' && latest?.id === turn.id) continue;

    const terminalIndex = terminalReplyIndex(group);
    const lastKept = terminalIndex >= 0 ? terminalIndex : group.entries.length;
    // One the hub made joins the fold's own line. Folded dividers lose their place in the turn, so of those the person asked for only the latest stays visible.
    const visibleCompactionId = group.entries.findLast((entry) => entry.kind === 'compacted' && entry.trigger === 'manual' && !entry.quiet)?.id;
    const retained = selectRetainedTurnFoldAssistantIds(group.entries.flatMap(replyEntry), fold);
    const hiddenEntryIds = new Set<string>();
    let hidesWork = false;
    for (const [index, entry] of group.entries.entries()) {
      if (index === terminalIndex) continue;
      const isCompaction = entry.kind === 'compacted';
      const isFoldableTrailingActivity = entry.kind === 'tool' && entry.ended !== undefined && !entry.ended.error;
      if (!isCompaction && index > lastKept && !isFoldableTrailingActivity) continue;
      // A question and its answer stay where they were asked, and so does an act held for the person's Send, work held for their Start, a form they fill in, and a card of theirs that changed.
      if (entry.id === visibleCompactionId || retained.has(entry.id) || entry.kind === 'ask' || entry.kind === 'act' || entry.kind === 'offer' || entry.kind === 'form' || entry.kind === 'tuned') continue;
      hiddenEntryIds.add(entry.id);
      // A reply with nothing in it draws no row, so it is nothing to fold.
      // Nor is the line where the turn moved to another copy of the engine: alone, it stays in view.
      hidesWork ||= !isCompaction && entry.kind !== 'moved' && !(entry.kind === 'text' && isBlank(entry.text));
    }
    if (!hidesWork) continue;

    const duration = formatDuration(ended.ms);
    // The fold sits where its first hidden step was, so what stays in view before it (a plan, a question) stays above it.
    const anchor = group.entries.find((entry) => hiddenEntryIds.has(entry.id)) ?? first;
    folds.set(anchor.id, {
      turn: turn.id,
      anchorEntryId: anchor.id,
      at: turn.startedAt,
      hiddenEntryIds,
      label: `${ended.outcome === 'stopped' ? `You stopped after ${duration}` : `Worked for ${duration}`}${group.entries.some((entry) => entry.kind === 'compacted' && hiddenEntryIds.has(entry.id)) ? ' · context compacted' : ''}`,
    });
  }
  return folds;
}
