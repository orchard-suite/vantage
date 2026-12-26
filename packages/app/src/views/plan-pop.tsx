/**
 * The Plan menu of the bar of acts on picked rows (VAN-3211). Before it
 * writes anything it checks the picks: an epic joins a plan only through
 * its parts, an item in another plan leaves that plan to join, and a kind
 * no plan holds stays out. Each gets its own choice, a sensible one
 * already picked, and every count and button says what will happen, so
 * nothing it sends is refused. Then three labeled parts: add them to an
 * open plan, make a new plan with them, or take the picks out of any plan.
 * On a phone it opens as a sheet from the bottom.
 */
import { useState } from 'react';
import type { BulkBar, NewPlan } from '../../../hub/src/web/work-bulk.ts';
import type { RowFact } from '../../../hub/src/tracking/row-facts.ts';
import type { PlanChoice } from '../../../hub/src/tracking/plans.ts';

/** A sprint's dates, each a day or empty; a plan with neither is undated. */
export interface PlanDates {
  readonly start: string;
  readonly end: string;
}

/** A pick as the menu checks it: its key, and what keeps a plan from simply taking it. Its place in the plan it is in is said where it is known. */
export interface PlanPick {
  readonly key: string;
  readonly fit?: Pick<RowFact, 'epic' | 'never'> & { readonly plan?: Pick<NonNullable<RowFact['plan']>, 'title' | 'state'> & Partial<Pick<NonNullable<RowFact['plan']>, 'place' | 'of'>> };
}

/** What the menu does with a pick it asks about: put it (or an epic's parts) in, or leave it as it is. */
type Choice = 'in' | 'out';

const items = (n: number): string => `${n} ${n === 1 ? 'item' : 'items'}`;
const day = (d: string): string => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** A plan's line under its name: its state, how much it holds, and its dates. */
function planLine(x: PlanChoice): string {
  if (x.state === 'running' && !x.yours) return 'Running · only its owner adds work';
  const dates = x.start && x.end ? `${day(x.start)} to ${day(x.end)}` : x.start ? `from ${day(x.start)}` : x.end ? `until ${day(x.end)}` : 'no dates';
  return `${x.state === 'running' ? 'Running' : 'Draft'} · ${x.items ? items(x.items) : 'empty'} · ${dates}`;
}

/** The picks the menu asks about, and what each sends by default. */
function defaults(rows: readonly PlanPick[]): Record<string, Choice> {
  return Object.fromEntries(rows.flatMap((r) => (r.fit?.epic ? [[r.key, r.fit.epic.free.length ? 'in' : 'out']] : r.fit?.plan ? [[r.key, 'out']] : [])));
}

/** The keys a plan gets from the picks as chosen: an epic's free parts in its place, a planned item only when moved, a kind no plan holds never. */
function planKeys(picked: readonly string[], rowOf: (key: string) => PlanPick | undefined, chosen: Readonly<Record<string, Choice>>): string[] {
  const keys = picked.flatMap((k) => {
    const f = rowOf(k)?.fit;
    if (f?.never) return [];
    if (f?.epic) return chosen[k] === 'in' ? f.epic.free : [];
    if (f?.plan) return chosen[k] === 'in' ? [k] : [];
    return [k];
  });
  return [...new Set(keys)];
}

/** Two choices side by side, the one in force pressed. */
function Seg({ value, set, opts }: { readonly value: Choice; readonly set: (c: Choice) => void; readonly opts: readonly (readonly [Choice, string])[] }) {
  return (
    <span className="wpc-seg" role="radiogroup">
      {opts.map(([c, text]) => (
        <button key={c} type="button" role="radio" aria-checked={value === c} className={`btn sm${value === c ? ' on' : ''}`} onClick={() => set(c)}>
          {text}
        </button>
      ))}
    </span>
  );
}

/** One pick the menu asks about: what it is, what joining would do, and the choice. */
function Ask({ r, value, set }: { readonly r: PlanPick; readonly value: Choice; readonly set: (c: Choice) => void }) {
  const f = r.fit!;
  if (f.never)
    return (
      <div className="wpc-it">
        <p>
          <b>{`${r.key} is a ${f.never.toLowerCase()}.`}</b> A plan holds work, so it stays out.
        </p>
      </div>
    );
  if (f.epic) {
    const { free, planned, open } = f.epic;
    const stay = planned ? ` ${planned} of them ${planned === 1 ? 'is' : 'are'} in other plans and stay there.` : '';
    const parts = planned ? `${free.length} unplanned ${free.length === 1 ? 'part' : 'parts'}` : `${free.length} open ${free.length === 1 ? 'part' : 'parts'}`;
    return (
      <div className="wpc-it">
        <p>
          <b>{`${r.key} is an epic.`}</b>
          <span className="wpc-long">{` A plan holds an epic's parts, not the epic. ${open ? `${open} of its parts ${open === 1 ? 'is' : 'are'} open.` : 'None of its parts is open.'}${stay}`}</span>
          <span className="wpc-short">{free.length ? ` A plan holds its ${parts}, not the epic.` : ' A plan holds its parts, not the epic. None is free to add.'}</span>
        </p>
        {free.length ? <Seg value={value} set={set} opts={[['in', `Add its ${parts}`], ['out', 'Leave it out']]} /> : <Seg value="out" set={set} opts={[['out', 'Leave it out']]} />}
      </div>
    );
  }
  const pl = f.plan!;
  return (
    <div className="wpc-it">
      <p>
        <span className="wpc-long">
          <b>{`${r.key} is in ${pl.title}`}</b>
          {` (${pl.place ? `${pl.place} of ${pl.of}, ` : ''}${pl.state}). Adding it here takes it out of that plan.`}
        </span>
        <span className="wpc-short">
          <b>{`${r.key} is in ${pl.title}.`}</b> Adding it here takes it out.
        </span>
      </p>
      <Seg value={value} set={set} opts={[['out', 'Leave it there'], ['in', 'Move it here']]} />
    </div>
  );
}

/** Makes a plan from the picks: a name, and a start and an end for a sprint. */
function NewPlanForm({ at, n, busy, make }: { readonly at: NewPlan; readonly n: number; readonly busy: boolean; readonly make: (title: string, dates: PlanDates) => void }) {
  const [title, setTitle] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  return (
    <div className="wb-new" role="group" aria-label={`New plan in ${at.slug}`}>
      <input className="field" placeholder="New plan's name" aria-label="New plan's name" value={title} onChange={(e) => setTitle(e.target.value)} />
      <div className="wb-dates">
        <label>
          Starts (for a sprint)
          <input className="field" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label>
          Ends
          <input className="field" type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} />
        </label>
      </div>
      <button className="btn sm primary" type="button" disabled={busy || !title.trim() || !n} onClick={() => make(title.trim(), { start, end })}>
        {`Make it with ${items(n)}`}
      </button>
    </div>
  );
}

/** The Plan menu's body: the check, the open plans, a new plan, and the way out of any plan. */
export function PlanPop({ b, picked, rowOf, busy, add, make, out }: { readonly b: BulkBar; readonly picked: readonly string[]; readonly rowOf: (key: string) => PlanPick | undefined; readonly busy: boolean; readonly add: (plan: string, keys: readonly string[]) => void; readonly make: (at: NewPlan, title: string, dates: PlanDates, keys: readonly string[]) => void; readonly out: () => void }) {
  const asked = picked.flatMap((k) => {
    const r = rowOf(k);
    return r?.fit ? [r] : [];
  });
  const [chosen, setChosen] = useState<Record<string, Choice>>({});
  const now = { ...defaults(asked), ...chosen };
  const keys = planKeys(picked, rowOf, now);
  const n = keys.length;
  const choosing = asked.filter((r) => !r.fit?.never).length;
  return (
    <div className="wb-pop wb-plan">
      <span className="wb-grab" aria-hidden="true" />
      {asked.length ? (
        <div className="wpc" role="group" aria-label="Picks the plan cannot simply take">
          <h4>{choosing ? `⚠ ${choosing} of ${picked.length} need a choice first` : `⚠ ${asked.length} of ${picked.length} stay out`}</h4>
          {asked.map((r) => (
            <Ask key={r.key} r={r} value={now[r.key] ?? 'out'} set={(c) => setChosen({ ...chosen, [r.key]: c })} />
          ))}
        </div>
      ) : null}
      {b.plans?.length ? (
        <div className="wpl" role="group" aria-label="Add them to a plan">
          <div className="wpl-h">{n ? `Add these ${items(n)} to a plan` : 'Add them to a plan'}</div>
          {b.plans.map((x) => (
            <div key={x.key} className="wpl-r">
              <span>
                <b>{x.title}</b>
                <small>{planLine(x)}</small>
              </span>
              <button type="button" className="btn sm" title={`${x.key} (${x.title})`} disabled={busy || !n || (x.state === 'running' && !x.yours)} onClick={() => add(x.key, keys)}>
                {`Add ${n}`}
              </button>
            </div>
          ))}
        </div>
      ) : null}
      {b.newPlan ? (
        <>
          <div className="wpl-h">Or make a new plan with them</div>
          <NewPlanForm at={b.newPlan} n={n} busy={busy} make={(title, dates) => make(b.newPlan!, title, dates, keys)} />
        </>
      ) : null}
      <button type="button" className="wpl-out" disabled={busy} onClick={out}>
        {picked.length === 1 ? 'Take the picked item out of any plan it is in' : `Take the ${picked.length} picked items out of any plan they are in`}
      </button>
    </div>
  );
}
