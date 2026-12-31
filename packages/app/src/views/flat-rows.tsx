/**
 * Items as a flat list, for lists drawn without groups, such as a saved
 * query: each row its ring, its title, its key and why it is there, and its
 * due pill and day. Each row opens the item in its own space.
 */
import type { FlatRow } from '../../../hub/src/web/item-row.ts';
import { Ring } from '../kit/marks.tsx';
import { agentWords, nameOf } from '../lib/people.ts';
import { Time } from '../kit/time.tsx';

function Row({ r }: { readonly r: FlatRow }) {
  const why = [r.workspace, r.owner ? `owner ${nameOf(r.owner)}` : 'no owner', ...(r.agent ? [`${agentWords(r.agent.shown)}, is working on it${r.agent.now ? ' now' : ''}`] : [])].join(' · ');
  return (
    <a className="ib-row" href={r.url}>
      <Ring cls={r.cls} look={r.look} />
      <span className="ib-t">
        <b>{r.title}</b>
        <span className="ib-why">
          <span className="ib-key">{r.key}</span>
          <span>{why}</span>
        </span>
      </span>
      <span className="ib-side">
        {r.due ? (
          <span className={`pill ${r.due.tone}`} title={`Due ${r.due.date}`}>
            {r.due.text}
          </span>
        ) : null}
        <Time at={r.updated.at}>{r.updated.day}</Time>
      </span>
    </a>
  );
}

export function FlatRows({ rows, empty }: { readonly rows: readonly FlatRow[]; readonly empty: string }) {
  if (!rows.length) return <p className="none-here">{empty}</p>;
  return (
    <div className="ib-list-flat">
      {rows.map((r) => (
        <Row key={r.key} r={r} />
      ))}
    </div>
  );
}
