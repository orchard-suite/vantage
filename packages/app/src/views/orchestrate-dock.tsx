/**
 * The bar of picks at the foot of Work and Map (VAN-3180): what is picked,
 * what of it a plan would take and how long that is, and the acts on it.
 * It is the one place for acts on several things. The menu that puts work
 * in a plan is the same one on the map's card.
 */
import { useState, type ReactNode } from 'react';
import type { WorkRow } from '../../../hub/src/web/orchestrate-work-model.ts';
import { startWords } from '../../../hub/src/web/start-words.ts';
import { send } from '../lib/api.ts';
import { AskChief } from '../frame/ask-chief.tsx';
import { Icon } from '../kit/icon.tsx';
import { count, PRIORITIES, sizeWord, typeWord } from './orchestrate-model.ts';
import { bringBack, Drop, each, item, Line, Panes, put, setAside, useOz, usePlans, type Oz } from './orchestrate-kit.tsx';
import { newPlanOf, pickedOf } from './orchestrate-picks.ts';
import { picks, usePicks } from './orchestrate-visit.ts';

/** Puts work in a plan: a new one named from what it was picked by, or one that is open. */
export function PlanMenu({ keys, from, close }: { readonly keys: readonly string[]; readonly from: ReadonlySet<string>; readonly close: () => void }) {
  const { p, v, n } = useOz();
  const plans = usePlans();
  const fresh = newPlanOf(p, v, n, from);
  const open = p.plans.filter((x) => x.group === 'ready' || (x.group === 'running' && x.yours));
  const act = (fn: () => void): void => {
    close();
    fn();
  };
  return (
    <>
      <Line
        text={
          <>
            <b>+ New plan</b>
            {fresh.named ? `: ${fresh.title}` : ''}
          </>
        }
        small={fresh.from.startsWith('epic:') ? 'Named from the epic. Opens at once' : fresh.named ? 'Named from your filter. Opens at once' : 'Opens at once'}
        onPick={() => act(() => void plans.make(fresh.title, fresh.from, keys))}
      />
      {open.map((x) => (
        <Line key={x.key} text={x.title} small={x.group === 'running' ? `Running, ${x.shipped} of ${count(x.items, 'item')} shipped` : `Ready to start, ${count(x.open, 'item')}`} onPick={() => act(() => plans.add(x, keys))} />
      ))}
    </>
  );
}

/** The picks as the chief of staff reads them, for the person to say what they want done. */
const aboutThese = (keys: readonly string[]): string => (keys.length === 1 ? `About ${keys[0]!}:` : `About these ${keys.length} items, ${keys.join(', ')}:`);

export function Dock() {
  const { p, v, n, busy } = useOz();
  const on = usePicks();
  const plans = usePlans();
  if (!p.work || !on.size) return null;
  const at = pickedOf(p, n, on);
  if (!at.rows.length) return null;
  const sets = at.rows.filter((r) => !r.reads);
  const none = !at.go.length || busy !== undefined;
  const fresh = newPlanOf(p, v, n, on);
  return (
    <div className="tray" role="region" aria-label="What is picked">
      <div>
        <b>{at.words}</b>
        <small aria-live="polite">{busy ?? at.says}</small>
      </div>
      <button type="button" className="btn p" disabled={none} onClick={() => void plans.make(fresh.title, fresh.from, at.go)}>
        Plan these
      </button>
      <Drop label="Add to a plan" up disabled={none}>
        {(close) => <PlanMenu keys={at.go} from={on} close={close} />}
      </Drop>
      <button type="button" className="btn" disabled={none} onClick={() => plans.start(at.go)}>
        {at.start.asks ? startWords(at.start) : 'Start now'}
      </button>
      <Drop label="Set" up wide right disabled={busy !== undefined || !sets.length}>
        {(close) => <SetMenu rows={sets} close={close} />}
      </Drop>
      <AskChief className="btn" ask={aboutThese([...on])} />
      <button type="button" className="btn g" aria-label="Let the picks go" onClick={() => picks.clear()}>
        <Icon name="close" size={14} />
      </button>
    </div>
  );
}

const SETS = ['state', 'type', 'priority', 'size', 'tag', 'assign', 'agents', 'aside', 'lineup'] as const;
type SetBy = (typeof SETS)[number];
const SET_WORD: Readonly<Record<SetBy, string>> = { state: 'State', type: 'Type', priority: 'Priority', size: 'Size', tag: 'Tag', assign: 'Assign to', agents: 'Hand to agents', aside: 'Set aside', lineup: 'Lineup' };

/** One call on every picked row, with how it went. */
function useSet(rows: readonly WorkRow[], close: () => void) {
  const { run } = useOz();
  return (what: string, call: (r: WorkRow) => Promise<unknown>, undo?: (r: WorkRow) => Promise<unknown>): void => {
    close();
    const by = new Map(rows.map((r) => [r.key, r]));
    void run(what, async (say) => {
      const r = await each([...by.keys()], (k) => call(by.get(k)!), (i) => say(`${what}: ${i} of ${by.size}`));
      return { text: `${what}: ${r.landed} of ${by.size}.${r.refused ? ` Not done: ${r.refused}` : ''}`, ...(undo && r.landed ? { undo: async () => void (await each([...by.keys()], (k) => undo(by.get(k)!))) } : {}) };
    });
  };
}

/** What may be set on the picks: a state where they are all of one kind, and what every kind takes. */
function SetMenu({ rows, close }: { readonly rows: readonly WorkRow[]; readonly close: () => void }) {
  const { p } = useOz();
  const kinds = [...new Set(rows.flatMap((r) => r.kind ?? []))];
  const kind = kinds.length === 1 ? p.work?.kinds[kinds[0]!] : undefined;
  const fields = SETS.filter((s) => (s !== 'state' || !!kind?.states.length) && (s !== 'lineup' || p.steer !== undefined));
  const [at, setAt] = useState<SetBy>(fields[0]!);
  const set = useSet(rows, close);
  const label = (name: string, what: string, value: string | null): void => set(what, (r) => put({ item: r.key, labels: { [name]: value } }));
  const lines: Readonly<Record<SetBy, () => ReactNode>> = {
    state: () => kind?.states.map((s) => <Line key={s.value} text={s.label} onPick={() => set(`Moving to ${s.label}`, (r) => send('POST', `${item(r.key)}/move`, { to: s.value, note: 'Moved from Orchestrate.' }))} />),
    type: () => typesOf(p, kinds).map((t) => <Line key={t} text={typeWord(t)} onPick={() => label('type', `Type ${typeWord(t).toLowerCase()}`, t)} />),
    priority: () => PRIORITIES.map((x) => <Line key={x} text={x.charAt(0).toUpperCase() + x.slice(1)} onPick={() => label('priority', `Priority ${x}`, x)} />),
    size: () => ['S', 'M', 'L'].map((s) => <Line key={s} text={sizeWord(s)} onPick={() => label('size', `Size ${sizeWord(s).toLowerCase()}`, s)} />),
    tag: () => <Tags rows={rows} set={set} />,
    assign: () => (
      <>
        <Line text="Me" onPick={() => set('Giving it to you', (r) => put({ item: r.key, owner: 'me' }))} />
        <Line text="Nobody" onPick={() => set('Taking its owner off', (r) => put({ item: r.key, owner: null }))} />
        <Typed placeholder="Someone's email" go="Assign" pick={(to) => set(`Giving it to ${to}`, (r) => put({ item: r.key, owner: to }))} />
      </>
    ),
    agents: () => (
      <>
        <Line text="My agents take it" small="They pick it up when it is ready" onPick={() => set('Handing it to your agents', (r) => put({ item: r.key, delegate: true }))} />
        <Line text="Take it back from them" onPick={() => set('Taking it back', (r) => put({ item: r.key, delegate: false }))} />
      </>
    ),
    aside: () => <Aside rows={rows} set={set} />,
    lineup: () => {
      const move = (place: 'first' | 'last' | 'out') => (r: WorkRow) => send('POST', `/api/v1/steering/${encodeURIComponent(p.steer!)}/lineup`, { item: r.key, place });
      return (
        <>
          <Line text="First in the lineup" small="Builders take it before anything else" onPick={() => set('Moving it to the front', move('first'))} />
          <Line text="Last in the lineup" onPick={() => set('Moving it to the end', move('last'))} />
          <Line text="Out of the lineup" onPick={() => set('Taking it out of the lineup', move('out'))} />
        </>
      );
    },
  };
  return (
    <Panes fields={fields} at={at} set={setAt} word={(f) => SET_WORD[f]}>
      {lines[at]()}
    </Panes>
  );
}

/** The types every picked kind takes; where none says, what the rows in view have. */
function typesOf(p: Oz['p'], kinds: readonly string[]): readonly string[] {
  const lists = kinds.map((k) => p.work?.kinds[k]?.types ?? []);
  const [first, ...rest] = lists;
  return first?.length ? first.filter((t) => rest.every((l) => l.includes(t))) : ['story', 'bug', 'task'];
}

type SetAll = ReturnType<typeof useSet>;

/** A word typed in, and the press that uses it. */
function Typed({ placeholder, go, pick, type = 'text' }: { readonly placeholder: string; readonly go: string; readonly pick: (value: string) => void; readonly type?: 'text' | 'date' }) {
  const [text, setText] = useState('');
  return (
    <form
      className="oz-name"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) pick(text.trim());
      }}
    >
      <input className="oz-find" type={type} value={text} placeholder={placeholder} aria-label={placeholder} onChange={(e) => setText(e.target.value)} />
      <button type="submit" className="btn s" disabled={!text.trim()}>
        {go}
      </button>
    </form>
  );
}

/** A tag the work in view has, put on every pick or taken off every one. */
function Tags({ rows, set }: { readonly rows: readonly WorkRow[]; readonly set: SetAll }) {
  const { p } = useOz();
  const known = [...new Set((p.work?.rows ?? []).flatMap((r) => r.tags ?? []))].sort();
  return (
    <div className="oz-list">
      {known.map((t) => {
        const all = rows.every((r) => r.tags?.includes(t));
        return <Line key={t} text={t} tick on={all} onPick={() => set(all ? `Taking off ${t}` : `Tagging ${t}`, (r) => put({ item: r.key, tags: all ? (r.tags ?? []).filter((x) => x !== t) : [...new Set([...(r.tags ?? []), t])] }))} />;
      })}
      <Typed placeholder="Another tag" go="Tag" pick={(t) => set(`Tagging ${t}`, (r) => put({ item: r.key, tags: [...new Set([...(r.tags ?? []), t])] }))} />
    </div>
  );
}

/** Out of the way until the reader, a day, or another item brings it back; and back again. */
function Aside({ rows, set }: { readonly rows: readonly WorkRow[]; readonly set: SetAll }) {
  const away = rows.filter((r) => r.state === 'aside');
  if (away.length === rows.length) return <Line text="Bring it back" small="To where it was" onPick={() => set('Bringing it back', bringBack)} />;
  const until = (to: string, words: string): void => set(`Set aside ${words}`, (r) => setAside(r.key, to), (r) => bringBack({ key: r.key, ...(r.state === 'aside' && r.back ? { back: r.back } : {}) }));
  return (
    <>
      <Line text="Until I bring it back" onPick={() => until('owner', 'until you bring it back')} />
      <Typed type="date" placeholder="Until a day" go="Until then" pick={(d) => until(d, `until ${d}`)} />
      <Typed placeholder="Until an item is done, by its key" go="Until then" pick={(k) => until(k.toUpperCase(), `until ${k.toUpperCase()} is done`)} />
      <p className="none">It stays whole, in the list under Set aside.</p>
    </>
  );
}

