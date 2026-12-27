/**
 * Every plan in one place (VAN-3211, Where a plan lives; the deck How
 * Planning Works, "Every plan is in one place"): three bands, running, up
 * next, and past. Running holds each running plan with how many of its items
 * wait on the reader, and the work people started outside a plan as a line
 * of its own. Up next holds each draft by its start day, with its start.
 * Past holds each closed plan, newest first, with its review in four numbers,
 * and each plan put away. The hub answers each line (plan-bands.ts); each
 * row opens Orchestrate zoomed to its plan, where the plan's own page draws.
 */
import { useState, type ReactNode } from 'react';
import type { BandPlan, Band } from '../../../hub/src/web/plan-bands.ts';
import { cardGroup } from '@vantage/layout/groups';
import { hrefTo, sprintCards, type Board } from './orchestrate-model.ts';
import { StartSprintBtn } from './orchestrate-acts.tsx';

const BAND_WORD: Readonly<Record<Band, string>> = { running: 'Running', next: 'Up next', past: 'Past' };
const NONE: Readonly<Record<Band, string>> = { running: 'No plan is running.', next: 'No plan waits to start.', past: 'No plan has closed yet.' };
/** Rows a band shows before its More. */
const SHOWN = 10;

function Row({ name, href, says, right }: { readonly name: string; readonly href?: string; readonly says: readonly ReactNode[]; readonly right?: ReactNode }) {
  return (
    <div className="oz-plan">
      {href ? (
        <a className="nm" href={href}>
          {name}
        </a>
      ) : (
        <span className="nm">{name}</span>
      )}
      <span className="ln">
        {says.map((x, i) => (
          <span key={i}>
            {i ? ' · ' : ''}
            {x}
          </span>
        ))}
      </span>
      <span className="rt">{right}</span>
    </div>
  );
}

/** What a plan's row says: the hub's line, with how many need the reader after a running plan's day. */
function saysOf(b: Board, s: BandPlan): ReactNode[] {
  if (!s.says.length) {
    // Past the hub's first page of a band: what the head already holds of it.
    const z = b.m.sprints.find((x) => x.key === s.key);
    return z ? [`${z.items} item${z.items === 1 ? '' : 's'}`, `${z.shipped} shipped`] : [];
  }
  if (s.band !== 'running') return [...s.says];
  const you = sprintCards(b, s.key).filter((c) => cardGroup(c, b.yours) === 'you').length;
  const [day, ...rest] = s.says;
  return [...(day ? [day] : []), ...(you ? [<b className="you">{you} need{you === 1 ? 's' : ''} you</b>] : []), ...rest];
}

function PlanRow({ b, s }: { readonly b: Board; readonly s: BandPlan }) {
  const right = s.state === 'draft' ? <StartSprintBtn sprint={s.key} primary /> : <span className={`tag${s.state === 'running' ? ' run' : ''}`}>{s.state === 'running' ? 'Running' : s.state === 'aside' ? 'Put away' : 'Closed'}</span>;
  return <Row name={s.title} href={hrefTo(b.m, { at: s.key })} says={saysOf(b, s)} right={right} />;
}

/** The work started outside a plan in the places in view: its open items, and the builders at work on it now. */
function Outside({ b, lane }: { readonly b: Board; readonly lane?: string | undefined }) {
  const items = (b.m.bands.outside ?? []).filter((o) => !lane || o.lane === lane).reduce((t, o) => t + o.items, 0);
  const builders = b.programs
    .filter((p) => !lane || p.id === lane)
    .flatMap((p) => p.lanes)
    .filter((l) => l.kind !== 'free' && !l.group?.startsWith('plan:') && (l.builder?.live || l.starting)).length;
  if (!items && !builders) return null;
  return <Row name="Outside a plan" says={[`${items} item${items === 1 ? '' : 's'} a person started by hand`]} right={builders ? <span className="tag">{`${builders} builder${builders === 1 ? '' : 's'}`}</span> : null} />;
}

function BandOf({ b, band, rows, lane }: { readonly b: Board; readonly band: Band; readonly rows: readonly BandPlan[]; readonly lane?: string | undefined }) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, SHOWN);
  const outside = band === 'running' ? <Outside b={b} lane={lane} /> : null;
  return (
    <section className="oz-band" aria-label={BAND_WORD[band]}>
      <h3>{BAND_WORD[band]}</h3>
      {shown.map((s) => (
        <PlanRow key={s.key} b={b} s={s} />
      ))}
      {outside}
      {!rows.length && !outside ? <div className="none">{NONE[band]}</div> : null}
      {rows.length > SHOWN && !all ? (
        <button type="button" className="more" onClick={() => setAll(true)}>
          {rows.length - SHOWN} more
        </button>
      ) : null}
    </section>
  );
}

/** Every plan of the places in view, or of one place, in its three bands. */
export function Plans({ b, lane }: { readonly b: Board; readonly lane?: string }) {
  const plans = (b.m.bands.plans ?? []).filter((s) => !lane || s.lane === lane);
  return (
    <div className="oz-plans">
      {(['running', 'next', 'past'] as const).map((band) => (
        <BandOf key={band} b={b} band={band} rows={plans.filter((s) => s.band === band)} lane={lane} />
      ))}
    </div>
  );
}
