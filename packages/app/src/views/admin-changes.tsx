/**
 * The Changes room (VAN-5048 point 4): what people did across the hub, as
 * sentences by day, beside what machines did, one line per source and hour.
 * Filters by who, kind of act, workspace, and day go to the address, so a
 * filtered view is a link. An act with an inverse has Undo, which says what
 * it puts back before it runs.
 */
import type { ReactNode } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { Act, ChangesFilter, Day, Fold, Opt } from '../../../hub/src/web/changes-shape.ts';
import { PageHeader } from '../kit/marks.tsx';
import { CallButton } from '../kit/settings.tsx';
import { Time } from '../kit/time.tsx';
import { navigate } from '../lib/router.ts';

type Changes = ViewOf<'admin-changes'>;

const hrefOf = (f: ChangesFilter): string => {
  const q = new URLSearchParams(Object.entries(f).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1] !== ''));
  const s = q.toString();
  return `/admin/changes${s ? `?${s}` : ''}`;
};

function Pick({ name, label, all, opts, f }: { readonly name: keyof ChangesFilter; readonly label: string; readonly all: string; readonly opts: readonly Opt[]; readonly f: ChangesFilter }) {
  return (
    <label className="cg-pick">
      <span>{label}</span>
      <select className="field" value={f[name] ?? ''} onChange={(e) => navigate(hrefOf({ ...f, [name]: e.target.value }))}>
        <option value="">{all}</option>
        {opts.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function Filters({ m }: { readonly m: Changes }) {
  const f = m.filter;
  const on = Object.values(f).some(Boolean);
  return (
    <div className="cg-filters" role="search" aria-label="Filter the changes">
      <Pick name="who" label="Who" all="Everyone" opts={m.options.who} f={f} />
      <Pick name="kind" label="What" all="Every kind" opts={m.options.kind} f={f} />
      <Pick name="workspace" label="Workspace" all="Every workspace" opts={m.options.workspace} f={f} />
      <label className="cg-pick">
        <span>Day</span>
        <input className="field" type="date" value={f.day ?? ''} onChange={(e) => navigate(hrefOf({ ...f, day: e.target.value }))} />
      </label>
      {on ? (
        <a className="btn sm" href="/admin/changes">
          Clear
        </a>
      ) : null}
    </div>
  );
}

function ActRow({ a }: { readonly a: Act }) {
  return (
    <li>
      <Time at={a.at}>{a.clock}</Time>
      <span>
        <b>{a.who}</b> {a.verb}
        {a.target ? <> {a.target}</> : null}
        {a.via ? <small> through {a.via}</small> : null}
      </span>
      {a.undo ? (
        <span className="cg-undo" title={a.undo.puts}>
          <CallButton label={a.undo.label} method={a.undo.method} url={a.undo.url} confirm={`${a.undo.puts}\n\n${a.undo.label}?`} />
        </span>
      ) : null}
    </li>
  );
}

function FoldRow({ x }: { readonly x: Fold }) {
  return (
    <li className={x.failed ? 'bad' : undefined}>
      <Time at={x.at}>{x.hour}</Time>
      <span>
        <b>{x.source}</b> {x.verb} {x.n === 1 ? 'once' : `${x.n} times`}
        {x.failed ? <small> {x.failed === x.n ? 'every time failed' : `${x.failed} failed`}</small> : null}
      </span>
    </li>
  );
}

function Days<T>({ days, row, none }: { readonly days: readonly Day<T>[]; readonly row: (r: T, i: number) => ReactNode; readonly none: string }) {
  if (!days.length) return <p className="cg-none">{none}</p>;
  return (
    <>
      {days.map((d) => (
        <div key={d.day} className="cg-day">
          <h3>{d.label}</h3>
          <ul className="cg-list">{d.rows.map(row)}</ul>
        </div>
      ))}
    </>
  );
}

export function AdminChanges({ view: m }: { readonly view: Changes }) {
  const n = m.people.reduce((s, d) => s + d.rows.length, 0);
  return (
    <div className="adm cg">
      <PageHeader tile={{ form: 'icon', icon: 'clock' }} title="Changes" sub={['What people did across the hub, and apart from it what machines did. An act with an inverse can be undone.']} />
      <Filters m={m} />
      <div className="cg-cols">
        <section aria-labelledby="cg-people">
          <h2 id="cg-people">By people</h2>
          <p className="hb-sub">
            {m.window}: {n === 1 ? '1 act' : `${n}${m.more ? '+' : ''} acts`}.{m.more ? ' Narrow the filters to see the rest.' : ''}
          </p>
          <Days days={m.people} row={(a) => <ActRow key={a.id} a={a} />} none="No act by a person matches." />
        </section>
        <section aria-labelledby="cg-machines">
          <h2 id="cg-machines">By machines</h2>
          <p className="hb-sub">Connectors, publications, jobs, and the hub, one line per source and hour.</p>
          <Days days={m.machines} row={(x, i) => <FoldRow key={`${x.at}${x.source}${i}`} x={x} />} none="No machine act matches." />
        </section>
      </div>
    </div>
  );
}
