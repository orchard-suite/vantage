/**
 * What each act on the list asks of the hub, and what offers to undo it.
 * Settling takes a conversation out of every other place; undoing it puts
 * it back where it stood. A settled or snoozed conversation on screen stays
 * there, on its shelf; only a deleted one gives way to its neighbour.
 */
import type { ConversationChange, ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import type { RowAct } from './list-row.tsx';
import type { UndoAction } from './undo.ts';
import { UNDO_BACK } from './use-list.ts';

export interface ActPlan {
  readonly change: ConversationChange;
  readonly undo?: { readonly action: UndoAction; readonly back: (c: ConversationSummary) => ConversationChange };
}

/** The change an act sends; none for an act that asks the person first. */
export function planAct(act: RowAct): ActPlan | null {
  switch (act.kind) {
    case 'pin':
      return { change: { pinned: true } };
    case 'unpin':
      return { change: { pinned: false }, undo: { action: 'Unpinned', back: UNDO_BACK.unpin } };
    case 'settle':
      return { change: { settled: true, pinned: false, activeKey: null, snoozedUntil: null }, undo: { action: 'Settled', back: UNDO_BACK.settle } };
    case 'unsettle':
      return { change: { settled: false } };
    case 'snooze':
      return { change: { snoozedUntil: act.until }, undo: { action: 'Snoozed', back: UNDO_BACK.snooze } };
    case 'wake':
      return { change: { snoozedUntil: null } };
    case 'seen':
      return { change: { visited: 'now' } };
    case 'unread':
      return { change: { visited: 'unread' } };
    case 'rename':
      return { change: { title: act.title } };
    case 'delete':
    case 'custom-snooze':
      return null;
  }
}
