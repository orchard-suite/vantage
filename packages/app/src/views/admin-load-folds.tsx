/**
 * Every check of the Health room, by family (VAN-3107): each family is a
 * fold that opens to its table of checks, a row a check with its numbers,
 * each on a bar in its own color, its trend, and where its time goes. A
 * row opens to every number of it and what can be done; the rows with
 * nothing wrong past the first few fold under them, and the fuller tables behind
 * the checks fold under those.
 */
import { Fragment, useState, type ReactNode } from 'react';
import type { CheckRow, LoadFold, Meter } from '../../../hub/src/web/admin-load-checks.ts';
import type { LoadBlock, LoadCell } from '../../../hub/src/web/admin-load-lists.ts';
import { cols } from '../kit/admin.tsx';
import { Bar, Mark, Spark, markOf } from './admin-load-kit.tsx';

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

function Note({ m }: { readonly m: Meter }) {
  const n = m.note;
  if (!n) return null;
  return (
    <div className={`ld-note ${m.tone}`}>
      <p>
        {n.why ? <b>{n.seen}</b> : n.seen} {n.why}
      </p>
      {n.fixes?.length ? (
        <ul>
          {n.fixes.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** What a row opens to: each number of the check on its bar, with what it is held to, its normal, how it stands, and what can be done right under one that is wrong. */
function RowOpen({ r, head }: { readonly r: CheckRow; readonly head: Head }) {
  const o = r.open;
  const facts = [r.sub ?? '', r.calls && head.calls ? `${head.calls}: ${r.calls}` : '', o.split ? `Where its time goes: ${o.split}` : ''].filter(Boolean);
  return (
    <div className="ld-open">
      <div>
        <div className="ld-mr1 h">
          <span>Number</span>
          <span />
          <span>Now</span>
          <span>Held to</span>
          <span>Its normal</span>
          <span />
        </div>
        {o.measures.map((m, i) => (
          <Fragment key={i}>
            <div className={`ld-mr1 ${m.tone}`}>
              <b>{m.label}</b>
              <span className="ld-mb">
                <Bar m={m} />
              </span>
              <span className="now">{m.now}</span>
              <span className="held">{m.bar?.budget ? `budget ${m.held}` : m.held ? `none, flags past ${m.held}` : 'none'}</span>
              <span className="nrm">{m.normal}</span>
              <span className="says">{m.says ? `${markOf(m.tone)} ${m.says}` : ''}</span>
            </div>
            <Note m={m} />
          </Fragment>
        ))}
      </div>
      {facts.length ? <div>{facts.join('. ')}.</div> : null}
    </div>
  );
}

const Row = ({ r, head }: { readonly r: CheckRow; readonly head: Head }) => (
  <Opens
    className="ld-row"
    summary={
      <div className="ld-tr">
        <Mark tone={r.tone} />
        <div className="ld-nm" title={r.sub ? `${r.name} (${r.sub})` : r.name}>
          <b className="ld-mono">{r.name}</b>
          {r.says.map((x) => (
            <small key={x.tone} className={x.tone}>
              {x.text}
            </small>
          ))}
        </div>
        {r.cells.map((m, i) => (
          <div key={i} className={`ld-cell ${m?.tone ?? 'none'}`} data-l={m?.of ?? head.columns[i]}>
            {m ? (
              <>
                {m.of ? <small className="of">{m.of}</small> : null}
                <div className="ld-v">
                  <b>{m.now}</b>
                  {m.bar?.budget ? <small>of {m.held}</small> : null}
                  {m.times ? <em>{m.times}</em> : null}
                </div>
                <Bar m={m} />
              </>
            ) : null}
          </div>
        ))}
        <div className="ld-tn">
          {r.spark.length > 1 ? <Spark values={r.spark} tone={r.sparkTone} /> : null}
          <small>{r.change}</small>
        </div>
        <span className="ld-n">{r.calls}</span>
        <span className="ld-pt">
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
const hasSplit = (f: LoadFold): boolean => f.table?.rows.some((r) => r.split) === true;

/** What the lines and colors of an open fold mean. */
const Key = ({ split }: { readonly split: boolean }) => (
  <p className="ld-key">
    <span>
      <i className="ld-k-l" />
      Budget
    </span>
    <span>
      <i className="ld-k-l own" />
      No budget: where it leaves its normal
    </span>
    <span>
      <i className="ld-k-n" />
      Its normal range
    </span>
    <span>
      <i className="ld-k-ok" />
      Under
    </span>
    <span>
      <i className="ld-k-bad" />
      Over
    </span>
    <span>
      <i className="ld-k-warn" />
      Outside its normal
    </span>
    <span>
      <i className="ld-k-few" />
      Too few calls to judge
    </span>
    {split ? (
      <>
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
      </>
    ) : null}
  </p>
);

/** One family: its line, and under it its checks, whatever the room adds for it, and the fuller tables. */
export function Fold({ f, open, onToggle, children }: { readonly f: LoadFold; readonly open: boolean; readonly onToggle: (open: boolean) => void; readonly children?: ReactNode }) {
  const t = f.table;
  return (
    <details className="ld-fold" id={f.id} open={open} data-c={t?.head.columns.length} onToggle={(e) => onToggle(e.currentTarget.open)}>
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
              {t.head.columns.map((h) => (
                <span key={h}>{h}</span>
              ))}
              <span>{t.head.trend}</span>
              <span className="ld-n">{t.head.calls}</span>
              <span className="ld-pt">{hasSplit(f) ? 'Where its time goes' : ''}</span>
            </div>
            {t.rows.map((r, i) => (
              <Row key={i} r={r} head={t.head} />
            ))}
            {t.more.length ? (
              <Opens
                className="ld-rest"
                summary={
                  <div className="ld-mr">
                    <Mark tone={t.moreTone} />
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
      {t?.rows.length ? <Key split={hasSplit(f)} /> : null}
    </details>
  );
}
