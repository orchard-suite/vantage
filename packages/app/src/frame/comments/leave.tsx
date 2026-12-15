/**
 * Leaving a page with comments not sent (VAN-5068 point 8). Moving to
 * another page of the hub asks, once a comment was added or changed on this
 * visit: Send to Sprout, Keep for later, or Stay. Closing the tab gets the
 * browser's own warning. Either way the comments are already saved; asking
 * only offers to send them before the reader goes.
 */
import { useEffect, useRef, useState } from 'react';
import { AlertDialog, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogPopup, AlertDialogTitle } from '../../chat/ui/dialog.tsx';
import { Button } from '../../chat/ui/button.tsx';
import { addLeaveStop } from '../../lib/router.ts';
import { bare, freshVisit, touchedHere, useComments } from './model.ts';

export function LeaveAsk({ page, drafts }: { readonly page: string; readonly drafts: number }) {
  const [going, setGoing] = useState<(() => void) | null>(null);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const comments = useComments();
  const held = useRef({ page, drafts });
  held.current = { page, drafts };

  useEffect(() => {
    const asks = (): boolean => held.current.drafts > 0 && touchedHere(held.current.page);
    const stop = addLeaveStop((to, go) => {
      if (!asks() || bare(`${to.pathname}${to.search}`) === held.current.page) return false;
      setProblem(null);
      setGoing(() => go);
      return true;
    });
    const unload = (e: BeforeUnloadEvent): void => {
      if (asks()) e.preventDefault();
    };
    addEventListener('beforeunload', unload);
    return () => {
      stop();
      removeEventListener('beforeunload', unload);
    };
  }, []);

  const leave = (): void => {
    const go = going;
    setGoing(null);
    go?.();
  };
  const send = async (): Promise<void> => {
    setSending(true);
    try {
      await comments.send(page, '');
      leave();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'The comments did not send.');
    } finally {
      setSending(false);
    }
  };
  return (
    <AlertDialog open={going !== null} onOpenChange={(open) => (open ? undefined : setGoing(null))}>
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle>Send your comments first?</AlertDialogTitle>
          <AlertDialogDescription>
            {drafts === 1 ? 'A comment on this page is' : `${drafts} comments on this page are`} not sent yet. They are saved either way, and wait here when you come back.
          </AlertDialogDescription>
          {problem ? <p className="m-0 text-xs text-bad-ink">{problem}</p> : null}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <Button variant="ghost" onClick={() => setGoing(null)}>
            Stay
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              freshVisit(page);
              leave();
            }}
          >
            Keep for later
          </Button>
          <Button disabled={sending} onClick={() => void send()}>
            {sending ? 'Sending' : 'Send to Sprout'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}
