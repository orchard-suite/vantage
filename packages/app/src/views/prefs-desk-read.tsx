/**
 * The person's own switch for the Desk's morning read (VAN-5042 point 13):
 * Sprout reads their Desk each morning and writes its pick and reason on
 * each card. It shows only where an admin turned the read on for the hub.
 */
import { Switch } from '../kit/controls.tsx';
import { Row } from '../kit/settings.tsx';

export function DeskReadRow({ allowed, on, onFlip }: { readonly allowed: boolean; readonly on: boolean; readonly onFlip: (on: boolean) => void }) {
  if (!allowed) return null;
  return (
    <Row label="Read my Desk each morning" small="Sprout reads the cards that wait on you once each morning and writes what it would pick on each, and why. It presses nothing. Each read counts in your model use.">
      <Switch on={on} label="Read my Desk each morning" onFlip={onFlip} />
    </Row>
  );
}
