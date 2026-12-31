/**
 * What a draft plan's start brings along from outside it, in a line under
 * the plan's facts (VAN-3211): the work nobody started that some of the
 * plan waits behind, and the press that leaves it out or takes it back.
 * Work set aside on purpose is only named: a start never wakes it.
 */
import type { ReactNode } from 'react';
import { type AlongRow, type PlanAlong } from '../../../hub/src/web/plan-along.ts';
import { Alert } from '../kit/alert.tsx';
import { count } from './orchestrate-model.ts';

/** The most items a line names before it counts the rest. */
const NAMED = 3;

/** How many of the plan's items wait behind some work. */
const behind = (rows: readonly AlongRow[]): string => {
  const n = new Set(rows.flatMap((r) => r.behind)).size;
  return `${count(n, 'item')} here ${n === 1 ? 'waits' : 'wait'} behind ${rows.length === 1 ? 'it' : 'them'}`;
};

function Keys({ rows }: { readonly rows: readonly AlongRow[] }) {
  const named = rows.length > NAMED + 1 ? rows.slice(0, NAMED) : rows;
  const more = rows.length - named.length;
  return named.map((r, i) => (
    <span key={r.key}>
      {i ? (i === named.length - 1 && !more ? ' and ' : ', ') : ''}
      <a className="k" href={r.url}>
        {r.key}
      </a>
      {more && i === named.length - 1 ? ` and ${more} more` : ''}
    </span>
  ));
}

/** The plans some work would leave to come along, by name. */
function leaves(rows: readonly AlongRow[]): string {
  const plans = [...new Set(rows.flatMap((r) => (r.plan ? [r.plan] : [])))];
  const n = rows.filter((r) => r.plan).length;
  if (!n) return '';
  const who = n === rows.length ? (n === 1 ? 'It leaves' : 'They leave') : n === 1 ? `${rows.find((r) => r.plan)!.key} leaves` : `${n} of them leave`;
  return ` ${who} ${plans.length === 1 ? `the plan ${plans[0]}` : `${plans.length} other plans`}.`;
}

export function AlongNote({ along, come, left, leave }: { readonly along: PlanAlong; readonly come: readonly AlongRow[]; readonly left: ReadonlySet<string>; readonly leave: (keys: readonly string[], out: boolean) => void }) {
  const out = along.rows.filter((r) => left.has(r.key));
  const say = (id: string, words: ReactNode, act?: ReactNode): ReactNode => (
    <Alert key={id} tone="warn" closable={false} className="along" act={act}>
      {words}
    </Alert>
  );
  return (
    <>
      {come.length
        ? say(
            'come',
            <>
              <b>Start brings {come.length} more along.</b> Nobody has started <Keys rows={come} />, and {behind(come)}.{leaves(come)}
            </>,
            <button type="button" className="btn s" onClick={() => leave(come.map((r) => r.key), true)}>
              Leave {come.length === 1 ? 'it' : 'them'} out
            </button>,
          )
        : null}
      {out.length
        ? say(
            'left',
            <>
              <b>Left out.</b> Nobody has started <Keys rows={out} />, and {behind(out)}.
            </>,
            <button type="button" className="btn s" onClick={() => leave(out.map((r) => r.key), false)}>
              Bring {out.length === 1 ? 'it' : 'them'} along
            </button>,
          )
        : null}
      {along.aside.length
        ? say(
            'aside',
            <>
              <b>Start does not wake work set aside.</b> <Keys rows={along.aside} /> {along.aside.length === 1 ? 'was' : 'were'} set aside, and {behind(along.aside)}.
            </>,
          )
        : null}
    </>
  );
}
