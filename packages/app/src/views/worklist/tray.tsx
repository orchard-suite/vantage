/**
 * What is picked, at the foot of the work list (VAN-5073, VAN-3180): how
 * many, and the acts on all of them: a plan of them, a plan that is open,
 * a start, a value set, or put out of the way. What a plan would take of
 * them is said on the button that makes it.
 */
import { useState, type FormEvent, type MouseEvent } from 'react';
import { startWords } from '../../../../hub/src/web/start-words.ts';
import { AskChief } from '../../frame/ask-chief.tsx';
import { Icon } from '../../kit/icon.tsx';
import { useOz, usePlans } from '../orchestrate-kit.tsx';
import { count } from '../orchestrate-model.ts';
import { aboutThese, openPlans } from '../orchestrate-dock.tsx';
import { newPlanOf, pickedOf } from '../orchestrate-picks.ts';
import { SET_WORD, useSets, type SetAsk, type SetBy, type SetList } from '../orchestrate-sets.tsx';
import { picks, usePicks } from '../orchestrate-visit.ts';
import { Opt, useWorkList, type PopId } from './kit.tsx';
import { didIt } from '../../lib/did.ts';

/** What is picked, and what a plan would take of it. */
export function usePicked() {
  const { p, n } = useOz();
  const on = usePicks();
  return { on, at: pickedOf(p, n, on) };
}

export function Tray() {
  const { p, v, n, busy } = useOz();
  const { menu, pop } = useWorkList();
  const { on, at } = usePicked();
  const plans = usePlans();
  if (!p.work || !at.rows.length) return null;
  const none = !at.go.length || busy !== undefined;
  const ready = at.rows.filter((r) => r.ready === 'ready' && !r.byHand && !r.reads);
  const sets = at.rows.some((r) => !r.reads);
  const fresh = newPlanOf(p, v, n, on);
  const opens = (id: PopId) => ({ type: 'button' as const, className: 'btn sm', 'aria-haspopup': 'dialog' as const, 'aria-expanded': pop?.id === id, onClick: (e: MouseEvent<HTMLButtonElement>) => menu(id, e.currentTarget) });
  return (
    <div className="wl-tray" role="region" aria-label="What is picked">
      <b aria-live="polite">{busy ?? (at.words.includes(',') ? at.words : `${on.size} picked`)}</b>
      {p.newPlan ? (
        <button type="button" className="btn sm primary" title={at.says} disabled={none} onClick={() => void plans.make(fresh.title, fresh.from, at.go)}>
          Plan {on.size === 1 ? 'this' : 'these'}
        </button>
      ) : null}
      <button {...opens('plan')} disabled={none || !openPlans(p).length}>
        Add to a plan
        <Icon name="chevron" size={11} />
      </button>
      <button type="button" className="btn sm" disabled={!ready.length || busy !== undefined} onClick={() => plans.start(ready.map((r) => r.key))}>
        <Icon name="play" size={12} />
        {ready.some((r) => r.yes) ? startWords(at.start) : `Start ${ready.length || ''}`}
      </button>
      <button {...opens('set')} disabled={!sets || busy !== undefined}>
        Set
        <Icon name="chevron" size={11} />
      </button>
      <button {...opens('aside')} disabled={!sets || busy !== undefined}>
        Set aside
        <Icon name="chevron" size={11} />
      </button>
      <span className="sp" />
      <button type="button" className="ib" aria-label="Let the picks go" onClick={() => picks.clear()}>
        <Icon name="close" size={13} />
      </button>
    </div>
  );
}

/** The plans that take more work, to put the picks in one. */
export function PlanList() {
  const { p } = useOz();
  const { shut } = useWorkList();
  const { at } = usePicked();
  const plans = usePlans();
  return openPlans(p).map((x) => (
    <Opt
      key={x.key}
      text={x.title}
      small={x.group === 'running' ? `Running, ${x.shipped} of ${count(x.items, 'item')} shipped` : `Ready to start, ${count(x.open, 'item')}`}
      onPick={() => {
        shut();
        plans.add(x, at.go);
      }}
    />
  ));
}

const useSettable = (): readonly SetList[] => {
  const { shut } = useWorkList();
  const { at } = usePicked();
  return useSets(at.rows.filter((r) => !r.reads), shut);
};

/** What may be set on the picks: each kind of value, then its choices in its place. */
export function SetMenu() {
  const { shut } = useWorkList();
  const { on } = usePicked();
  const sets = useSettable().filter((s) => s.id !== 'aside');
  const [at, setAt] = useState<SetBy>();
  const list = sets.find((s) => s.id === at);
  if (list)
    return (
      <>
        <button type="button" className="wl-opt back" onClick={() => setAt(undefined)}>
          <Icon name="left" size={12} />
          {SET_WORD[list.id]}
        </button>
        <hr />
        <Lines list={list} />
      </>
    );
  return (
    <>
      {sets.map((s) => (
        <Opt key={s.id} text={SET_WORD[s.id]} more onPick={() => setAt(s.id)} />
      ))}
      <hr />
      <AskChief className="wl-opt" ask={aboutThese([...on])} before={() => (shut(), on.size > 1 && didIt('whole-handful'))} />
    </>
  );
}

/** What brings the picks back, once they are out of the way; or the way back, where every one of them is. */
export function AsideMenu() {
  const list = useSettable().find((s) => s.id === 'aside');
  return list ? <Lines list={list} /> : null;
}

function Lines({ list }: { readonly list: SetList }) {
  const [typing, setTyping] = useState<string>();
  return (
    <>
      {list.lines.map((l) =>
        l.ask && (typing === l.text || list.lines.length === 1) ? (
          <Typed key={l.text} ask={l.ask} />
        ) : (
          <Opt key={l.text} text={l.text} small={l.small} {...(l.on === undefined ? {} : { tick: 'many' as const, on: l.on })} more={l.ask !== undefined} onPick={l.ask ? () => setTyping(l.text) : l.pick} />
        ),
      )}
      {list.note ? <p className="wl-none">{list.note}</p> : null}
    </>
  );
}

/** A word typed in, and the press that uses it. */
function Typed({ ask }: { readonly ask: SetAsk }) {
  const [text, setText] = useState('');
  const use = (e: FormEvent): void => {
    e.preventDefault();
    if (text.trim() || ask.empty) ask.pick(text.trim());
  };
  return (
    <form className="wl-tx typed" onSubmit={use}>
      <input autoFocus className="wl-in" type={ask.type ?? 'text'} value={text} placeholder={ask.placeholder} aria-label={ask.placeholder} onChange={(e) => setText(e.target.value)} />
      <button type="submit" className="btn sm" disabled={!text.trim() && !ask.empty}>
        {ask.go}
      </button>
    </form>
  );
}
