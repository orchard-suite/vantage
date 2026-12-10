/**
 * The Health room in the admin console (VAN-5048, VAN-3107): the hub's
 * parts (admin-health.tsx), then its time each hour by area, the fullest
 * hour, Needs a look ranked worst first (the first few open, the rest
 * folded), the budgets that warn and refuse (saved together), and every
 * list, each a fold. The hub's model holds every number and word; this
 * draws it.
 */
import { useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { LoadBlock, LoadCell, LoadFold } from '../../../hub/src/web/admin-load-lists.ts';
import type { BudgetLine } from '../../../hub/src/web/admin-load.ts';
import { PageHeader } from '../kit/marks.tsx';
import { Segmented } from '../kit/controls.tsx';
import { CallButton, useCall } from '../kit/settings.tsx';
import { cols } from '../kit/admin.tsx';
import { HealthParts } from './admin-health.tsx';

type Load = ViewOf<'admin-health'>;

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
  if ('over' in c) return <span className="st-over">{c.over}</span>;
  return (
    <span className="ld-split" aria-hidden="true">
      {c.split.map((p) => (
        <i key={p.part} className={`ld-p-${p.part}`} style={{ width: `${p.pct}%` }} />
      ))}
    </span>
  );
}

function Block({ b }: { readonly b: LoadBlock }) {
  if ('h3' in b) return <h3 className="ld-h3">{b.h3}</h3>;
  if ('note' in b) return <p className="st-note ld-none">{b.note}</p>;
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
  if ('key' in b)
    return (
      <p className="ld-key">
        {b.key.map((k) => (
          <span key={k.part}>
            <i className={`ld-p-${k.part}`} />
            {k.label}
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
  if (!t.rows.length) return t.none ? <p className="st-note ld-none">{t.none}</p> : null;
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

const Fold = ({ f }: { readonly f: LoadFold }) => (
  <details className="st-sec ld-fold" id={f.id} open={f.open}>
    <summary className="st-h">
      <h2>{f.title}</h2>
      <span className="n">{f.n}</span>
      <p>{f.about}</p>
    </summary>
    <div className="ld-in">
      {f.blocks.map((b, i) => (
        <Block key={i} b={b} />
      ))}
    </div>
  </details>
);

function Bars({ m }: { readonly m: Load }) {
  const v = m.bars;
  return (
    <div className="st-panel">
      <h3>
        Hub time each hour<small>{v.byDay ? 'Each bar is a day' : 'Each bar is an hour'}; time spent answering and working, added up across every pod</small>
      </h3>
      <div className="ld-bars" role="img" aria-label={v.aria}>
        {v.cols.map((c, i) => (
          <div key={i} title={c.title}>
            {c.segs.map((s) => (
              <i key={s.area} className={`ld-a-${s.area}`} style={{ height: `${s.pct}%` }} />
            ))}
          </div>
        ))}
      </div>
      {v.ends ? (
        <div className="ld-ends">
          <span>{v.ends[0]}</span>
          <span>{v.ends[1]}</span>
        </div>
      ) : null}
      <p className="ld-key">
        {v.key.map((k) => (
          <span key={k.area}>
            <i className={`ld-a-${k.area}`} />
            {k.title} <b>{k.took}</b>
            {k.share ? (
              <>
                {' '}
                <small>{k.share}</small>
              </>
            ) : null}
          </span>
        ))}
      </p>
      {v.peak ? (
        <p className="st-note">
          <b>Fullest hour:</b> {v.peak}
        </p>
      ) : null}
    </div>
  );
}

/** A budget row as the form holds it: a new row names itself. */
type Draft = { readonly key: string; readonly name: string; readonly warn: string; readonly limit: string };
const draftOf = (kind: string, r: BudgetLine): Draft => ({ key: `${kind}:${r.name}`, name: r.name, warn: r.warn === null ? '' : String(r.warn), limit: r.limit === null ? '' : String(r.limit) });

function Budgets({ m }: { readonly m: Load }) {
  const b = m.budgets;
  const [drafts, setDrafts] = useState<Readonly<Record<string, readonly Draft[]>>>(() => Object.fromEntries(b.kinds.map((k) => [k.kind, [...k.rows.map((r) => draftOf(k.kind, r)), { key: `${k.kind}:+`, name: '', warn: '', limit: '' }]])));
  const { busy, call } = useCall();
  const set = (kind: string, key: string, change: Partial<Draft>): void => setDrafts((d) => ({ ...d, [kind]: (d[kind] ?? []).map((x) => (x.key === key ? { ...x, ...change } : x)) }));
  const save = (): void => {
    const out: Record<string, Record<string, { warn?: number; limit?: number }>> = {};
    for (const k of b.kinds) {
      out[k.kind] = {};
      for (const d of drafts[k.kind] ?? []) {
        const name = d.name.trim();
        if (!name || (d.warn === '' && d.limit === '')) continue;
        out[k.kind]![name] = { ...(d.warn !== '' ? { warn: Number(d.warn) } : {}), ...(d.limit !== '' ? { limit: Number(d.limit) } : {}) };
      }
    }
    void call('PUT', '/api/v1/admin/load/budgets', out);
  };
  return (
    <details className="st-sec ld-fold" id="budgets" open={b.open}>
      <summary className="st-h">
        <h2>Budgets</h2>
        <span className="n">{b.count || ''}</span>
        <p>Past its warning, a budget raises a look here. At its limit the hub refuses more until the hour turns, and says when to try again. A person in the browser is never refused. Empty both numbers to remove one.</p>
      </summary>
      <div className="ld-in">
        {b.kinds.map((k) => {
          const rows = new Map(k.rows.map((r) => [`${k.kind}:${r.name}`, r]));
          return (
            <div key={k.kind} className="ld-bk">
              <h3>
                {k.title}
                <small>{k.what}</small>
              </h3>
              <div className="st-tbl" style={cols('minmax(0,1.6fr) 140px 140px')}>
                <div className="st-tr h">
                  <span>Name</span>
                  <span>Warn at</span>
                  <span>Refuse at</span>
                </div>
                {(drafts[k.kind] ?? []).map((d) => {
                  const r = rows.get(d.key);
                  const num = (field: 'warn' | 'limit', label: string) => (
                    <input className="field" type="number" min={1} step={1} value={d[field]} placeholder="None" aria-label={r ? `${label} for ${r.name}` : label} onChange={(e) => set(k.kind, d.key, { [field]: e.target.value })} />
                  );
                  return (
                    <div key={d.key} className={`st-tr${r ? '' : ' ld-new'}`}>
                      <div className="st-td">
                        {r ? (
                          <span className="st-who">
                            <b>{r.label}</b>
                            <small>
                              {r.used}
                              {r.state ? (
                                <>
                                  {' '}
                                  <span className="st-over">{r.state}</span>
                                </>
                              ) : null}
                            </small>
                          </span>
                        ) : (
                          <input className="field" list={`ld-names-${k.kind}`} placeholder={k.placeholder} aria-label="New budget's name" value={d.name} onChange={(e) => set(k.kind, d.key, { name: e.target.value })} />
                        )}
                      </div>
                      <div className="st-td" data-l="Warn at">
                        {num('warn', 'Warn at')}
                      </div>
                      <div className="st-td" data-l="Refuse at">
                        {num('limit', 'Refuse at')}
                      </div>
                    </div>
                  );
                })}
              </div>
              <datalist id={`ld-names-${k.kind}`}>
                {k.names.map((n) => (
                  <option key={n} value={n} />
                ))}
              </datalist>
            </div>
          );
        })}
        <p>
          <button className="btn primary sm" type="button" disabled={busy} onClick={save}>
            Save the budgets
          </button>
        </p>
      </div>
    </details>
  );
}

/** How many looks show open; the rest fold under them. */
const LOOKS_OPEN = 5;

function Look({ s, rank }: { readonly s: Load['signals'][number]; readonly rank: number }) {
  return (
    <article className={`ld-sig${s.tone ? ` ${s.tone}` : ''}`}>
      <header>
        <span className="ld-rank">{rank}</span>
        <span className="ld-lvl">{s.level}</span>
        <b>{s.title}</b>
        <span className="ld-sub">{s.subject}</span>
        <span className="sp" />
        <span className="ld-val">
          {s.value}
          {s.budget ? (
            <>
              {' '}
              <small>{s.budget}</small>
            </>
          ) : null}
        </span>
      </header>
      <dl>
        <dt>What you can do</dt>
        <dd>
          <ul>
            {s.fixes.map((f, j) => (
              <li key={j}>{f}</li>
            ))}
          </ul>
        </dd>
        <dt>What we see</dt>
        <dd>{s.seen}</dd>
        <dt>Why it costs</dt>
        <dd>{s.why}</dd>
      </dl>
    </article>
  );
}

export function AdminHealth({ view: m }: { readonly view: Load }) {
  return (
    <div className="adm">
      <PageHeader
        tile={{ form: 'icon', icon: 'monitor' }}
        title="Health"
        sub={[
          'Why the hub is slow or failing, and what to do: its parts, then its time and what it holds, counted each minute.',
          <span key="c">
            {m.counted}. <CallButton label="Count now" method="POST" url="/api/v1/admin/load/census" />
          </span>,
        ]}
        actions={<Segmented label="Window" options={m.windows.map((w) => ({ label: w.label, href: `?hours=${w.hours}`, pressed: m.hours === w.hours }))} />}
      />
      <HealthParts h={m.health} />
      <h2 className="st-hsec">Load</h2>
      <p className="st-stats">
        {m.stats.map(([n, t]) => (
          <span key={t}>
            <b>{n}</b>
            {t}
          </span>
        ))}
      </p>
      <Bars m={m} />
      <section className="st-sec" aria-labelledby="h-look">
        <div className="st-h">
          <h2 id="h-look">Needs a look</h2>
          <span className="n">{m.signals.length || ''}</span>
          <p>What in this window costs the hub most, or is near a budget, ranked worst first, each with what you can do.</p>
        </div>
        <div className="ld-sigs">
          {m.signals.length ? (
            <>
              {m.signals.slice(0, LOOKS_OPEN).map((s, i) => (
                <Look key={i} s={s} rank={i + 1} />
              ))}
              {m.signals.length > LOOKS_OPEN ? (
                <details className="ld-more">
                  <summary>{m.signals.length - LOOKS_OPEN} more, each costing less</summary>
                  {m.signals.slice(LOOKS_OPEN).map((s, i) => (
                    <Look key={i} s={s} rank={i + LOOKS_OPEN + 1} />
                  ))}
                </details>
              ) : null}
            </>
          ) : (
            <p className="st-note">Nothing in this window needs a look.</p>
          )}
        </div>
      </section>
      <Budgets m={m} />
      <h2 className="st-hsec">Every list</h2>
      {m.lists.map((f) => (
        <Fold key={f.id} f={f} />
      ))}
    </div>
  );
}
