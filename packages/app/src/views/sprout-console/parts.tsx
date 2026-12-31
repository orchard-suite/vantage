/** The parts a section of the Sprout pages holds: rows, tables, waves, and the pictures. What an act opens is drawn under the part it sits in. */
import { Fragment } from 'react';
import type { Cell, Part, Roster, Section } from '../../../../hub/src/web/sprout-console/blocks.ts';
import { Pill, useOpening } from './acts.tsx';
import { Boxes, Computers, Racks, RoomDay } from './room.tsx';
import { PlanPart } from './plan.tsx';
import { Bar, Days, Meter, Stack, Strip, StripLegend } from './charts.tsx';

type P<K extends Part['kind']> = Extract<Part, { kind: K }>;

function RowPart({ p, roster }: { readonly p: P<'row'>; readonly roster: Roster }) {
  const o = useOpening(p.acts, roster);
  const words = (
    <div>
      <b>{p.href && p.acts?.length ? <a href={p.href}>{p.title}</a> : p.title}</b>
      {p.says ? <small>{p.says}</small> : null}
    </div>
  );
  if (p.href && !p.acts?.length)
    return (
      <a className="scn-row" href={p.href}>
        {words}
      </a>
    );
  return (
    <>
      <div className={`scn-row${o.wide ? ' many' : ''}`}>
        {words}
        {o.acts ? <div className="scn-acts">{o.acts}</div> : null}
      </div>
      {o.under}
    </>
  );
}

function WavePart({ p, roster }: { readonly p: P<'wave'>; readonly roster: Roster }) {
  const o = useOpening(p.acts, roster);
  return (
    <>
      <div className="scn-row scn-wave">
        <i className={p.state} aria-hidden="true" />
        <div>
          <b>{p.title}</b>
          <small>{p.says}</small>
        </div>
        {o.acts ? <div className="scn-acts">{o.acts}</div> : null}
      </div>
      {o.under}
    </>
  );
}

function TableRow({ cells, head, roster }: { readonly cells: readonly Cell[]; readonly head: P<'table'>['head']; readonly roster: Roster }) {
  // One row opens one thing at a time, whichever of its cells holds the button.
  const at = cells.findIndex((c) => c.acts?.some((x) => x.kind !== 'pill'));
  const o = useOpening(cells[at]?.acts, roster);
  return (
    <>
      <tr>
        {cells.map((c, i) => (
          <td key={i} className={`${head[i]?.n ? 'n' : ''}${c.tone === 'bad' ? ' bad' : ''}`}>
            {c.href ? (
              <a href={c.href}>{c.text}</a>
            ) : c.strong ? (
              <b>{c.text}</b>
            ) : (
              c.text
            )}
            {i === at ? <span className="scn-acts">{o.acts}</span> : c.acts?.map((x) => (x.kind === 'pill' ? <Fragment key={x.text}> <Pill text={x.text} tone={x.tone} /></Fragment> : null))}
            {c.small ? <small>{c.small}</small> : null}
          </td>
        ))}
      </tr>
      {o.under ? (
        <tr className="under">
          <td colSpan={head.length}>{o.under}</td>
        </tr>
      ) : null}
    </>
  );
}

const TablePart = ({ p, roster }: { readonly p: P<'table'>; readonly roster: Roster }) => (
  <div className="scn-scroll">
    <table className={p.head.length > 3 ? 'wide' : undefined}>
      <thead>
        <tr>
          {p.head.map((h, i) => (
            <th key={i} scope="col" className={h.n ? 'n' : undefined} {...(h.text ? {} : { 'aria-label': i ? 'Change' : 'What' })}>
              {h.text}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {p.rows.map((cells, i) => (
          <TableRow key={cells[0]?.text || i} cells={cells} head={p.head} roster={roster} />
        ))}
      </tbody>
    </table>
  </div>
);

function PartView({ p, roster }: { readonly p: Part; readonly roster: Roster }) {
  switch (p.kind) {
    case 'row': return <RowPart p={p} roster={roster} />;
    case 'wave': return <WavePart p={p} roster={roster} />;
    case 'table': return <TablePart p={p} roster={roster} />;
    case 'bar': return <Bar p={p} />;
    case 'days': return <Days p={p} />;
    case 'stack': return <Stack p={p} />;
    case 'strip': return <Strip p={p} />;
    case 'strip-legend': return <StripLegend />;
    case 'meter': return <Meter p={p} />;
    case 'words': return <p className={`scn-words${p.quiet ? ' scn-quiet' : ''}`}>{p.text}</p>;
    case 'racks': return <Racks p={p} />;
    case 'boxes': return <Boxes p={p} />;
    case 'room-day': return <RoomDay p={p} />;
    case 'plan': return <PlanPart f={p.facts} />;
    case 'computers': return <Computers p={p} />;
  }
}

/** What tells two parts of a section apart, so an open form stays with its own row when the page is read again. */
const keyOf = (p: Part, i: number): string => `${p.kind}:${'title' in p ? p.title : 'label' in p ? p.label : i}`;

export function SectionView({ s, roster }: { readonly s: Section; readonly roster: Roster }) {
  const o = useOpening(s.acts, roster);
  return (
    <section className="scn-sec" id={s.id} {...(s.title ? { 'aria-labelledby': `h-${s.id}` } : {})}>
      {s.title ? (
        <div className="scn-h">
          <h2 id={`h-${s.id}`}>{s.title}</h2>
          {o.acts ? <div className="scn-acts">{o.acts}</div> : null}
        </div>
      ) : null}
      {s.says ? <p className="scn-lead">{s.says}</p> : null}
      {o.under}
      {s.parts.map((p, i) => (
        <PartView key={keyOf(p, i)} p={p} roster={roster} />
      ))}
    </section>
  );
}
