/**
 * The one button that hands words to the person's chief of staff (VAN-5021
 * point 7). What a person asks about their day, or about many things at
 * once, goes to today's conversation, whichever chat the dock shows; the
 * green briefcase says so everywhere. An ask about the one thing in front
 * of them stays with `SproutStart`. The words land in the message box, for
 * the person to send.
 */
import type { ReactNode } from 'react';
import { Icon } from '../kit/icon.tsx';
import { dock } from './dock-store.ts';

export const ASK_CHIEF = 'Ask my chief of staff';
const HANDS = "Puts the words in your chief of staff's chat, for you to send.";

export function AskChief({ ask, children = ASK_CHIEF, className = 'btn sm', disabled = false, says = HANDS, label, size = 14, before }: { readonly ask: string; /** Its words; none for a button that is its mark alone, which `label` names. */ readonly children?: ReactNode; readonly className?: string; readonly disabled?: boolean; readonly says?: string; readonly label?: string; readonly size?: number; /** What closes first: a menu, a panel. */ readonly before?: () => void }) {
  return (
    <button
      type="button"
      className={`${className} to-chief`}
      title={says}
      aria-label={label}
      disabled={disabled}
      onClick={() => {
        before?.();
        dock.toChief(ask);
      }}
    >
      <Icon name="briefcase" size={size} />
      {children}
    </button>
  );
}
