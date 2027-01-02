/**
 * Start on a day (VAN-3211): a day, the plan the work goes in, and the press
 * that is the reader's yes. The hub fills both in: the next working day, and
 * their own plan for it, or the plan this work unblocks. "Goes in" shows
 * only when another plan starts that day, since there is nothing to pick
 * before one does.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { DayOffer } from '../../../hub/src/tracking/plan-day.ts';
import { Icon } from '../kit/icon.tsx';
import { useDismiss, WriteError } from '../kit/controls.tsx';
import { useFit } from '../kit/picker.tsx';
import { get } from '../lib/api.ts';

/** What the reader took: the day, the plan as the hub takes it, and both in words. */
export interface PickedDay {
  readonly on: string;
  readonly plan: string;
  /** Mon, Jan 4 */
  readonly says: string;
  /** The plan's name, where it is not one that starts by itself. */
  readonly into?: string;
}

/** What a pick did, in a sentence about the work named. */
export const startsOn = (what: string, d: PickedDay): string => (d.into ? `${what} is in ${d.into}, which starts on ${d.says}.` : `${what} starts by itself on ${d.says}.`);

interface DayPickProps {
  /** The item's address in the API: what the day is for. */
  readonly at: string;
  readonly label: string;
  /** The day it starts on now. */
  readonly on?: string;
  /** The day is for the work of a Start card on the item, not the item. */
  readonly card?: boolean;
  /** Only the day is picked: a plan goes in no plan. */
  readonly dayOnly?: boolean;
  readonly disabled?: boolean;
  readonly className?: string;
  readonly take: (d: PickedDay) => void;
}

export function DayPick({ label, disabled, className = 'btn', ...o }: DayPickProps) {
  const [open, setOpen] = useState(false);
  const at = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, at);
  useFit(open, pop);
  return (
    <div ref={at} className="day-pick">
      <button type="button" className={className} aria-haspopup="dialog" aria-expanded={open} disabled={disabled} onClick={() => setOpen(!open)}>
        {label}
        <Icon name="chevron" size={12} />
      </button>
      {open ? (
        <div ref={pop} className="day-pop" role="dialog" aria-label={label}>
          <Form {...o} take={(d) => { close(); o.take(d); }} />
        </div>
      ) : null}
    </div>
  );
}

function Form({ at, on, card, dayOnly, take }: Omit<DayPickProps, 'label' | 'disabled' | 'className'>) {
  const id = useId();
  const day = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState(on);
  const [offer, setOffer] = useState<DayOffer | undefined>(undefined);
  const [plan, setPlan] = useState<string | undefined>(undefined);
  const [listed, setListed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    const query = new URLSearchParams({ ...(picked ? { on: picked } : {}), ...(card ? { card: 'true' } : {}) }).toString();
    setError(null);
    get<DayOffer>(`${at}/day${query ? `?${query}` : ''}`, stop.signal)
      .then((o) => {
        setOffer(o);
        setPlan(undefined);
      })
      .catch((e: Error) => (stop.signal.aborted ? undefined : setError(e.message)));
    return () => stop.abort();
  }, [at, picked, card]);
  // The day's own plan first and a new one last: with nothing between them there is no choice to make.
  const plans = !dayOnly && offer && offer.plans.length > 2 ? offer.plans : [];
  const chosen = offer?.plans.find((x) => x.value === (plan ?? offer.pick));
  const stale = !!picked && picked !== offer?.on;
  const go = (): void => {
    if (!offer || !chosen) return;
    take({ on: offer.on, plan: chosen.value, says: offer.says, ...(chosen.asks ? { into: chosen.title } : {}) });
  };
  return (
    <>
      <div className="day-f">
        <span id={`${id}-on`}>Start on</span>
        <span className="day-sel">
          <b>{offer && !stale ? offer.says : '…'}</b>
          <Icon name="chevron" size={12} />
          <input ref={day} type="date" aria-labelledby={`${id}-on`} required min={offer?.first} value={picked ?? offer?.on ?? ''} onClick={() => day.current?.showPicker()} onChange={(e) => (e.currentTarget.value ? setPicked(e.currentTarget.value) : undefined)} />
        </span>
      </div>
      {plans.length ? (
        <div className="day-f">
          <span id={`${id}-in`}>Goes in</span>
          <button type="button" className="day-sel" aria-haspopup="listbox" aria-expanded={listed} aria-labelledby={`${id}-in ${id}-now`} onClick={() => setListed(!listed)}>
            <b id={`${id}-now`}>{chosen?.title}</b>
            <Icon name="chevron" size={12} />
          </button>
          {listed ? (
            <div className="day-list" role="listbox" aria-labelledby={`${id}-in`}>
              {plans.map((x) => (
                <button key={x.value} type="button" role="option" aria-selected={x === chosen} onClick={() => { setPlan(x.value); setListed(false); }}>
                  <span>
                    {x === chosen ? <Icon name="check" size={12} /> : null}
                    {x.title}
                  </span>
                  {x.line ? <small>{x.line}</small> : null}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      <WriteError text={error} />
      <div>
        <button type="button" className="btn primary" disabled={!offer || stale || !!error} onClick={go}>
          Start on {offer && !stale ? offer.weekday : 'that day'}
        </button>
      </div>
    </>
  );
}
