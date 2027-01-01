/**
 * What the reader's jobs delivered, in their journal day (VAN-5071): each
 * delivery folded to one line where it arrived, so the day reads past it,
 * and opened in place to read it whole. It is shown here and never
 * written into the day. A delivery that arrived before a subject was
 * written sits before that subject's heading; the rest close the day.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { JournalModel } from '../../../hub/src/web/journal-page.ts';
import type { JournalDelivery } from '../../../hub/src/web/journal-delivered.ts';
import { clockText } from '../../../hub/src/web/journal-days.ts';
import { Icon } from '../kit/icon.tsx';

/** The one color every delivery wears, on the day, in the subjects, and on the clock. */
export const DELIVERED_COLOR = 'var(--path-violet)';

/** A delivery's own anchor, which the subjects list jumps to. */
export const deliveryAnchor = (d: Pick<JournalDelivery, 'run'>): string => `dl-${d.run}`;

/** What a delivery's line says after its time: what waits on the reader, else what it made. */
export const deliveryGist = (d: JournalDelivery): string => (d.restricted ? 'in your restricted area' : d.review ? `${d.review} to review` : d.words);

/** A card's one line: what ran, when, what it made, and what waits on its person. */
function Head({ d, h24 }: { readonly d: JournalDelivery; readonly h24: boolean }) {
  return (
    <>
      <span className="jr-dl-ic">
        <Icon name={d.restricted ? 'lock' : 'bee'} size={13} />
      </span>
      <span className="jr-dl-t">
        <b>{d.title}</b>
        <span>
          Delivered {clockText(d.minute, h24)} · {d.words}
        </span>
      </span>
      {d.review ? <span className="jr-dl-need">{d.review} to review</span> : null}
      {d.restricted ? <span className="jr-dl-only">Restricted</span> : null}
    </>
  );
}

function Card({ d, h24 }: { readonly d: JournalDelivery; readonly h24: boolean }) {
  const [open, setOpen] = useState(false);
  const label = `${d.title}, delivered ${clockText(d.minute, h24)}`;
  // Seen by an admin viewing as its person: that it ran and where shows; what it made in their area does not open.
  if (d.kept) {
    return (
      <section className="jr-dl kept" data-anchor={deliveryAnchor(d)} aria-label={label}>
        <div className="jr-dl-head">
          <Head d={d} h24={h24} />
        </div>
      </section>
    );
  }
  return (
    <section className={open ? 'jr-dl open' : 'jr-dl'} data-anchor={deliveryAnchor(d)} aria-label={label}>
      <button type="button" className="jr-dl-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Head d={d} h24={h24} />
        <span className="jr-dl-chev">
          {open ? 'Hide' : 'Show'}
          <Icon name="chevron" size={12} />
        </span>
      </button>
      {open ? (
        <div className="jr-dl-body">
          {d.html ? <div className="rec-body jr-dl-text" dangerouslySetInnerHTML={{ __html: d.html }} /> : null}
          {d.things.length ? (
            <ul className="jr-dl-things">
              {d.things.map((t, i) => (
                <li key={i}>
                  <a className="link" href={t.href}>
                    {t.title}
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
          <p className="jr-dl-foot">
            <span>From {d.job}. Shown here, not written into your journal.</span>
            <a href={d.href}>
              Open
              <Icon name="open" size={12} />
            </a>
          </p>
        </div>
      ) : null}
    </section>
  );
}

/** Where a card goes before a subject's heading: before the block that holds it, and before a restricted passage it opens. */
function placeOf(head: Element): Element {
  let at = head;
  while (at.parentElement && !at.parentElement.classList.contains('jr-text')) at = at.parentElement;
  const text = at.parentElement;
  const area = text && at === text.firstElementChild ? text.closest('.jr-area') : null;
  return area ?? at;
}

/** The day's deliveries: each placed before its subject in the drawn day, and those after every subject, or whose subject is gone, at its end. */
export function DeliveredInDay({ v, h24 }: { readonly v: JournalModel; readonly h24: boolean }) {
  const [slots, setSlots] = useState<ReadonlyMap<string, HTMLElement>>(new Map());
  // Its own mark finds the day it sits in: a parent's ref is not yet set when this runs.
  const mark = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const root = mark.current?.closest('.jr-day');
    const made = new Map<string, HTMLElement>();
    for (const d of v.delivered) {
      const head = d.before && root ? root.querySelector(`.jr-text [data-anchor="${CSS.escape(d.before)}"]`) : null;
      const at = head ? placeOf(head) : null;
      if (!at?.parentNode) continue;
      const slot = document.createElement('div');
      at.parentNode.insertBefore(slot, at);
      made.set(d.run, slot);
    }
    setSlots(made);
    return () => {
      for (const s of made.values()) s.remove();
    };
  }, [v.delivered, v.body]);
  return (
    <>
      <span ref={mark} hidden />
      {v.delivered.map((d) => {
        const slot = slots.get(d.run);
        return slot ? createPortal(<Card d={d} h24={h24} />, slot, d.run) : null;
      })}
      <div className="jr-dl-end">
        {v.delivered
          .filter((d) => !slots.has(d.run))
          .map((d) => (
            <Card key={d.run} d={d} h24={h24} />
          ))}
      </div>
    </>
  );
}
