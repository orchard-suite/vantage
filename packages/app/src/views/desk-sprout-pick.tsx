/**
 * What Sprout's morning read said of the open card (VAN-5042 point 13): its
 * pick and the reason, marked as Sprout's, beside the card's own choices.
 * It presses nothing. A card that changed since the read says so, with no
 * pick.
 */
import type { StageView } from '../../../hub/src/web/desk-stage-model.ts';
import { Icon } from '../kit/icon.tsx';

const clock = (at: string): string => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export function SproutPickLine({ s }: { readonly s: StageView }) {
  const r = s.sprout;
  if (!r) return null;
  if ('changed' in r)
    return (
      <p className="sg-sprout changed" aria-label="Sprout's read">
        <Icon name="chat" size={13} />
        <span>This card changed since Sprout read it at {clock(r.at)}, so it shows no pick.</span>
      </p>
    );
  return (
    <p className="sg-sprout" aria-label="Sprout's pick">
      <Icon name="chat" size={13} />
      <span>
        <b>Sprout would pick {r.pick}.</b> {r.reason}
      </span>
      <small>Read at {clock(r.at)}. Nothing was pressed.</small>
    </p>
  );
}
