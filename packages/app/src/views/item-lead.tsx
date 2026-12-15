/**
 * What an item's page leads with (VAN-5044), as item-model.ts lays it out:
 * the line that names what it is part of, its parent first, with the
 * parent's state and its parts done;
 * one fact of the rail; and when it should be done, and what that rests on.
 */
import { useState, type ReactNode } from 'react';
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import { Icon } from '../kit/icon.tsx';
import { Ring } from '../kit/marks.tsx';

type Of<K extends keyof ItemModel> = NonNullable<ItemModel[K]>;

/** One fact of the rail: its name, and what it says. */
export function Fact({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="ic-fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/**
 * What it is part of, above the title: the parent named as such, with its
 * state and its parts done, marked when its move is the reader's; the
 * steps above it fold into one quiet trail before it.
 */
export function ParentLine({ p }: { readonly p: Of<'partOf'> }) {
  const [open, setOpen] = useState(false);
  const up = p.parent;
  // A deep chain shows its top and the parent; the steps between open on a press.
  const hidden = p.above.length > 2 && !open ? p.above.slice(1) : [];
  const above = hidden.length ? [p.above[0]!] : p.above;
  return (
    <nav className="ic-up" aria-label="Part of">
      <span className="ic-up-l">Part of</span>
      {above.map((x, i) => (
        <span key={x.key} className="ic-up-step">
          <a href={x.url} title={`${x.key}, ${x.state.text}`}>
            {x.title}
          </a>
          {i === 0 && hidden.length ? (
            <button type="button" className="ic-up-more" onClick={() => setOpen(true)} aria-label={`Show the ${hidden.length} steps between`}>
              <Icon name="right" size={12} />
              {`${hidden.length} more`}
            </button>
          ) : null}
          <Icon name="right" size={12} />
        </span>
      ))}
      <a className={up.asks ? 'ic-parent asks' : 'ic-parent'} href={up.url}>
        <Ring cls={up.state.cls} />
        <span className="key">{up.key}</span>
        <span className="t">{up.title}</span>
        <span className="ic-up-st">
          {up.state.text}
          {up.parts ? `, ${up.parts.done} of ${up.parts.total} ${up.parts.total === 1 ? 'part' : 'parts'} done` : ''}
        </span>
        {up.asks ? <span className="ic-up-ask">Waits on you</span> : null}
      </a>
    </nav>
  );
}

/** When it should be done, in the rail: the day in words, and what it rests on. */
export function Forecast({ f }: { readonly f: Of<'forecast'> }) {
  return (
    <section className="ic-fc" id="forecast" aria-labelledby="w-fc" data-review={f.review || undefined}>
      <h2 className="ic-label" id="w-fc">
        When
      </h2>
      <p className="ic-fc-h">{f.head}</p>
      {f.sub ? <p className="ic-fc-sub">{f.sub}</p> : null}
      <p className="ic-fc-basis" dangerouslySetInnerHTML={{ __html: f.basis.html }} />
    </section>
  );
}
