/**
 * Send to Chief of Staff, as the panel Outlook opens for it (VAN-5076). With
 * one email picked it opens the hub's front door for it in the person's
 * browser, which asks before anything is sent, and the panel goes away. With
 * none or several it says to pick one, and waits. It signs in to nothing.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { goLink, type GoPoints } from '../../../hub/src/go/acts.ts';
import { LABELS } from '../../../office/src/buttons.ts';
import { SproutFace } from '../frame/sprout-face.tsx';
import type { MailFollow } from './mail.ts';

export interface SendDoor {
  readonly follow: MailFollow;
  /** Opens an address in the person's browser; false when a browser blocked it, which it does not after a press on this page. */
  open(href: string): boolean;
  /** Takes the panel away, or puts Sprout's pane back in it. */
  leave(): void;
}

export function SendPage({ door, origin }: { readonly door: SendDoor; readonly origin: string }) {
  const picked = useSyncExternalStore(door.follow.onChange, door.follow.now);
  const [sent, setSent] = useState(false);
  const first = useRef(true);
  const send = (mail: GoPoints): void => {
    if (!door.open(goLink(origin, 'tell', mail))) return;
    setSent(true);
    door.leave();
  };
  // The press on Outlook's button was for the email picked then; one picked later takes a press here.
  useEffect(() => {
    if (!picked || !first.current) return;
    first.current = false;
    if (picked.kind === 'one') send(picked.mail);
  }, [picked]);

  const says = sent
    ? 'Vantage is open in your browser. Say yes there to send the email.'
    : picked?.kind === 'one'
      ? (picked.mail.subject ?? 'The email you picked')
      : picked?.kind === 'several'
        ? 'You picked more than one email. Pick just one.'
        : 'Pick an email in the list first.';
  return (
    <div className="spane">
      <main className="spane-out" aria-busy={!picked}>
        <SproutFace state={picked ? 'resting' : 'working'} size={40} label="Sprout" />
        {picked ? (
          <>
            <h1>{LABELS.send}</h1>
            <p role="status">{says}</p>
            {picked.kind === 'one' && !sent ? (
              <button type="button" className="btn primary" onClick={() => send(picked.mail)}>
                Send
              </button>
            ) : null}
          </>
        ) : null}
      </main>
    </div>
  );
}
