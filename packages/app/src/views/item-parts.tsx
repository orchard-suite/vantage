/**
 * An item's parts (VAN-3181), listed once. While some are open they stand
 * in groups by what can happen to each now (item-epic.tsx). Once none is,
 * they are one list, each with its state and its day, which folds to one
 * line on work that ended; an epic's keep the steps out to the plan.
 */
import { useState, type FormEvent } from 'react';
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import { toWho } from '../../../hub/src/auth/address.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { PersonName, Ring } from '../kit/marks.tsx';
import { whoName } from '../lib/people.ts';
import { EpicParts, PartsFrame } from './item-epic.tsx';
import { Fold } from './item-fold.tsx';
import { Meter } from './item-done-when.tsx';

type P = NonNullable<ItemModel['parts']>;
type Row = P['rows'][number];
export function AddPart({ parent, placeholder }: { readonly parent: string; readonly placeholder: string }) {
  const w = useWrite();
  const [open, setOpen] = useState(false);
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const form = e.currentTarget;
    const part = String(new FormData(form).get('part') ?? '').trim().toUpperCase();
    void w.run('POST', `/api/v1/items/${encodeURIComponent(part)}/links`, { rel: 'part-of', target: parent }).then((ok) => ok && form.reset());
  };
  if (!open)
    return (
      <button type="button" className="oi-add" onClick={() => setOpen(true)}>
        + Add a part
      </button>
    );
  return (
    <form className="work-part" onSubmit={submit}>
      <label className="sr-only" htmlFor="work-part">
        Add a part by key
      </label>
      <input className="field" id="work-part" name="part" maxLength={40} placeholder={placeholder} pattern="[A-Za-z][A-Za-z0-9]{1,11}-[0-9]{1,9}" required autoFocus />
      <button className="btn sm" disabled={w.busy}>
        Add part
      </button>
      <button type="button" className="btn sm ghost" onClick={() => setOpen(false)}>
        Cancel
      </button>
      <WriteError text={w.error} />
    </form>
  );
}

/** What a person does to one part from its row: open it, or take it out of this item. */
export function PartMenu({ x, parent, author }: { readonly x: Pick<Row, 'key' | 'url'>; readonly parent: string; readonly author: boolean }) {
  const w = useWrite();
  return (
    <details className="item-more oi-pm">
      <summary className="btn ghost sm" aria-label={`More for ${x.key}`}>
        <Icon name="more" size={15} />
      </summary>
      <div className="menu" role="menu">
        <a role="menuitem" href={x.url}>{`Open ${x.key}`}</a>
        {author ? (
          <button role="menuitem" type="button" disabled={w.busy} title={`${x.key} stays, and is no longer a part of ${parent}`} onClick={() => void w.run('POST', `/api/v1/items/${encodeURIComponent(x.key)}/links`, { rel: 'part-of', target: parent, remove: true })}>
            {`Detach from ${parent}`}
          </button>
        ) : null}
      </div>
      <WriteError text={w.error} />
    </details>
  );
}

/** The parts a page cannot name: those in an area the reader is not cleared for, those past the most it lists, and those the reader may not see. */
export function PartsRest({ p }: { readonly p: P }) {
  return (
    <>
      {p.sealed.length ? (
        <ul className="oi-parts">
          {p.sealed.map((x, i) => (
            <li key={`sealed-${i}`}>
              <Ring cls={x.cls} />
              <span className="oi-pt">A part in an area you are not cleared for</span>
              <span className="oi-m">{x.state}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {p.more ? (
        <p className="oi-quiet">
          {p.more.n} more; <code>{p.more.read}</code> lists them all.
        </p>
      ) : null}
      {p.hidden ? <p className="oi-quiet">{p.hidden} more you may not see.</p> : null}
    </>
  );
}

function Rows({ m, p }: { readonly m: ItemModel; readonly p: P }) {
  return (
    <>
      <ul className="oi-parts">
        {p.rows.map((x) => {
          const who = x.holder ?? x.owner;
          return (
            <li key={x.key}>
              <Ring cls={x.cls} look={x.look} />
              <span className="oi-pt">
                <a className="oi-key" href={x.url}>
                  {x.key}
                </a>
                {x.title}
                {x.away ? <span className="oi-away">{x.away}</span> : null}
              </span>
              <span className={x.cls === 'in-progress' ? 'oi-m live' : 'oi-m'}>{x.state}</span>
              <span className="oi-m who" title={x.holder ? 'Working on it' : 'Owner'}>
                {who ? <PersonName who={who}>{m.me && toWho(who) === m.me ? 'You' : undefined}</PersonName> : 'Nobody'}
              </span>
              <span className="oi-m when" {...(x.setsDate ? { title: 'The last part to finish: it sets the date' } : {})}>
                {x.when ?? ''}
              </span>
              <PartMenu x={x} parent={m.key} author={m.author} />
            </li>
          );
        })}
      </ul>
      <PartsRest p={p} />
    </>
  );
}

export function Parts({ m }: { readonly m: ItemModel }) {
  const p = m.parts;
  if (m.split) return <EpicParts m={m} s={m.split} />;
  if (!p) return null;
  const add = p.add && !m.locked ? <AddPart parent={m.key} placeholder={p.add} /> : null;
  // With no parts yet, adding one is a quiet line, not a section.
  if (!p.total && !p.hidden && !p.sealed.length) return add ? <div className="oi-sec" id="parts">{add}</div> : null;
  const count = `${p.done} of ${p.total} done`;
  // An epic with no part left open keeps its place in the plan, and folds what shipped.
  if (m.epic && m.route)
    return (
      <PartsFrame
        epic
        open={0}
        list={
          <>
            <div className="ep-folds">
              <Fold id="parts-shipped" title={p.done === p.total ? 'Shipped' : 'Parts'} n={p.total} right={p.done === p.total ? undefined : count}>
                <Rows m={m} p={p} />
              </Fold>
            </div>
            {add}
          </>
        }
      />
    );
  if ((m.cls === 'done' || m.cls === 'parked') && p.done === p.total)
    return (
      <Fold id="parts" title="Parts" n={p.total} right={count}>
        <Rows m={m} p={p} />
      </Fold>
    );
  return (
    <section className="oi-sec" id="parts" data-sprout-panel="Parts" aria-labelledby="parts-h">
      <div className="oi-head">
        <h2 id="parts-h">Parts</h2>
        {p.total ? <Meter done={p.done} total={p.total} what="parts done" /> : null}
        {p.total ? <span className="oi-n">{count}</span> : null}
      </div>
      <Rows m={m} p={p} />
      {add}
    </section>
  );
}
