/** A panel's rows as bars beside their limits or as parts of all, each row that holds others opening to show them; and one bar split in its parts (VAN-5072). */
import { Fragment, useState, type ReactElement } from 'react';
import type { Meter, Meters, Share } from '../../../hub/src/widgets/panel/meters.ts';
import { Swatch } from './chart.tsx';
import { Tooltip, TooltipPopup, TooltipTrigger } from '../chat/ui/tooltip.tsx';

function Tipped({ tip, children }: { readonly tip: string; readonly children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipPopup side="top">{tip}</TooltipPopup>
    </Tooltip>
  );
}

function Line({ r, inner, open, toggle }: { readonly r: Meter; readonly inner?: boolean; readonly open?: boolean; readonly toggle?: () => void }) {
  const cells = (
    <>
      <span className="pn-m-name">
        {toggle ? <i className="pn-m-chev" aria-hidden="true" /> : null}
        {r.name}
      </span>
      {r.bar === undefined ? <span className="pn-m-says">{r.says}</span> : <span className="pn-m-bar"><i className={r.hatch ? 'pn-hatch' : undefined} style={{ width: `${r.bar}%` }} /></span>}
      <span className="pn-m-n">{r.text}</span>
      <span className="pn-m-by">{r.beside}</span>
    </>
  );
  const look = `pn-m-row${inner ? ' inner' : ''}`;
  return (
    <Tipped tip={r.tip}>
      {toggle ? (
        <button type="button" className={look} aria-expanded={open === true} onClick={toggle}>
          {cells}
        </button>
      ) : (
        <div className={look}>{cells}</div>
      )}
    </Tipped>
  );
}

export function MeterRows({ m }: { readonly m: Meters }) {
  const [open, setOpen] = useState<readonly string[]>([]);
  const limited = m.head[1] !== '';
  return (
    <div className={`pn-m${limited ? ' limited' : ''}`}>
      <div className="pn-m-row head">
        {m.head.map((h, i) => (
          <span key={i} className={i === 3 ? 'pn-m-by' : i === 2 ? 'pn-m-n' : undefined}>
            {h}
          </span>
        ))}
      </div>
      {m.rows.map((r) => {
        const on = open.includes(r.key);
        return (
          <Fragment key={r.key}>
            <Line r={r} open={on} {...(r.rows ? { toggle: () => setOpen(on ? open.filter((k) => k !== r.key) : [...open, r.key]) } : {})} />
            {on ? r.rows?.map((x) => <Line key={x.key} r={x} inner />) : null}
          </Fragment>
        );
      })}
      {m.total ? (
        <div className="pn-m-row total">
          <span>{m.total.name}</span>
          <span />
          <span className="pn-m-n">{m.total.text}</span>
          <span className="pn-m-by" />
        </div>
      ) : null}
    </div>
  );
}

export function ShareBar({ s }: { readonly s: Share }) {
  return (
    <div className="pn-share">
      <div className="pn-share-bar">
        {s.parts.map((p) =>
          p.part > 0 ? (
            <Tipped key={p.name} tip={`${p.name}: ${p.text}, ${p.part}%`}>
              <i className={p.hatch ? 'pn-hatch' : undefined} style={{ flexGrow: p.part, ...(p.hatch ? { color: p.paint } : { background: p.paint }) }} />
            </Tipped>
          ) : null,
        )}
      </div>
      <ul>
        {s.parts.map((p) => (
          <li key={p.name}>
            <Swatch paint={p.paint} hatch={p.hatch} light={p.light} />
            {p.name} <b>{p.text}</b>, {p.part}%
          </li>
        ))}
      </ul>
    </div>
  );
}
