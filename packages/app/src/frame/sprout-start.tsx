/**
 * The one way a page brings Sprout to a thing. Ask on a card opens
 * the person's one conversation on the thing, with a mention of it in the
 * message box (VAN-5021 point 7). A step's own button on an
 * item (VAN-5043) opens a conversation on that step's work, or the one
 * already open on it (VAN-5085). Either way the
 * person stays on the page they were on, and nothing moves or wakes.
 */
import { WriteError } from '../kit/controls.tsx';
import { useState } from 'react';
import type { AboutRef, ConversationSummary } from '../../../hub/src/sprout/contract.ts';
import { SPROUT_API } from '../../../hub/src/sprout/contract.ts';
import { send } from '../lib/api.ts';
import { mentionSource } from '../chat/composer/menu-items.ts';
import { Icon } from '../kit/icon.tsx';
import { dock as shared, type DockStore } from './dock-store.ts';

export interface SproutStartProps {
  readonly about: AboutRef;
  /** The button's words: Ask Sprout, or the step's job (Shape it with Sprout). */
  readonly label: string;
  /** What pressing it does, for its title. */
  readonly says: string;
  readonly small?: boolean;
  /** The lead button of its row. */
  readonly lead?: boolean;
  /** Quiet, beside a card's other acts. */
  readonly quiet?: boolean;
  /** Drawn as a card's verdict, with this line under its label: where the step is the card's next one (VANW-1492). */
  readonly verdict?: string;
  /** The reader's conversation already on this step (VAN-5085): the press opens it, and makes none. */
  readonly opens?: string | undefined;
  /** Drawn as a row of a menu, which this shuts. */
  readonly menu?: () => void;
  readonly from?: DockStore;
}

export function SproutStart({ about, label, says, small, lead, quiet, verdict, opens, menu, from = shared }: SproutStartProps) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const open = (): void => {
    if (opens) {
      from.open(opens);
      return;
    }
    if (!('step' in about && about.step)) {
      const address = 'item' in about ? about.item : 'run' in about ? `runs/${about.run}` : about.thing;
      from.ask(address, mentionSource(address));
      return;
    }
    setBusy(true);
    setErr(null);
    send<ConversationSummary>('POST', SPROUT_API, { about })
      .then((c) => {
        setBusy(false);
        from.open(c.id);
      })
      .catch((e: Error) => {
        setBusy(false);
        setErr(e.message);
      });
  };
  if (menu)
    return (
      <button type="button" role="menuitem" title={says} onClick={() => { menu(); open(); }}>
        {label}
      </button>
    );
  return (
    <>
      {verdict !== undefined ? (
        <button type="button" className={`sg-v${lead ? ' primary' : ''}`} disabled={busy} onClick={open} title={says}>
          <span className="sg-vl">
            <Icon name="chat" size={14} />
            {label}
          </span>
          <span className="sg-vr">{verdict}</span>
        </button>
      ) : (
        <button type="button" className={['btn', lead ? 'primary' : '', quiet ? 'ghost' : '', small ? 'sm' : ''].filter(Boolean).join(' ')} disabled={busy} onClick={open} title={says}>
          <Icon name="chat" size={14} />
          <span className="lbl">{label}</span>
        </button>
      )}
      <WriteError text={err ?? null} />
    </>
  );
}
