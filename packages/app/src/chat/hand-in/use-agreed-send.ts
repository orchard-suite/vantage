/**
 * Sends the words a person already agreed to, by a button that says it
 * sends: once for each hand-in, when their chat is read. Where a send would
 * mean something else (a plan's change, a queued message's new words, files
 * that wait in the box), the words go in the box for the person to send.
 */
import { useEffect } from 'react';
import type { HandIn } from './hand-in.ts';
import { didIt } from '../../lib/did.ts';

interface Box {
  readonly read: () => string;
  readonly write: (words: string) => void;
}

export function useAgreedSend(o: { readonly handIn: HandIn | undefined; readonly ready: boolean; /** Whether a send now would mean something else. */ readonly held: boolean; /** Whether the send starts the conversation, which takes the box with it. */ readonly starts: boolean; readonly box: Box; readonly send: (words: string) => boolean; readonly done: ((id: string) => void) | undefined }): void {
  const now = o.ready && o.handIn?.agreed ? o.handIn : undefined;
  useEffect(() => {
    if (!now) return;
    o.done?.(now.id);
    if (now.points?.mail) didIt('mail-to-work');
    const typed = o.box.read();
    const said = now.say ?? '';
    if (o.held || (o.starts && typed.trim())) o.box.write([typed.trim(), said].filter(Boolean).join('\n\n'));
    else if (o.send(said) && typed) o.box.write(typed);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each hand-in
  }, [now?.id]);
}
