/**
 * Every check of the Health room, by family (VAN-3107): each family is a
 * fold that opens to its table of checks, a row a check with its number,
 * what it is held to, its normal, its trend, and where its time goes. A
 * row opens to every number of it and what can be done; the rows all
 * normal past the first few fold under them, and the fuller tables behind
 * the checks fold under those.
 */
import { useState, type ReactNode } from 'react';
import type { CheckRow, LoadFold } from '../../../hub/src/web/admin-load-checks.ts';
import type { LoadBlock, LoadCell } from '../../../hub/src/web/admin-load-lists.ts';
import { cols } from '../kit/admin.tsx';
import { Mark, Spark } from './admin-load-kit.tsx';

/** A fold whose inside is drawn only once it is opened. */
function Opens({ className, summary, children }: { readonly className: string; readonly summary: ReactNode; readonly children: () => ReactNode }) {
  const [seen, setSeen] = useState(false);
  return (
    <details className={className} onToggle={(e) => (e.currentTarget.open ? setSeen(true) : undefined)}>
      <summary>{summary}</summary>
      {seen ? children() : null}
    </details>
  );
}

function Cell({ c }: { readonly c: LoadCell }) {
  if (typeof c === 'string') return <>{c}</>;
  if ('name' in c)
    return (
      <span className="st-who">
        <b className="ld-mono">{c.name}</b>
        {c.sub || c.lines ? (
          <small>
            {c.sub}
            {(c.lines ?? []).map((l, i) => (
              <span key={i}>
                <br />
                {l}
              </span>
            ))}
          </small>
        ) : null}
      </span>
    );
  if ('small' in c)
    return (
      <>
        {c.text} <small>{c.small}</small>
      </>
    );
  return <span className="st-over">{c.over}</span>;
}

function Block({ b }: { readonly b: LoadBlock }) {
  if ('h3' in b) return <h3 className="ld-h3">{b.h3}</h3>;
  if ('note' in b) return <p className="st-note">{b.note}</p>;
  if ('stats' in b)
    return (
      <p className="st-stats">
        {b.stats.map(([n, t]) => (
          <span key={t}>
            <b>{n}</b>
            {t}
          </span>
        ))}
      </p>
    );
  if ('spark' in b) {
    const s = b.spark;
    return (
      <div className="ld-mem">
        <b>{s.label}</b>
        <div className="ld-spark" role="img" aria-label={s.aria}>
          {s.bars.map((x, i) => (
            <i key={i} title={x.title} style={{ height: `${x.pct}%` }} />
          ))}
        </div>
        <small>{s.small}</small>
      </div>
    );
  }
  const t = b.table;
  if (!t.rows.length) return t.none ? <p className="st-note">{t.none}</p> : null;
  return (
    <div className="ld-scroll">
      <div className="st-tbl ld-tbl" style={cols(t.cols)}>
        <div className="st-tr h">
          {t.head.map((h, i) => (
            <span key={i}>{h}</span>
          ))}
        </div>
        {t.rows.map((r, i) => (
          <div key={i} className="st-tr">
            {r.map((c, j) => (
              <div key={j} className="st-td" {...(j ? { 'data-l': t.head[j] ?? '' } : {})}>
                <Cell c={c} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

type Head = NonNullable<LoadFold['table']>['head'];

/** What a row opens to: each number of the check beside what it is held to and its normal, then what is seen and what can be done. */
function RowOpen({ r, head }: { readonly r: CheckRow; readonly head: Head }) {
  const o = r.open;
  const facts = [r.sub ?? '', r.calls ? `${head.calls}: ${r.calls}` : '', o.split ? `Where its time goes: ${o.split}` : ''].filter(Boolean);
  return (
    <div className="ld-open">
      <div className="ld-ms">
        <span />
        <span className="h">Number</span>
        <span className="h">Now</span>
        <span className="h">Budget</span>
        <span className="h">Its normal</span>
        {o.measures.flatMap((x, i) => [
          <i key={`${i}m`} className={`ld-c ${x.tone}`} />,
          <span key={`${i}l`}>{x.label}</span>,
          <span key={`${i}n`}>{x.now}</span>,
          <span key={`${i}h`}>{x.held}</span>,
          <span key={`${i}r`}>{x.normal}</span>,
        ])}
      </div>
      {facts.length ? <div>{facts.join('. ')}.</div> : null}
      {o.seen ? (
        <dl>
          <dt>What we see</dt>
          <dd>{o.seen}</dd>
          <dt>Why it costs</dt>
          <dd>{o.why}</dd>
          <dt>What you can do</dt>
          <dd>
            <ul>
              {(o.fixes ?? []).map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ul>
          </dd>
        </dl>
      ) : null}
    </div>
  );
}

const Row = ({ r, head }: { readonly r: CheckRow; readonly head: Head }) => (
  <Opens
    className={`ld-row ${r.tone}`}
    summary={
      <div className="ld-tr">
        <Mark tone={r.tone} />
        <b className="ld-mono ld-nm" title={r.sub ? `${r.name} (${r.sub})` : r.name}>
          {r.name}
        </b>
        <span className="num" data-l={head.now}>
          {r.now}
          {r.nowOf ? <small>{r.nowOf}</small> : null}
        </span>
        <span data-l="Budget">{r.held}</span>
        <span data-l="Its normal">{r.normal}</span>
        <span className="sp7" data-l="7 days">
          <Spark values={r.spark} tone={r.tone} />
        </span>
        <span className="chg" data-l="Change">
          {r.change}
        </span>
        <span data-l={head.calls}>{r.calls}</span>
        <span data-l={head.extra} className={r.extraTone}>
          {r.extra}
        </span>
        <span data-l="Where its time goes">
          {r.split ? (
            <span className="ld-split" role="img" aria-label={`Database ${r.split[0]}%, the hub's own code ${r.split[1]}%, the rest ${r.split[2]}%`}>
              <i className="ld-s-db" style={{ width: `${r.split[0]}%` }} />
              <i className="ld-s-own" style={{ width: `${r.split[1]}%` }} />
              <i className="ld-s-x" style={{ width: `${r.split[2]}%` }} />
            </span>
          ) : null}
        </span>
      </div>
    }
  >
    {() => <RowOpen r={r} head={head} />}
  </Opens>
);

/** Whether a fold's rows show where their time goes, so the key under it says what the colors are. */
export const hasSplit = (f: LoadFold): boolean => f.table?.rows.some((r) => r.split) === true;

export const SplitKey = () => (
  <p className="ld-key">
    <span>
      <i className="ld-s-db" />
      Database
    </span>
    <span>
      <i className="ld-s-own" />
      The hub's own
    </span>
    <span>
      <i className="ld-s-x" />
      Files, drawing, calls out
    </span>
  </p>
);

/** One family: its line, and under it its checks, whatever the room adds for it, and the fuller tables. */
export function Fold({ f, open, onToggle, children }: { readonly f: LoadFold; readonly open: boolean; readonly onToggle: (open: boolean) => void; readonly children?: ReactNode }) {
  const t = f.table;
  return (
    <details className="ld-fold" id={f.id} open={open} onToggle={(e) => onToggle(e.currentTarget.open)}>
      <summary title={f.about}>
        <div className="ld-fh">
          {f.tone ? <Mark tone={f.tone} /> : null}
          <b>{f.title}</b>
          <small>{f.n}</small>
          <em>{f.says}</em>
        </div>
      </summary>
      {t ? (
        t.rows.length ? (
          <>
            <div className="ld-th">
              <span />
              <span>{t.head.name}</span>
              <span>{t.head.now}</span>
              <span>Budget</span>
              <span>Its normal</span>
              <span>7 days</span>
              <span>Change</span>
              <span>{t.head.calls}</span>
              <span>{t.head.extra}</span>
              <span>{hasSplit(f) ? 'Where its time goes' : ''}</span>
            </div>
            {t.rows.map((r, i) => (
              <Row key={i} r={r} head={t.head} />
            ))}
            {t.more.length ? (
              <Opens
                className="ld-rest"
                summary={
                  <div className="ld-mr">
                    <Mark tone="ok" />
                    {t.moreSays}
                  </div>
                }
              >
                {() => t.more.map((r, i) => <Row key={i} r={r} head={t.head} />)}
              </Opens>
            ) : null}
          </>
        ) : (
          <p className="ld-none">{t.none}</p>
        )
      ) : null}
      {children}
      {f.blocks.length ? (
        t ? (
          <Opens className="ld-rest" summary={<div className="ld-mr">Every number behind these checks</div>}>
            {() => (
              <div className="ld-in">
                {f.blocks.map((b, i) => (
                  <Block key={i} b={b} />
                ))}
              </div>
            )}
          </Opens>
        ) : (
          <div className="ld-in">
            {f.blocks.map((b, i) => (
              <Block key={i} b={b} />
            ))}
          </div>
        )
      ) : null}
    </details>
  );
}
