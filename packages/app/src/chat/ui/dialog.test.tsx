import { withDom } from '../../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { page } from '../testing/page.ts';
import { useState } from 'react';
import { AlertDialog, AlertDialogAction, AlertDialogClose, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogPopup, AlertDialogTitle } from './dialog.tsx';
import { Button } from './button.tsx';

withDom();

/** A confirmation the way the chat asks one: Cancel closes, and the confirm button is the action unless it destroys something. */
function Confirm({ destructive, onAnswer }: { destructive: boolean; onAnswer: (yes: boolean) => void }) {
  const [open, setOpen] = useState(true);
  const answer = (yes: boolean) => {
    setOpen(false);
    onAnswer(yes);
  };
  return (
    <AlertDialog open={open}>
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle>Continue?</AlertDialogTitle>
          <AlertDialogDescription>This is the question.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="outline" />} onClick={() => answer(false)}>
            Cancel
          </AlertDialogClose>
          {destructive ? (
            <Button variant="destructive" onClick={() => answer(true)}>
              Confirm
            </Button>
          ) : (
            <AlertDialogAction onClick={() => answer(true)}>Confirm</AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}

describe('dialog initial focus', () => {
  test('a confirmation opens on its action, so Enter confirms', async () => {
    const answers: boolean[] = [];
    render(<Confirm destructive={false} onAnswer={(yes) => answers.push(yes)} />);
    const confirm = await page().findByRole('button', { name: 'Confirm' });
    await waitFor(() => expect(document.activeElement).toBe(confirm));
    fireEvent.click(document.activeElement!);
    expect(answers).toEqual([true]);
  });

  test('a destructive confirmation never opens on the button that destroys', async () => {
    render(<Confirm destructive onAnswer={() => {}} />);
    const confirm = await page().findByRole('button', { name: 'Confirm' });
    const cancel = page().getByRole('button', { name: 'Cancel' });
    await waitFor(() => expect(document.activeElement).toBe(cancel));
    expect(confirm.getAttribute('data-slot')).not.toBe('dialog-action');
  });

  test('the dialog names itself by its title and its description', async () => {
    render(<Confirm destructive={false} onAnswer={() => {}} />);
    const dialog = await page().findByRole('alertdialog');
    expect(document.getElementById(dialog.getAttribute('aria-labelledby') ?? '')?.textContent).toBe('Continue?');
    expect(document.getElementById(dialog.getAttribute('aria-describedby') ?? '')?.textContent).toBe('This is the question.');
  });
});
