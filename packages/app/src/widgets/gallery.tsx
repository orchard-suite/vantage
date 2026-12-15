/**
 * Add a widget (VAN-5058 point 3): every kind in the catalog, each with
 * what it shows, read from the catalog itself, so a kind a later release
 * adds shows here with no change to this file. A kind that points at one
 * thing asks which: an item by its key, a program, an Orrery saved query,
 * an Orrery action, or a space, from the ones the reader may open or run.
 * On a space's page, a part of a space shows that space, and asks nothing.
 */
import { Fragment, useEffect, useState, type FormEvent } from 'react';
import { REF_WORDS, SHELVES, WIDGET_KINDS, WIDGETS, sizeOf, type WidgetKind } from '../../../hub/src/widgets/kinds.ts';
import { get } from '../lib/api.ts';
import { Icon } from '../kit/icon.tsx';

export interface Pick {
  readonly kind: WidgetKind;
  readonly ref?: string;
}

interface Choice {
  readonly id: string;
  readonly title: string;
}

/** The second step for a kind that points at one thing. */
function Which({ kind, add, back }: { readonly kind: WidgetKind; readonly add: (p: Pick) => void; readonly back: () => void }) {
  const ref = WIDGETS[kind].ref!;
  const [choices, setChoices] = useState<readonly Choice[] | string | undefined>(ref === 'item' ? [] : undefined);
  useEffect(() => {
    if (ref === 'item') return;
    const stop = new AbortController();
    get<{ choices: Choice[] }>(`/api/v1/dashboards/choices/${ref}`, stop.signal)
      .then((r) => setChoices(r.choices))
      .catch((e: Error) => stop.signal.aborted || setChoices(e.message || 'That list did not load.'));
    return () => stop.abort();
  }, [ref]);
  const take = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const v = String(new FormData(e.currentTarget).get('ref') ?? '').trim();
    if (v) add({ kind, ref: v });
  };
  return (
    <form className="wgal-which" onSubmit={take}>
      <label>
        {REF_WORDS[ref].ask}
        {ref === 'item' ? (
          <input className="field" name="ref" required autoFocus placeholder="SHOP-12" autoComplete="off" />
        ) : typeof choices === 'string' ? (
          <span className="wgal-err">{choices}</span>
        ) : !choices ? (
          <span className="wgal-wait">Loading</span>
        ) : choices.length ? (
          <select className="field" name="ref" required autoFocus>
            {choices.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        ) : (
          <span className="wgal-err">{REF_WORDS[ref].none}</span>
        )}
      </label>
      <span className="wgal-acts">
        <button type="button" className="btn sm ghost" onClick={back}>
          Back
        </button>
        <button className="btn sm primary" disabled={!(ref === 'item' || (Array.isArray(choices) && choices.length))}>
          Add
        </button>
      </span>
    </form>
  );
}

/** The gallery: each kind as a card; one the dashboard holds already is marked so. `here` is the space whose page it is on. */
export function Gallery({ has, here, add, close }: { readonly has: (p: Pick) => boolean; readonly here?: string; readonly add: (p: Pick) => void; readonly close: () => void }) {
  const [asking, setAsking] = useState<WidgetKind | undefined>();
  const card = (k: WidgetKind) => {
    const w = WIDGETS[k];
    // A part of a space on that space's page shows it, as a kind that shows the reader's own does.
    const ask = w.ref && !(w.here && here);
    const on = !ask && has({ kind: k });
    if (asking === k) return (
      <li key={k} className="wgal-card open">
        <span className="wgal-name">
          <Icon name={w.icon} size={14} />
          {w.name}
        </span>
        <Which kind={k} add={add} back={() => setAsking(undefined)} />
      </li>
    );
    return (
      <li key={k} className="wgal-card">
        <button type="button" disabled={on} onClick={() => (ask ? setAsking(k) : add({ kind: k }))}>
          <span className="wgal-name">
            <Icon name={w.icon} size={14} />
            {w.name}
            {on ? <span className="wgal-on">Added</span> : null}
          </span>
          <span className="wgal-shows">{w.shows[sizeOf(k, undefined)]}</span>
        </button>
      </li>
    );
  };
  return (
    <section className="wgal" aria-label="Add a widget">
      <header className="wgal-h">
        <h2>Add a widget</h2>
        <button type="button" className="btn sm ghost" onClick={close} aria-label="Close">
          <Icon name="close" size={14} />
        </button>
      </header>
      {SHELVES.map((s) => (
        <Fragment key={s.id}>
          <p className="wgal-g">{s.title}</p>
          <ul className="wgal-list">{WIDGET_KINDS.filter((k) => WIDGETS[k].shelf === s.id).map(card)}</ul>
        </Fragment>
      ))}
    </section>
  );
}
