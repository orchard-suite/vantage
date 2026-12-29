/**
 * The bar of picks at the foot of the map (VAN-3180): what is picked, what
 * of it a plan would take and how long that is, and the acts on it. The
 * list's own is worklist/tray.tsx. The menu that puts work
 * in a plan is the same one on the map's card.
 */
import { useState } from 'react';
import type { OrchestratePage, PlanLine } from '../../../hub/src/web/orchestrate-page-model.ts';
import type { WorkRow } from '../../../hub/src/web/orchestrate-work-model.ts';
import { startWords } from '../../../hub/src/web/start-words.ts';
import { AskChief } from '../frame/ask-chief.tsx';
import { Icon } from '../kit/icon.tsx';
import { count } from './orchestrate-model.ts';
import { Drop, Line, Panes, useOz, usePlans } from './orchestrate-kit.tsx';
import { newPlanOf, pickedOf } from './orchestrate-picks.ts';
import { SET_WORD, useSets, type SetAsk, type SetBy } from './orchestrate-sets.tsx';
import { picks, usePicks } from './orchestrate-visit.ts';
import { didIt } from '../lib/did.ts';

/** Puts work in a plan: a new one named from what it was picked by, or one that is open. */
export function PlanMenu({ keys, from, close }: { readonly keys: readonly string[]; readonly from: ReadonlySet<string>; readonly close: () => void }) {
  const { p, v, n } = useOz();
  const plans = usePlans();
  const fresh = newPlanOf(p, v, n, from);
  const open = openPlans(p);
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
export const aboutThese = (keys: readonly string[]): string => (keys.length === 1 ? `About ${keys[0]!}:` : `About these ${keys.length} items, ${keys.join(', ')}:`);

/** The plans open for more work: ones ready to start, and the reader's own that run. */
export const openPlans = (p: OrchestratePage): readonly PlanLine[] => p.plans.filter((x) => x.group === 'ready' || (x.group === 'running' && x.yours));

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
      <button type="button" className="btn p" disabled={none} onClick={() => (didIt('off-the-map'), void plans.make(fresh.title, fresh.from, at.go))}>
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
      <AskChief className="btn" ask={aboutThese([...on])} before={() => on.size > 1 && didIt('whole-handful')} />
      <button type="button" className="btn g" aria-label="Let the picks go" onClick={() => picks.clear()}>
        <Icon name="close" size={14} />
      </button>
    </div>
  );
}

/** What may be set on the picks: the fields at the left, and what each takes. */
function SetMenu({ rows, close }: { readonly rows: readonly WorkRow[]; readonly close: () => void }) {
  const sets = useSets(rows, close);
  const [at, setAt] = useState<SetBy>(sets[0]!.id);
  const list = sets.find((s) => s.id === at) ?? sets[0]!;
  return (
    <Panes fields={sets.map((s) => s.id)} at={list.id} set={setAt} word={(f) => SET_WORD[f]}>
      <div className="oz-list">
        {list.lines.map((l) => (l.ask ? <Typed key={l.text} ask={l.ask} /> : <Line key={l.text} text={l.text} small={l.small} {...(l.on === undefined ? {} : { tick: true, on: l.on })} {...(l.pick ? { onPick: l.pick } : {})} />))}
      </div>
      {list.note ? <p className="none">{list.note}</p> : null}
    </Panes>
  );
}

/** A word typed in, and the press that uses it. */
function Typed({ ask }: { readonly ask: SetAsk }) {
  const [text, setText] = useState('');
  return (
    <form
      className="oz-name"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim() || ask.empty) ask.pick(text.trim());
      }}
    >
      <input className="oz-find" type={ask.type ?? 'text'} value={text} placeholder={ask.placeholder} aria-label={ask.placeholder} onChange={(e) => setText(e.target.value)} />
      <button type="submit" className="btn s" disabled={!text.trim() && !ask.empty}>
        {ask.go}
      </button>
    </form>
  );
}
