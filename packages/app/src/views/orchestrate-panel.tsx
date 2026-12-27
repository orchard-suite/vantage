/**
 * The panel beside the map and the List (VAN-3180, VAN-5044 point 4). With
 * work picked, on either look, it says what a start would do before it
 * does it (how many builders begin, what to start first, what needs the
 * reader, what must wait), and holds each act the picks take: start them,
 * put them first, plan them, give them an owner, a state, or a label,
 * shelve them, or hide them for now. With nothing picked it is the lineup:
 * what starts next, in order. On a phone the picks open it as a sheet from
 * the bottom.
 */
import { useState } from 'react';
import type { OrchestrateHead } from '../../../hub/src/web/orchestrate-zoom.ts';
import { MenuButton, WriteError } from '../kit/controls.tsx';
import { count, pickOf, STATES, tileName, toHide, type Field, type PickRead } from './orchestrate-field.ts';
import { shelve } from './orchestrate-acts.tsx';
import { hrefTo } from './orchestrate-model.ts';
import { visit } from './orchestrate-visit.ts';
import { itemCalls, useBulk, type Bulk } from './bulk-acts.ts';
import { PlanPop, type PlanPick } from './plan-pop.tsx';
import { useStart } from './start-ask.tsx';

/** Names the lineup shows before it counts the rest. */
const LINED = 6;

/** What starts next, in the order of the lineup, with its own page to change it. */
export function LineupPanel({ m, f }: { readonly m: OrchestrateHead; readonly f: Field }) {
  const edit = hrefTo(m, { ...(m.at ? { at: m.at } : {}), stop: 'lineup' });
  const rows = (m.lineup?.keys ?? []).flatMap((k) => {
    const one = f.byKey.get(k);
    const lane = f.epics.get(k)?.lane ?? one?.lane;
    return f.epics.has(k) || one ? [{ key: k, name: f.epics.has(k) ? tileName(f, k) : (one!.short ?? one!.title), lane: f.lanes.get(lane ?? '') }] : [];
  });
  const stands = (key: string): string => {
    const at = new Set(f.rows.filter((r) => r.epic === key || r.key === key).map((r) => r.state));
    const s = STATES.find((x) => at.has(x));
    return s === 'you' ? 'It needs you' : s === 'building' ? 'Building' : s === 'waiting' ? 'It waits on other work' : 'Nobody is on it';
  };
  if (!rows.length)
    return (
      <>
        <h3>Lineup</h3>
        <p className="sub">{f.epics.size ? 'You have set no lineup, so the hub picks what starts next by its own rules.' : 'A lineup puts epics in order, and there are none here.'}</p>
        {m.steer && f.epics.size ? (
          <a className="btn primary" href={edit}>
            Set your lineup
          </a>
        ) : null}
      </>
    );
  return (
    <>
      <h3>
        Lineup
        <a className="x" href={edit}>
          Edit
        </a>
      </h3>
      <p className="sub">What starts next, in this order</p>
      <ol>
        {rows.slice(0, LINED).map((r, i) => (
          <li key={r.key} className="om-li">
            <i>{i + 1}</i>
            <b>{r.name}</b>
            <span>
              {r.lane ? `${r.lane}. ` : ''}
              {stands(r.key)}
            </span>
          </li>
        ))}
      </ol>
      {rows.length > LINED ? <p className="sub rest">{rows.length - LINED} more in line</p> : null}
    </>
  );
}

type Form = 'plan' | 'owner' | 'state' | 'label' | 'shelf';

/** What a start of the picks would do, a line for each thing worth knowing first. */
function Would({ r }: { readonly r: PickRead }) {
  const more = r.ready.length - r.begin;
  return (
    <dl>
      <dt>If you start</dt>
      <dd>{r.begin ? `${count(r.begin, 'builder')} begin${r.begin === 1 ? 's' : ''} at once.${more ? ` ${more} more line${more === 1 ? 's' : ''} up.` : ''}` : r.ready.length ? `Every builder is taken, so ${r.ready.length === 1 ? 'it lines' : `all ${r.ready.length} line`} up.` : 'Nothing here can start yet.'}</dd>
      {r.best ? (
        <>
          <dt>Best first</dt>
          <dd>
            {r.best.short ?? r.best.title}. It frees {r.best.frees}.
          </dd>
        </>
      ) : null}
      {r.you ? (
        <>
          <dt>Needs you</dt>
          <dd className="is-you">{count(r.you, 'thing')} first</dd>
        </>
      ) : null}
      {r.waits ? (
        <>
          <dt>Must wait</dt>
          <dd>
            {count(r.waits, 'item')}
            {r.waitsOn ? `, some on ${r.waitsOn}` : ''}
          </dd>
        </>
      ) : null}
    </dl>
  );
}

/** The picks' states and labels: the ones their one kind has. Picks of several kinds share none. */
const kindOf = (m: OrchestrateHead, r: PickRead): OrchestrateHead['work']['kinds'][string] | undefined => {
  const kinds = new Set(r.rows.map((x) => x.kind));
  const [one] = kinds;
  return kinds.size === 1 && one ? m.work.kinds[one] : undefined;
};
const MIXED = 'The picks are of more than one kind of work, and each kind has its own. Pick work of one kind.';

function ShelfForm({ b, keys }: { readonly b: Bulk; readonly keys: readonly string[] }) {
  const [day, setDay] = useState('');
  const put = (until: string): void => void b.each(keys, (k) => shelve(k, until, `Shelved from Orchestrate: ${until === 'owner' ? 'only its owner brings it back' : `it comes back on ${until}`}.`));
  return (
    <>
      <label>
        Bring {keys.length === 1 ? 'it' : 'them'} back on
        <input className="field" type="date" value={day} onChange={(e) => setDay(e.target.value)} />
      </label>
      <button type="button" className="btn sm" disabled={b.busy || !day} onClick={() => put(day)}>
        Shelf until that day
      </button>
      <button type="button" className="btn sm" disabled={b.busy} onClick={() => put('owner')}>
        Shelf, and only I bring {keys.length === 1 ? 'it' : 'them'} back
      </button>
    </>
  );
}

function FormBody({ form, m, f, r, b }: { readonly form: Form; readonly m: OrchestrateHead; readonly f: Field; readonly r: PickRead; readonly b: Bulk }) {
  const [text, setText] = useState('');
  const [label, setLabel] = useState('');
  const keys = r.rows.map((x) => x.key);
  const kind = kindOf(m, r);
  if (form === 'plan') {
    const rowOf = (key: string): PlanPick | undefined => {
      const s = f.sprints.get(f.byKey.get(key)?.plan ?? '');
      return s ? { key, fit: { plan: { title: s.title, state: s.state === 'running' ? 'running' : 'draft' } } } : { key };
    };
    return <PlanPop b={m.acts} picked={keys} rowOf={rowOf} busy={b.busy} add={(plan, to) => void b.each(to, (k) => itemCalls.plan(k, plan))} make={(at, title, dates, to) => void b.makePlan(at, title, dates, to)} out={() => void b.each(keys, (k) => itemCalls.plan(k, ''))} />;
  }
  if (form === 'shelf') return <ShelfForm b={b} keys={keys} />;
  if (form === 'owner')
    return (
      <>
        <input className="field" placeholder="me, an email, or team:slug" aria-label="New owner" value={text} onChange={(e) => setText(e.target.value)} />
        <button className="btn sm primary" type="button" disabled={b.busy} onClick={() => void b.each(keys, (k) => itemCalls.assign(k, text))}>
          {text.trim() ? 'Assign' : 'Take the owner off'}
        </button>
      </>
    );
  if (!kind) return <p>{MIXED}</p>;
  if (form === 'state')
    return (
      <>
        <input className="field" placeholder="Note, if the move needs one" aria-label="Note for the move" value={text} onChange={(e) => setText(e.target.value)} />
        <div className="to">
          {kind.states.map((x) => (
            <button key={x.value} type="button" className="btn sm" disabled={b.busy} onClick={() => void b.each(keys, (k) => itemCalls.move(k, x.value, text))}>
              {x.label}
            </button>
          ))}
        </div>
      </>
    );
  return (
    <>
      <MenuButton label="Label" ariaLabel="Label to set" align="left" items={kind.labels.map((l) => ({ ...l, checked: l.value === label }))} onPick={setLabel} />
      <input className="field" placeholder="Value, empty to clear" aria-label="Label value" value={text} onChange={(e) => setText(e.target.value)} />
      <button className="btn sm primary" type="button" disabled={b.busy || !label} onClick={() => void b.each(keys, (k) => itemCalls.label(k, label, text, kind.numeric))}>
        Set
      </button>
    </>
  );
}

const FORMS: readonly (readonly [Form, string])[] = [
  ['plan', 'Add to a sprint'],
  ['owner', 'Owner'],
  ['state', 'State'],
  ['label', 'Label'],
  ['shelf', 'Shelf'],
];

/** The picks: what starting them would do, and every act they take. */
export function PicksPanel({ m, f, picks }: { readonly m: OrchestrateHead; readonly f: Field; readonly picks: ReadonlySet<string> }) {
  const r = pickOf(f, picks);
  const b = useBulk(visit.clear);
  const [form, setForm] = useState<Form | null>(null);
  const alone = r.ready.length === 1 && r.rows.length === 1 ? r.ready[0]!.key : undefined;
  const one = useStart(alone ?? '');
  const start = (): void => void (alone ? one.press() : b.each(r.ready.map((x) => x.key), itemCalls.start));
  // The last one placed first ends up on top, so the picks go in from the bottom up.
  const first = (): void => void b.each([...r.lineup].reverse(), (item) => itemCalls.first(item, m.steer!));
  return (
    <>
      <h3>
        <button type="button" className="x" onClick={visit.clear}>
          Clear
        </button>
        {r.name}
      </h3>
      <p className="sub">{r.sub}</p>
      <Would r={r} />
      <button type="button" className="pr" disabled={!r.ready.length || b.busy || one.busy} onClick={start}>
        Start
      </button>
      {alone ? one.ask : null}
      <WriteError text={one.error} />
      <div className="om-acts">
        <button type="button" disabled={!m.steer || b.busy} title={m.steer ? undefined : 'No lineup here is yours to change'} onClick={first}>
          This first
        </button>
        {FORMS.map(([k, name]) => (
          <button key={k} type="button" aria-expanded={form === k} onClick={() => setForm(form === k ? null : k)}>
            {name}
          </button>
        ))}
        <button type="button" onClick={() => visit.hide(toHide(f, picks), [...picks])}>
          Hide
        </button>
      </div>
      {form ? (
        <div className="om-form" role="group" aria-label={FORMS.find(([k]) => k === form)![1]}>
          <FormBody key={form} form={form} m={m} f={f} r={r} b={b} />
        </div>
      ) : null}
      {b.said ? (
        <p className="om-said" role="status">
          {b.said}
        </p>
      ) : null}
    </>
  );
}

