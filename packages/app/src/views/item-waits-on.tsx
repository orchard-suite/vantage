/**
 * What an item waits on, by whose move it is (VAN-5106): what waits on the
 * reader with its way there, then what waits on anyone else with where it
 * stands. Each by its name, and only what is still open; what finished is
 * counted, and with nothing open there is no block at all.
 */
import { useState } from 'react';
import type { LinkGroup } from '../../../hub/src/tracking/related.ts';

type Target = LinkGroup['targets'][number];

/** How many of a group show before a press lists the rest. */
const SHOWN = 5;

const over = (t: Target): boolean => t.state?.cls === 'done' || t.state?.cls === 'parked';
const small = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);

function Group({ title, rows, mine }: { readonly title: string; readonly rows: readonly Target[]; readonly mine: boolean }) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, SHOWN);
  return (
    <section className="oi-links oi-waits" aria-label={title}>
      <h2>{title}</h2>
      <ul>
        {shown.map((t, i) => (
          <li key={`${t.url ?? t.text}-${i}`}>
            {t.url && !mine ? (
              <a className="oi-lt" href={t.url} title={t.title ? t.text : undefined}>
                {t.title ?? t.text}
              </a>
            ) : (
              <span className="oi-lt">{t.title ?? t.text}</span>
            )}
            {mine && t.url ? (
              <a className="btn sm" href={t.url} aria-label={`Review ${t.title ?? t.text}`}>
                Review
              </a>
            ) : t.state ? (
              <span className="oi-m">{small(t.state.text)}</span>
            ) : null}
          </li>
        ))}
      </ul>
      {rows.length > shown.length ? (
        <button type="button" className="oi-link" onClick={() => setAll(true)}>
          {`Show ${rows.length - shown.length} more`}
        </button>
      ) : null}
    </section>
  );
}

/** `mine` names the items whose next move is the reader's, as the card above says it. */
export function WaitsOn({ targets, mine }: { readonly targets: readonly Target[]; readonly mine: ReadonlySet<string> }) {
  const open = targets.filter((t) => !over(t));
  if (!open.length) return null;
  const reader = (t: Target): boolean => !!t.yours || mine.has(t.text);
  const [yours, others] = [open.filter(reader), open.filter((t) => !reader(t))];
  const done = targets.length - open.length;
  return (
    <>
      {yours.length ? <Group title="Waits on you" rows={yours} mine /> : null}
      {others.length ? <Group title="Waits on others" rows={others} mine={false} /> : null}
      {done ? <p className="oi-quiet">{`${done} already finished`}</p> : null}
    </>
  );
}
