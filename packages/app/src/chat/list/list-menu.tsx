// upstream: t3code sidebar.select@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * The menu a right click opens on the list, at the pointer: what can be done
 * to the conversation under it, or to every selected one when it is one of
 * them. The counts say how many it acts on. Delete asks first and cannot be
 * undone.
 */
import { useState } from 'react';
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { copyChatLink } from '../lib/chat-link.ts';
import { Button } from '../ui/button.tsx';
import { AlertDialog, AlertDialogClose, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogPopup, AlertDialogTitle } from '../ui/dialog.tsx';
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuSub, MenuSubPopup, MenuSubTrigger } from '../ui/menu.tsx';
import type { RowAct } from './list-row.tsx';
import type { ListSection } from './sections.ts';
import { chatTurn, type Turn } from './turns.ts';
import { resolveSnoozePresets, SnoozeMenuItems } from './snooze-menu.tsx';

/** What the menu is open on: where the pointer was, and the conversations it acts on. */
export interface MenuTarget {
  readonly x: number;
  readonly y: number;
  readonly targets: ReadonlyArray<{ readonly conversation: ConversationSummary; readonly section: ListSection }>;
}

const NEW: ReadonlySet<Turn | null> = new Set<Turn>(['done', 'failed', 'woke']);

/** Whether a person says where the conversation is kept: one on an item or a page stands in its thing's space, and the day's stands alone. */
const moves = (c: ConversationSummary): boolean => !c.day && !c.mark && (!c.space || c.space.kept === true);

const counted = (label: string, n: number): string => (n > 1 ? `${label} (${n})` : label);

/** A point on the screen as the menu's anchor. */
const pointAt = (x: number, y: number) => ({ getBoundingClientRect: () => DOMRect.fromRect({ x, y, width: 0, height: 0 }) });

export function ListMenu({ at, onClose, onAct, onRename }: { readonly at: MenuTarget | null; readonly onClose: () => void; readonly onAct: (ids: readonly string[], act: RowAct) => void; readonly onRename: (id: string) => void }) {
  const [presets, setPresets] = useState(() => resolveSnoozePresets(new Date()));
  const targets = at?.targets ?? [];
  const ids = targets.map((t) => t.conversation.id);
  const n = ids.length;
  const allPinned = targets.every((t) => t.section === 'pinned');
  const allSettled = targets.every((t) => t.section === 'settled');
  const allSnoozed = targets.every((t) => t.section === 'snoozed');
  // Failed, done, or back from a snooze since the person last looked: marking it read is how the word leaves without opening it.
  const now = new Date().toISOString();
  const anyNew = targets.some((t) => t.section !== 'snoozed' && NEW.has(chatTurn(t.conversation, now)));
  const act = (a: RowAct) => {
    onClose();
    onAct(ids, a);
  };
  return (
    <Menu
      open={at !== null}
      onOpenChange={(open) => {
        if (open) setPresets(resolveSnoozePresets(new Date()));
        else onClose();
      }}
    >
      <MenuPopup anchor={at ? pointAt(at.x, at.y) : null} side="bottom" align="start" sideOffset={0}>
        {n === 1 ? (
          <MenuItem
            onClick={() => {
              onClose();
              onRename(ids[0]!);
            }}
          >
            Rename
          </MenuItem>
        ) : null}
        {allSettled ? null : allPinned ? <MenuItem onClick={() => act({ kind: 'unpin' })}>{counted('Unpin', n)}</MenuItem> : <MenuItem onClick={() => act({ kind: 'pin' })}>{counted('Pin', n)}</MenuItem>}
        {allSnoozed ? (
          <MenuItem onClick={() => act({ kind: 'wake' })}>{counted('Wake', n)}</MenuItem>
        ) : (
          <MenuSub>
            <MenuSubTrigger>{counted('Snooze', n)}</MenuSubTrigger>
            <MenuSubPopup>
              <SnoozeMenuItems presets={presets} onPick={(until) => act({ kind: 'snooze', until })} onCustom={() => act({ kind: 'custom-snooze' })} />
            </MenuSubPopup>
          </MenuSub>
        )}
        {allSettled ? <MenuItem onClick={() => act({ kind: 'unsettle' })}>{counted('Un-settle', n)}</MenuItem> : <MenuItem onClick={() => act({ kind: 'settle' })}>{counted('Settle', n)}</MenuItem>}
        {anyNew ? <MenuItem onClick={() => act({ kind: 'seen' })}>{counted('Mark read', n)}</MenuItem> : <MenuItem onClick={() => act({ kind: 'unread' })}>{counted('Mark unread', n)}</MenuItem>}
        {targets.every((t) => moves(t.conversation)) ? <MenuItem onClick={() => act({ kind: 'pick-space' })}>{counted('Move to space…', n)}</MenuItem> : null}
        {n === 1 ? (
          <MenuItem
            onClick={() => {
              onClose();
              void copyChatLink(targets[0]!.conversation);
            }}
          >
            Copy link
          </MenuItem>
        ) : null}
        <MenuSeparator />
        <MenuItem variant="destructive" onClick={() => act({ kind: 'delete' })}>
          {counted('Delete', n)}
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

/** Asks before conversations are deleted: their person cannot bring one back. */
export function DeleteDialog({ doomed, onCancel, onDelete }: { readonly doomed: readonly ConversationSummary[]; readonly onCancel: () => void; readonly onDelete: () => void }) {
  const one = doomed.length === 1 ? doomed[0] : undefined;
  return (
    <AlertDialog open={doomed.length > 0} onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle>{one ? `Delete conversation "${one.title || 'New conversation'}"?` : `Delete ${doomed.length} conversations?`}</AlertDialogTitle>
          <AlertDialogDescription>{one ? 'It leaves your list, with everything said in it. You cannot bring it back.' : 'They leave your list, with everything said in them. You cannot bring them back.'}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="outline" />}>Cancel</AlertDialogClose>
          <Button variant="destructive" autoFocus onClick={onDelete}>
            Delete
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}
