/**
 * Asks before a conversation is deleted for good, and hands focus back to
 * whatever asked once it is done.
 */
import type { RefObject } from 'react';
import { Button } from '../ui/button.tsx';
import { AlertDialog, AlertDialogClose, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogPopup, AlertDialogTitle } from '../ui/dialog.tsx';

export function DeleteConversationDialog(props: { readonly open: boolean; readonly title: string; readonly askedFrom: RefObject<HTMLElement | null>; readonly onCancel: () => void; readonly onDelete: () => void }) {
  return (
    <AlertDialog open={props.open} onOpenChange={(open) => (open ? undefined : props.onCancel())}>
      <AlertDialogPopup finalFocus={props.askedFrom}>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this conversation?</AlertDialogTitle>
          <AlertDialogDescription>"{props.title}" and everything said in it is removed for good.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="outline" />}>Cancel</AlertDialogClose>
          <Button variant="destructive" onClick={props.onDelete}>
            Delete
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}
