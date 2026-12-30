/**
 * The flow editor for any lifecycle (VAN-3062): a row per state, with its
 * name, its class, and what it means, and a row per move, with who makes
 * it, whether it is an approval, and whether it needs a note. Every change
 * asks the hub to draw the picture again, unsaved, with what keeps it from
 * saving and what a save would touch; a save that would strand items or
 * break setup is refused (VAN-3179). A state keeps its id once it has
 * one, so items in it stay put; a new state takes one from its name.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { FlowEditorModel } from '../../../hub/src/web/flow-page.ts';
import type { LifecycleEdit, MoveBy, MoveEdit, StateEdit } from '../../../hub/src/flow/lifecycle-edit.ts';
import { ownersOf, ownersText, stateId } from '../../../hub/src/flow/lifecycle-edit.ts';
import type { KindImpact } from '../../../hub/src/setup/impact.ts';
import { moveKey, type MoveActions } from '../../../hub/src/flow/move-actions-shape.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { send } from '../lib/api.ts';
import { useWrite } from '../lib/write.ts';
import { blocks, FlowImpact } from './flow-impact.tsx';

const flowApi = (address: string): string => `/api/v1/kinds/${encodeURIComponent(address.replace('/', ':'))}/flow`;
const CLASS_TEXT = { 'not-started': 'To do', 'in-progress': 'In progress', done: 'Done', parked: 'Set aside' } as const;
const BY_TEXT: Readonly<Record<MoveBy, string>> = { both: 'People or agents', people: 'People only', agents: 'Agents only' };
type Cls = keyof typeof CLASS_TEXT;
/** A new state's id until it is sent, when it takes one from its name. */
const FRESH = 'fresh-';

/** The lifecycle as the flow API takes it: each new state named from its text, unique among the rest, and every move pointed at it. */
export function lifecyclePayload(e: LifecycleEdit): LifecycleEdit {
  const taken = new Set(e.states.filter((s) => !s.id.startsWith(FRESH)).map((s) => s.id));
  const ids = new Map<string, string>();
  for (const s of e.states) {
    if (!s.id.startsWith(FRESH)) continue;
    const id = stateId(s.text, taken);
    taken.add(id);
    ids.set(s.id, id);
  }
  const to = (id: string): string => ids.get(id) ?? id;
  return { states: e.states.map((s) => ({ ...s, id: to(s.id) })), moves: e.moves.map((m) => ({ ...m, from: to(m.from), to: to(m.to) })) };
}

const list = (v: string): string[] =>
  v
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

function StateRow({ s, i, count, checks, owners, onSet, onMove, onRemove }: { readonly s: StateEdit; readonly i: number; readonly count: number; readonly checks: readonly string[]; readonly owners: string | undefined; readonly onSet: (s: StateEdit) => void; readonly onMove: (d: number) => void; readonly onRemove: () => void }) {
  return (
    <li className="fl-state-row" data-state={s.id}>
      <input className="field" value={s.text} aria-label="State name" onChange={(x) => onSet({ ...s, text: x.target.value })} />
      <select aria-label="Its class" value={s.class} onChange={(x) => onSet({ ...s, class: x.target.value as Cls })}>
        {(Object.keys(CLASS_TEXT) as Cls[]).map((c) => (
          <option key={c} value={c}>
            {CLASS_TEXT[c]}
          </option>
        ))}
      </select>
      <input className="field" value={s.description ?? ''} placeholder="What it means to be here" aria-label="What it means" onChange={(x) => onSet({ ...s, description: x.target.value })} />
      {checks.length ? (
        <span className="fl-checks" role="group" aria-label="Checks that put an item here">
          {checks.map((c) => (
            <label key={c}>
              <input type="checkbox" checked={s.checks.includes(c)} onChange={(x) => onSet({ ...s, checks: x.target.checked ? [...s.checks, c] : s.checks.filter((y) => y !== c) })} />
              {c} passes
            </label>
          ))}
        </span>
      ) : null}
      {owners ? <span className="fl-owners">{owners}</span> : null}
      <div className="fl-row-acts">
        <button className="btn ghost sm" type="button" disabled={i === 0} onClick={() => onMove(-1)}>
          Earlier
        </button>
        <button className="btn ghost sm" type="button" disabled={i === count - 1} onClick={() => onMove(1)}>
          Later
        </button>
        <button className="btn ghost sm" type="button" disabled={count === 1} onClick={onRemove}>
          Remove
        </button>
      </div>
    </li>
  );
}

/** The Orrery actions a saved move starts, and a pick to attach another; the binding is written into the action in Orrery (VAN-3064). */
function MoveActionsRow({ address, m, actions }: { readonly address: string; readonly m: MoveEdit; readonly actions: MoveActions }) {
  const w = useWrite();
  const [pick, setPick] = useState('');
  const [said, setSaid] = useState('');
  const starts = actions.byMove[moveKey(m.from, m.to)] ?? [];
  const open = actions.offered.filter((a) => !starts.some((s) => s.id === a.id));
  return (
    <div className="fl-actions">
      <span>{starts.length ? 'Starts in Orrery: ' : 'Starts no Orrery action.'}</span>
      {starts.map((a, i) => (
        <span key={a.id}>
          {i ? ', ' : ''}
          {a.href ? <a href={a.href}>{a.title}</a> : a.title}
        </span>
      ))}
      {open.length ? (
        <>
          <select aria-label="An Orrery action this move starts" value={pick} onChange={(x) => setPick(x.target.value)}>
            <option value="">Start an action…</option>
            {open.map((a) => (
              <option key={a.id} value={a.id}>
                {a.title}
              </option>
            ))}
          </select>
          <button className="btn ghost sm" type="button" disabled={!pick || w.busy} onClick={() => void w.run<{ line: string }>('POST', `${flowApi(address)}/actions`, { from: m.from, to: m.to, action: pick }, (j) => setSaid(j.line))}>
            Attach
          </button>
        </>
      ) : null}
      {actions.error ? <span className="fl-owners">Orrery: {actions.error}</span> : null}
      {said ? <span role="status">{said}</span> : null}
      <WriteError text={w.error} />
    </div>
  );
}

function MoveRow({ m, states, actions, onSet, onRemove }: { readonly m: MoveEdit; readonly states: readonly StateEdit[]; readonly actions: ReactNode; readonly onSet: (m: MoveEdit) => void; readonly onRemove: () => void }) {
  const pick = (label: string, value: string, set: (v: string) => void) => (
    <select aria-label={label} value={value} onChange={(x) => set(x.target.value)}>
      {states.map((s) => (
        <option key={s.id} value={s.id}>
          {s.text || s.id}
        </option>
      ))}
    </select>
  );
  return (
    <li className="fl-move-row">
      {pick('From', m.from, (from) => onSet({ ...m, from }))}
      <Icon name="right" size={12} />
      {pick('To', m.to, (to) => onSet({ ...m, to }))}
      <input className="field" value={m.label} placeholder="start, approve" aria-label="The move as people say it" onChange={(x) => onSet({ ...m, label: x.target.value })} />
      <select aria-label="Made by" value={m.by} onChange={(x) => onSet({ ...m, by: x.target.value as MoveBy })}>
        {(Object.keys(BY_TEXT) as MoveBy[]).map((b) => (
          <option key={b} value={b}>
            {BY_TEXT[b]}
          </option>
        ))}
      </select>
      <input className="field" defaultValue={m.who.join(', ')} list="fl-who" aria-label="Who among them" onChange={(x) => onSet({ ...m, who: list(x.target.value) })} />
      <label>
        <input type="checkbox" checked={m.approval} onChange={(x) => onSet({ ...m, approval: x.target.checked })} />
        Approval
      </label>
      <label>
        <input type="checkbox" checked={m.note} onChange={(x) => onSet({ ...m, note: x.target.checked })} />
        Needs a note
      </label>
      <button className="btn ghost sm" type="button" onClick={onRemove}>
        Remove
      </button>
      {actions}
    </li>
  );
}

export function LifecycleEditor({ m, onPicture }: { readonly m: FlowEditorModel; readonly onPicture: (svg: string) => void }) {
  const w = useWrite();
  const [edit, setEdit] = useState<LifecycleEdit>(m.lifecycle);
  const [problems, setProblems] = useState('');
  const [impact, setImpact] = useState<KindImpact | undefined>(undefined);
  const touched = useRef(false);
  const fresh = useRef(0);
  const change = (next: LifecycleEdit): void => {
    touched.current = true;
    setEdit(next);
  };
  useEffect(() => {
    if (!touched.current) return;
    let gone = false;
    const t = setTimeout(() => {
      send<{ svg: string; problems?: string[]; impact?: KindImpact }>('POST', `${flowApi(m.address)}/preview`, { lifecycle: lifecyclePayload(edit) })
        .then((j) => {
          if (gone) return;
          onPicture(j.svg);
          setProblems((j.problems ?? []).join(' '));
          setImpact(j.impact);
        })
        .catch((e: unknown) => !gone && setProblems(e instanceof Error ? e.message : 'The lifecycle cannot be drawn yet.'));
    }, 250);
    return () => {
      gone = true;
      clearTimeout(t);
    };
  }, [edit, m.address, onPicture]);
  const states = edit.states;
  const setStates = (next: readonly StateEdit[]): void => {
    const ids = new Set(next.map((s) => s.id));
    change({ states: next, moves: edit.moves.filter((x) => ids.has(x.from) && ids.has(x.to)) });
  };
  const move = (i: number, d: number): void => {
    const j = i + d;
    if (j < 0 || j >= states.length) return;
    const next = [...states];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setStates(next);
  };
  // Only a saved move takes an action: one drawn here and not saved yet puts no event on the broker.
  const saved = new Set(m.lifecycle.moves.map((x) => moveKey(x.from, x.to)));
  const first = states[0]?.id ?? '';
  const last = states[states.length - 1]?.id ?? '';
  return (
    <>
      <h3>States</h3>
      <ol className="fl-stages">
        {states.map((s, i) => (
          <StateRow key={s.id} s={s} i={i} count={states.length} checks={m.checks} owners={ownersText(ownersOf(edit.moves, s.id))} onSet={(n) => setStates(states.map((x, k) => (k === i ? n : x)))} onMove={(d) => move(i, d)} onRemove={() => setStates(states.filter((_, k) => k !== i))} />
        ))}
      </ol>
      <div className="fl-adds">
        <button className="btn sm" type="button" onClick={() => setStates([...states, { id: `${FRESH}${++fresh.current}`, text: 'New state', class: 'in-progress', checks: [] }])}>
          <Icon name="plus" size={14} /> Add a state
        </button>
      </div>
      <h3>Moves</h3>
      <ul className="fl-stages">
        {edit.moves.map((x, i) => (
          <MoveRow key={i} m={x} states={states} actions={m.actions && saved.has(moveKey(x.from, x.to)) ? <MoveActionsRow address={m.address} m={x} actions={m.actions} /> : null} onSet={(n) => change({ ...edit, moves: edit.moves.map((y, k) => (k === i ? n : y)) })} onRemove={() => change({ ...edit, moves: edit.moves.filter((_, k) => k !== i) })} />
        ))}
      </ul>
      <div className="fl-adds">
        <button className="btn sm" type="button" onClick={() => change({ ...edit, moves: [...edit.moves, { from: first, to: last, label: '', who: ['author'], by: 'both', approval: false, note: false }] })}>
          <Icon name="plus" size={14} /> Add a move
        </button>
      </div>
      {problems ? (
        <p className="fl-problems" role="status">
          {problems}
        </p>
      ) : null}
      <FlowImpact impact={impact} />
      <WriteError text={w.error} />
      <div className="fl-save">
        <button className="btn primary" type="button" disabled={w.busy || blocks(impact) || !!problems} onClick={() => void w.run('POST', flowApi(m.address), { lifecycle: lifecyclePayload(edit), expectedVersion: m.version })}>
          Save these steps
        </button>
        <span className="none">Items keep their state. You cannot remove a state that items are in, or one a board or a saved query names.</span>
      </div>
      <datalist id="fl-who">
        {['author', 'owner', 'holder', 'asker', 'lead', 'proof', 'rule', ...m.roles].map((r) => (
          <option key={r} value={r} />
        ))}
      </datalist>
    </>
  );
}
