/**
 * A copied space's way into its team's own space (VAN-3209): the press
 * that switches it over reads the plan first, every item with its new key
 * and what stands in the way, and moves only on the second press. While
 * the move runs, its line says how much is left, or what stopped it.
 */
import { useState } from 'react';
import type { FoldMove, FoldPlan } from '../../../hub/src/sources/fold-plan.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { useCall } from '../kit/settings.tsx';

type Fold = NonNullable<NonNullable<NonNullable<ViewOf<'space-settings'>['access']>['source']>['fold']>;

/** The most lines one part of the plan draws; the rest are counted. */
const MOST = 200;
const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

interface PlanLine {
  readonly name: string;
  readonly says?: string;
}

function Part({ name, sum, lines, open }: { readonly name: string; readonly sum: string; readonly lines: readonly PlanLine[]; readonly open?: boolean }) {
  return (
    <details className="mv-part" {...(open ? { open: true } : {})}>
      <summary>
        <b>{name}</b> <span>{sum}</span>
      </summary>
      <ul>
        {lines.slice(0, MOST).map((l) => (
          <li key={l.name}>
            <span>
              <b>{l.name}</b>
              {l.says ? <small>{l.says}</small> : null}
            </span>
          </li>
        ))}
        {lines.length > MOST ? (
          <li>
            <small>And {lines.length - MOST} more.</small>
          </li>
        ) : null}
      </ul>
    </details>
  );
}

const becomes = (moves: readonly FoldMove[]): PlanLine[] => moves.map((m) => ({ name: `${m.from} becomes ${m.to}` }));

/** What of a type changes as its items join one the space has. */
function joins(m: FoldPlan['merges'][number], space: string): string {
  return [
    `${count(m.items, 'item')}. ${space} keeps one list of this sort.`,
    ...(m.states.length ? [`Stages: ${m.states.map((s) => `${s.from} becomes ${s.to}`).join(', ')}.`] : []),
    ...(m.gains.length ? [`It gains ${m.gains.join(', ')}.`] : []),
    ...(m.renamed.length ? [`New names: ${m.renamed.map((r) => `${r.from} is ${r.to}`).join(', ')}.`] : []),
    ...(m.rules.length ? [`These rules end: ${m.rules.join(', ')}.`] : []),
  ].join(' ');
}

function Plan({ p }: { readonly p: FoldPlan }) {
  const space = p.into.name;
  const rest = [...(p.boards ? [count(p.boards, 'board view')] : []), ...(p.queries ? [count(p.queries, 'saved query', 'saved queries')] : []), ...p.registries.map((r) => `the ${r} decisions`)];
  return (
    <>
      {p.blocks.length ? <Part name="Settle these first" sum={String(p.blocks.length)} lines={p.blocks.map((name) => ({ name }))} open /> : null}
      <Part name="Work" sum={`${count(p.items.length, 'item')}, each with a new key`} lines={becomes(p.items)} />
      {p.types.length ? <Part name="Types of work" sum={`${p.types.length}, kept whole`} lines={becomes(p.types)} /> : null}
      {p.merges.length ? <Part name="Types that join" sum={String(p.merges.length)} lines={p.merges.map((m) => ({ name: `${m.from} joins ${m.into}`, says: joins(m, space) }))} open /> : null}
      {p.documents.length ? <Part name="Documents" sum={String(p.documents.length)} lines={becomes(p.documents)} /> : null}
      {p.dashboards.length ? <Part name="Dashboards" sum={String(p.dashboards.length)} lines={becomes(p.dashboards)} /> : null}
      {rest.length ? <Part name="Also moves" sum={rest.join(', ')} lines={rest.map((name) => ({ name }))} /> : null}
      {p.stays.length ? <Part name="Stays in the archive" sum={String(p.stays.length)} lines={p.stays.map((name) => ({ name }))} /> : null}
      {p.readers.length ? <Part name={`Cannot open ${space}`} sum={String(p.readers.length)} lines={p.readers.map((name) => ({ name, says: `Reads this copy now. Let them into ${space} if they still need it.` }))} open /> : null}
    </>
  );
}

/** The line of a move under way, or of one that stopped. */
export function foldLine(f: Fold): string | undefined {
  if (f.error) return `The move into ${f.into} stopped: ${f.error}`;
  return f.moving ? `Moving into ${f.into}. ${count(f.left ?? 0, 'item')} to go.` : undefined;
}

export function FoldInto({ api, f }: { readonly api: string; readonly f: Fold }) {
  const [plan, setPlan] = useState<FoldPlan>();
  const [reading, setReading] = useState(false);
  const { say } = useActs();
  const { busy, call } = useCall();
  const read = async (): Promise<void> => {
    setReading(true);
    try {
      setPlan((await send<{ plan?: FoldPlan }>('GET', `${api}/mirror/cutover`)).plan);
    } catch (e) {
      say(e instanceof Error && e.message ? e.message : 'The hub did not answer. Try again.');
    } finally {
      setReading(false);
    }
  };
  if (!plan)
    return (
      <div className="fold-acts">
        <button className="btn sm primary" type="button" disabled={reading} onClick={() => void read()}>
          {f.error ? 'Try again' : f.live ? 'Switch over' : `Move into ${f.into}`}
        </button>
      </div>
    );
  return (
    <div className="fold-plan" role="group" aria-label={`Move into ${f.into}`}>
      <p>{plan.blocks.length ? `This cannot move into ${f.into} yet.` : `Everything here moves into ${f.into}, and this copy is archived. Old keys and links still work. ${f.live ? `Copying from ${f.tracker} stops for good.` : ''}`}</p>
      <div className="mv-parts">
        <Plan p={plan} />
      </div>
      <div className="fold-acts">
        <button className="btn sm" type="button" disabled={busy} onClick={() => setPlan(undefined)}>
          {plan.blocks.length ? 'Close' : 'Not now'}
        </button>
        {plan.blocks.length ? null : (
          <button className="btn sm primary" type="button" disabled={busy} onClick={() => void call('DELETE', `${api}/mirror`).then((ok) => ok && setPlan(undefined))}>
            Move everything into {f.into}
          </button>
        )}
      </div>
    </div>
  );
}
