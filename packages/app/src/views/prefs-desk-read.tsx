/**
 * The person's own switch for the Desk's morning read (VAN-5042 point 13):
 * Sprout reads their Desk each morning and writes its pick and reason on
 * each card. It shows only where an admin turned the read on for the hub.
 * Beside it, the person's default persona.
 */
import { Switch } from '../kit/controls.tsx';
import { Row } from '../kit/settings.tsx';

/** The persona a new conversation of the person's follows when they pick none in it (VAN-5046 point 7). It shows when more than one is open to them. */
export function PersonaRow({ open, org, mine, onPick }: { readonly open: readonly string[]; readonly org: string; readonly mine: string; readonly onPick: (persona: string) => void }) {
  if (open.length < 2 && !mine) return null;
  return (
    <Row label="Default persona" small="The persona a new conversation of yours follows until you pick another in it. A persona an admin turns off or closes to you falls back to the organization's.">
      <select className="field" aria-label="Default persona" value={mine} onChange={(e) => onPick(e.target.value)}>
        <option value="">The organization's ({org})</option>
        {open.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
    </Row>
  );
}

/** The machine of the person's own their conversations run on first, while the hub reaches it (ORC-0077 point 4). It shows once they named one. */
export function HostRow({ machines, mine, onPick }: { readonly machines: readonly string[]; readonly mine: string; readonly onPick: (machine: string) => void }) {
  if (!machines.length && !mine) return null;
  return (
    <Row label="Where your conversations run" small="A new conversation, and an item you start, runs on this machine while it is on and connected. When it is away, it runs where the hub would run it.">
      <select className="field" aria-label="Where your conversations run" value={mine} onChange={(e) => onPick(e.target.value)}>
        <option value="">Where the hub runs them</option>
        {[...machines, ...(mine && !machines.includes(mine) ? [mine] : [])].map((name) => (
          <option key={name} value={name}>
            {`Your machine, ${name}`}
          </option>
        ))}
      </select>
    </Row>
  );
}

export function DeskReadRow({ allowed, on, onFlip }: { readonly allowed: boolean; readonly on: boolean; readonly onFlip: (on: boolean) => void }) {
  if (!allowed) return null;
  return (
    <Row label="Read my Inbox each morning" small="Sprout reads the cards that wait on you once each morning and writes what it would pick on each, and why. It presses nothing. Each read counts in your model use.">
      <Switch on={on} label="Read my Inbox each morning" onFlip={onFlip} />
    </Row>
  );
}
