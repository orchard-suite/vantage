// upstream: t3code sidebar.list@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * The list's moves and keys, from T3's sidebar. Settling or snoozing the
 * conversation on screen moves on to the next one in play, round to the
 * top, or to a new chat when none is left; a send that moves on stops at the
 * end instead. The keys walk the rows on screen, settle or pin the open
 * conversation, and undo the notice's act. A held undo key undoes once.
 */
import { useEffect, useRef } from 'react';
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR } from '../composer/focus-redirect.ts';
import { isEditableFocused } from '../keys/editable.ts';
import { keyCommandOf } from '../keys/keys.ts';
import { useStableCallback } from '../lib/use-stable-callback.ts';
import { registerAdvanceToNext, registerSettleAndAdvance } from './advance.ts';
import type { RowAct } from './list-row.tsx';
import { resolveAdjacentThreadId } from './sections.ts';
import { effectiveSnoozed } from './snooze.ts';
import { undoStore } from './use-list.ts';

const MODIFIER_KEYS = new Set(['Alt', 'Control', 'Meta', 'Shift']);
const MODEL_PICKER_OPEN = '[data-model-picker-content]';
const PALETTE_OPEN = 'dialog.pal[open]';

/** Whether a conversation is still in play: neither settled nor asleep. */
export const inPlay = (c: ConversationSummary, now: string): boolean => c.settledAt === undefined && !effectiveSnoozed(c, { now });

export interface ListKeysInput {
  /** Every listed conversation, in the order the sections show them. */
  readonly ordered: readonly ConversationSummary[];
  /** The rows on screen, in order, that the walk keys move through. */
  readonly rowIds: readonly string[];
  readonly openId: string | null;
  readonly onOpen: (id: string | null) => void;
  readonly onNew: () => void;
  /** Runs an act on conversations, moving on from the open one when it parks; answers whether the hub took it. */
  readonly act: (ids: readonly string[], act: RowAct) => Promise<boolean>;
}

// A held key undoes once. Module state: an undo redraws the list, and the hold must outlive it.
let heldUndoKey: string | null = null;

export function useListKeys(input: ListKeysInput): { readonly planForward: (ids: readonly string[], wrap?: boolean) => (() => void) | null } {
  const latest = useRef(input);
  latest.current = input;

  /** Snapshots where the conversation on screen goes once these park; the returned function goes there. */
  const planForward = useStableCallback((ids: readonly string[], wrap = true): (() => void) | null => {
    const shown = latest.current.openId;
    if (shown === null || !ids.includes(shown)) return null;
    const parking = new Set(ids);
    const at = latest.current.ordered.findIndex((c) => c.id === shown);
    const candidates = at === -1 ? [] : [...latest.current.ordered.slice(at + 1), ...(wrap ? latest.current.ordered.slice(0, at) : [])].filter((c) => !parking.has(c.id)).map((c) => c.id);
    return () => {
      const { openId, ordered, onOpen, onNew } = latest.current;
      if (openId !== shown) return;
      // Another tab can settle, snooze, or delete a candidate while the park is on its way.
      const now = new Date().toISOString();
      const byId = new Map(ordered.map((c) => [c.id, c]));
      const next = candidates.find((id) => {
        const c = byId.get(id);
        return c !== undefined && inPlay(c, now);
      });
      if (next) onOpen(next);
      else onNew();
    };
  });

  // The list's act moves on once a park lands.
  const settle = useStableCallback((id: string): void => void latest.current.act([id], { kind: 'settle' }));

  useEffect(() => registerSettleAndAdvance(settle), [settle]);
  // A send that moves on stops at the end of the list, at a new chat, instead of going round.
  useEffect(() => registerAdvanceToNext((id) => planForward([id], false) ?? (() => latest.current.onNew())), [planForward]);

  const onKey = useStableCallback((event: KeyboardEvent): void => {
    if (event.target instanceof Element && event.target.closest('[data-keybinding-capture]')) return;
    if (event.repeat && event.code === heldUndoKey) {
      // A held undo key's repeats never fall through to a text box's own undo.
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (!MODIFIER_KEYS.has(event.key)) heldUndoKey = null;
    if (event.defaultPrevented || document.querySelector(PALETTE_OPEN) !== null || document.querySelector(MODEL_PICKER_OPEN) !== null) return;
    const { openId, rowIds, onOpen } = latest.current;
    const command = keyCommandOf(event, {
      matchCommand: (c) => c === 'thread.previous' || c === 'thread.next' || c === 'thread.undo' || c === 'thread.settle' || c === 'thread.pin',
      // While the notice shows, the undo key undoes it even from a text box.
      context: () => ({ editableFocus: isEditableFocused(event.target) && !undoStore.claimsShortcut() }),
    });
    if (command !== 'thread.undo' && !MODIFIER_KEYS.has(event.key)) undoStore.releaseShortcut();
    if (event.repeat && command !== null) return;
    const claim = (): void => {
      event.preventDefault();
      event.stopPropagation();
    };
    switch (command) {
      case 'thread.previous':
      case 'thread.next': {
        const target = resolveAdjacentThreadId({ threadIds: rowIds, currentThreadId: openId, direction: command === 'thread.previous' ? 'previous' : 'next' });
        if (target === null) return;
        claim();
        onOpen(target);
        return;
      }
      case 'thread.undo':
        if (!undoStore.claimsShortcut() && undoStore.getNotice() === null) return;
        claim();
        heldUndoKey = event.code;
        void undoStore.undoLatest();
        return;
      case 'thread.settle':
      case 'thread.pin': {
        if (openId === null || document.querySelector(TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR) !== null) return;
        const open = latest.current.ordered.find((c) => c.id === openId);
        if (!open) return;
        claim();
        if (command === 'thread.pin') void latest.current.act([openId], { kind: open.pinnedAt ? 'unpin' : 'pin' });
        else if (open.settledAt) void latest.current.act([openId], { kind: 'unsettle' });
        else settle(openId);
        return;
      }
      default:
    }
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => onKey(event);
    // Pastes from a menu and drops edit text without a key press.
    const onInput = () => undoStore.releaseShortcut();
    // Captured, so the walk and undo keys reach the list before a text box takes them.
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('input', onInput, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('input', onInput, true);
    };
  }, [onKey]);

  return { planForward };
}
