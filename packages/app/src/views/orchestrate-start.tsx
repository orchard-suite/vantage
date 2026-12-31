/**
 * Start here, a button in Work's line of controls (VAN-3180): the epic to
 * start, why it comes first, and the one press that hands the whole of it
 * out. Where several may start at once it names the first of them side by
 * side. It takes nothing from the list under it (VAN-5067).
 */
import { AskChief } from '../frame/ask-chief.tsx';
import { Icon } from '../kit/icon.tsx';
import { WriteError } from '../kit/controls.tsx';
import { count } from './orchestrate-model.ts';
import { Drop, Line, useOz, usePlans } from './orchestrate-kit.tsx';
import { canStart, epicsIn, mayStart, onePlace, SIDE, whyFirst, type EpicAt } from './orchestrate-starts.ts';
import { picks, usePicks } from './orchestrate-visit.ts';
import { useStart } from './start-ask.tsx';

/** Start on one epic: a press starts every part of it, each when it can. */
function StartEpic({ e, label }: { readonly e: EpicAt; readonly label: string }) {
  const go = useStart(e.epic);
  return (
    <>
      <button type="button" className="btn p" aria-expanded={go.open} disabled={go.busy} onClick={() => void go.press()}>
        {go.open ? null : <Icon name="play" size={12} />}
        {go.open ? 'Cancel' : e.at.yes ? `Ask ${e.at.yes} to start it` : label}
      </button>
      {go.ask || go.error ? (
        <div className="st-ask">
          <WriteError text={go.error} />
          {go.ask}
        </div>
      ) : null}
    </>
  );
}

/** The button in the list's line of controls, with how many epics may start side by side; it opens what there is to know and to press. */
export function StartHere() {
  const { p } = useOz();
  const may = mayStart(p, p.program);
  if (!may.length) return null;
  return (
    <span className="oz st-here">
      <Drop
        className="wl-b st-b"
        chevron={false}
        icon="bolt"
        right
        wide
        label={
          <>
            Start here <span className="n">{Math.min(may.length, SIDE)}</span>
          </>
        }
      >
        {() => <Starts may={may} />}
      </Drop>
    </span>
  );
}

function Starts({ may }: { readonly may: readonly EpicAt[] }) {
  const { p, busy } = useOz();
  const plans = usePlans();
  const side = may.slice(0, SIDE);
  const [one] = side;
  if (!one) return null;
  if (side.length === 1)
    return (
      <section className="strip" aria-label="Start here">
        <a className="st-t" href={one.at.href}>
          {one.at.title}
        </a>
        <p className="m">
          <span className="k">{one.epic}</span> {count(one.parts, 'part')}. {whyFirst(p, one)}
          {one.first && one.parts > 1 ? (
            <>
              {' '}
              Begins with <span className="k">{one.first}</span>.
            </>
          ) : null}
        </p>
        <div className="st-acts">
          <StartEpic e={one} label="Start epic" />
        </div>
      </section>
    );
  const free = p.house.of === undefined ? undefined : Math.max(0, p.house.of - p.house.at);
  return (
    <section className="strip" aria-label="Start here">
      <div className="st-t">{side.length} epics can run side by side</div>
      <p className="m">
        They are first in your lineup, and none waits on other work.{free ? ` ${count(free, 'builder')} ${free === 1 ? 'is' : 'are'} free.` : ''}
      </p>
      <ul>
        {side.map((e) => (
          <li key={e.epic}>
            <a href={e.at.href}>{e.at.title}</a>
            <span className="m">
              <span className="k">{e.epic}</span> {canStart(e)}
            </span>
          </li>
        ))}
      </ul>
      <div className="st-acts">
        <button type="button" className="btn p" disabled={busy !== undefined} onClick={() => plans.start(side.map((e) => e.epic))}>
          <Icon name="play" size={12} />
          {side.length === 2 ? 'Start both' : `Start all ${side.length}`}
        </button>
        <Drop label="Pick" className="btn" chevron={false}>
          {() => <PickEpics list={may} />}
        </Drop>
      </div>
      <CheckOrder />
    </section>
  );
}

/** Every epic that may start whole, ticked as picks, so the bar at the foot plans or starts the ones chosen. */
function PickEpics({ list }: { readonly list: readonly EpicAt[] }) {
  const on = usePicks();
  return (
    <div className="oz-list">
      {list.map((e) => (
        <Line key={e.epic} text={e.at.title} small={`${e.epic} ${canStart(e)}`} tick on={on.has(e.epic)} onPick={() => picks.toggle([e.epic])} />
      ))}
    </div>
  );
}

/** Where most of a program's work names nothing it waits on, the order it shows is only as good as that, and the chief of staff can check it. */
function CheckOrder() {
  const { p } = useOz();
  const lane = onePlace(p);
  const said = lane ? p.work?.said?.[lane] : undefined;
  if (!lane || !said || said.alone * 2 <= said.parts || epicsIn(p, lane).length < 2) return null;
  const name = p.lanes.find((l) => l.id === lane)?.name ?? lane;
  return (
    <div className="st-foot">
      <span className="m">
        {said.alone} of {count(said.parts, 'part')} name nothing they wait on.
      </span>
      <AskChief
        className="btn s"
        ask={`Check the order of the open work in ${name}. ${said.alone} of its ${count(said.parts, 'part')} name nothing they wait on.\n\nRead each epic and its parts. Where one must ship before another can start, link the later one to it with why. Link only what you can show from the work itself, and start nothing. Then tell me what you linked, and each pair you are not sure of.`}
      >
        Check order
      </AskChief>
    </div>
  );
}
