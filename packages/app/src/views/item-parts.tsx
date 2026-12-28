/**
 * An item's parts (VAN-3181), listed once: the open ones first, in the
 * order they run, each with its state, who is on it, and the press that
 * starts the work from it; then the ones that ended, each with its day.
 * A part after the first starts from the top, with every part before it
 * (VAN-5063). On work that ended, the list folds to one line.
 */
import { useState, type FormEvent } from 'react';
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import type { RunSheet } from '../../../hub/src/web/item-run.ts';
import { toWho } from '../../../hub/src/auth/address.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { Ring } from '../kit/marks.tsx';
import { whoName } from '../lib/people.ts';
import { useStart } from './item-run.tsx';
import { Fold } from './item-fold.tsx';
import { Meter } from './item-done-when.tsx';

type P = NonNullable<ItemModel['parts']>;
type Row = P['rows'][number];
type Ask = NonNullable<RunSheet['whole']>;

const ended = (x: Row): boolean => x.cls === 'done' || x.cls === 'parked';

/** Each open part the reader can start from, and the start it makes: the first starts the whole initiative, each after it from the top. None once started work carries it. */
function startsOf(r: RunSheet | undefined): ReadonlyMap<string, Ask> {
  if (!r || r.carried) return new Map();
  const first = r.next.find((p) => !p.live);
  return new Map(r.next.flatMap((p): [string, Ask][] => (p.live ? [] : p.start ? [[p.key, p.start]] : p === first && r.whole ? [[p.key, r.whole]] : [])));
}

function AddPart({ parent, placeholder }: { readonly parent: string; readonly placeholder: string }) {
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
function PartMenu({ x, parent, author }: { readonly x: Row; readonly parent: string; readonly author: boolean }) {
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

function Rows({ m, p }: { readonly m: ItemModel; readonly p: P }) {
  const start = useStart();
  const run = m.run;
  const place = new Map((run?.next ?? []).map((x, i) => [x.key, i]));
  const live = new Set((run?.next ?? []).filter((x) => x.live).map((x) => x.key));
  const shipped = new Map((run?.shipped ?? []).map((x) => [x.key, x.day]));
  const starts = startsOf(run);
  const open = p.rows.filter((x) => !ended(x)).sort((a, b) => (place.get(a.key) ?? p.rows.length) - (place.get(b.key) ?? p.rows.length));
  const rows = [...open, ...p.rows.filter(ended)];
  return (
    <>
      <ul className="oi-parts">
        {rows.map((x) => {
          const n = place.get(x.key);
          const who = x.holder ?? x.owner;
          const ask = starts.get(x.key);
          return (
            <li key={x.key}>
              <span className="oi-pn">{n === undefined || ended(x) ? '' : n + 1}</span>
              <Ring cls={x.cls} look={x.look} />
              <span className="oi-pt">
                <a className="oi-key" href={x.url}>
                  {x.key}
                </a>
                {x.title}
                {x.away ? <span className="oi-away">{x.away}</span> : null}
              </span>
              <span className={live.has(x.key) || x.cls === 'in-progress' ? 'oi-m live' : 'oi-m'}>{x.state}</span>
              <span className="oi-m who" title={x.holder ? 'Working on it' : 'Owner'}>
                {who ? (m.me && toWho(who) === m.me ? 'You' : whoName(toWho(who))) : 'Nobody'}
              </span>
              {live.has(x.key) ? (
                <span className="oi-m when">at work</span>
              ) : ask ? (
                <button type="button" className="btn ghost sm oi-go" disabled={start.busy} title={ask.goals.length > 1 ? `Starts from the top, with the ${ask.goals.length - 1} part${ask.goals.length === 2 ? '' : 's'} before ${x.key}` : `Starts the work with ${x.key}`} onClick={() => void start.open(ask)}>
                  Start from here
                </button>
              ) : (
                <span className="oi-m when" {...(x.setsDate ? { title: 'The last part to finish: it sets the date' } : {})}>
                  {shipped.get(x.key) ?? x.when ?? ''}
                </span>
              )}
              <PartMenu x={x} parent={m.key} author={m.author} />
            </li>
          );
        })}
        {p.sealed.map((x, i) => (
          <li key={`sealed-${i}`}>
            <span className="oi-pn" />
            <Ring cls={x.cls} />
            <span className="oi-pt">A part in an area you are not cleared for</span>
            <span className="oi-m">{x.state}</span>
          </li>
        ))}
      </ul>
      <WriteError text={start.error} />
      {p.more ? (
        <p className="oi-quiet">
          {p.more.n} more; <code>{p.more.read}</code> lists them all.
        </p>
      ) : null}
      {p.hidden ? <p className="oi-quiet">{p.hidden} more you may not see.</p> : null}
    </>
  );
}

export function Parts({ m }: { readonly m: ItemModel }) {
  const p = m.parts;
  if (!p) return null;
  const add = p.add && !m.locked ? <AddPart parent={m.key} placeholder={p.add} /> : null;
  // With no parts yet, adding one is a quiet line, not a section.
  if (!p.total && !p.hidden && !p.sealed.length) return add ? <div className="oi-sec" id="parts">{add}</div> : null;
  const count = `${p.done} of ${p.total} done`;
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
        {p.total ? <span className="oi-n">{m.run?.next.length ? `${count}, in the order they run` : count}</span> : null}
      </div>
      <Rows m={m} p={p} />
      {add}
    </section>
  );
}
