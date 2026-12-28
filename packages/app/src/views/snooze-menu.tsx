/**
 * Snooze (VAN-3141): one menu for the Inbox's card, Today's lead ask, and
 * the item page. It offers the choices of the item's space, and a day and
 * time the reader picks on their own clock, and sends the one they take
 * through the hold verb; the hub works out when a choice ends.
 */
import { useCallback, useRef, useState, type FormEvent } from 'react';
import { dayOf, instantOf, whenText } from '../../../hub/src/day.ts';
import { useWrite } from '../lib/write.ts';
import { useDismiss, WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';

/** What a snooze did, as the line above the next card says it: a choice by its name, a picked time as the reader's clock reads it. */
export const snoozedUntil = (until: string): string => `Snoozed: out of your Inbox until ${/^\d{4}-/.test(until) ? whenText(until) : `${until.charAt(0).toLowerCase()}${until.slice(1)}`}.`;

/** The choices themselves: the space's own, and a picked day and time. A menu holds them, here or on an item's card. */
export function SnoozeChoices({ items, choices, onDone }: { /** What to snooze: one item, or every item of a stack. */ readonly items: readonly string[]; readonly choices: readonly string[]; readonly onDone?: (until: string) => void }) {
  const w = useWrite();
  const take = (snooze: string): void =>
    void (async () => {
      // The page is read again once, after the last of them.
      for (const [i, item] of items.entries()) if (!(await w.run('POST', `/api/v1/items/${encodeURIComponent(item)}/hold`, { snooze }, i < items.length - 1 ? () => undefined : undefined))) return;
      onDone?.(snooze);
    })();
  const pick = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const wall = Date.parse(`${String(f.get('day'))}T${String(f.get('time'))}Z`);
    if (Number.isNaN(wall)) return;
    const until = instantOf(wall);
    if (until.getTime() <= Date.now()) return w.fail('That time has passed. Pick a later one.');
    take(until.toISOString());
  };
  return (
    <>
      {choices.map((c) => (
        <button key={c} role="menuitem" type="button" disabled={w.busy} onClick={() => take(c)}>
          {c}
        </button>
      ))}
      <form className="snooze-day" onSubmit={pick}>
        <label>
          Pick a day <input className="field" type="date" name="day" min={dayOf()} defaultValue={dayOf(Date.now() + 86_400_000)} required />
        </label>
        <label>
          And a time <input className="field" type="time" name="time" defaultValue="09:00" required />
        </label>
        <button className="btn sm" disabled={w.busy}>
          Snooze
        </button>
      </form>
      <WriteError text={w.error} />
    </>
  );
}

export function SnoozeMenu({ items, choices, onDone }: { readonly items: readonly string[]; readonly choices: readonly string[]; readonly onDone?: (until: string) => void }) {
  const [open, setOpen] = useState(false);
  const at = useRef<HTMLDetailsElement>(null);
  useDismiss(open, useCallback(() => setOpen(false), []), at);
  const done = (until: string): void => {
    setOpen(false);
    onDone?.(until);
  };
  return (
    <details ref={at} className="item-more item-hand snooze" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="btn sm" aria-label="Snooze: take it out of your Inbox until later">
        <Icon name="clock" size={14} />
        <span className="lbl">Snooze</span>
      </summary>
      <div className="menu" role="menu">
        <SnoozeChoices items={items} choices={choices} onDone={done} />
      </div>
    </details>
  );
}

/** Brings a snoozed item back now. */
export function UnsnoozeButton({ item, onDone }: { readonly item: string; readonly onDone?: () => void }) {
  const w = useWrite();
  return (
    <>
      <button type="button" className="btn sm" disabled={w.busy} onClick={() => void w.run('POST', `/api/v1/items/${encodeURIComponent(item)}/release`, { snooze: true }).then((ok) => ok && onDone?.())}>
        Unsnooze
      </button>
      <WriteError text={w.error} />
    </>
  );
}
