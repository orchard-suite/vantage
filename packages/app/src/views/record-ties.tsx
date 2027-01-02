/**
 * What a record connects to (VAN-3002, VAN-3019): the card beside its
 * title, which pictures the records on each side of it and counts the
 * rest, and the view the card opens, which names each one: the records it
 * leans on and those that cite it, what breaks it, what is excused from
 * it, and what is built on it.
 */
import { Fragment } from 'react';
import type { Place, TieRow, TiedItem, TiesCard } from '../../../hub/src/web/record-ties.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { validHref } from '../kit/link-marks.ts';
import { PageTitle } from '../kit/marks.tsx';
import { NamedIn } from '../kit/named-in.tsx';
import { Contents, Few, Standing, type Entry } from './record-frame.tsx';

/** How many dots a side of the picture holds before they say no more. */
const DOTS = 9;

/** A dot for each record it leans on, itself, and a dot for each record that cites it. */
function Picture({ leans, by, bad }: { readonly leans: number; readonly by: number; readonly bad: boolean }) {
  const ys = (n: number): number[] => {
    const shown = Math.min(n, DOTS);
    return Array.from({ length: shown }, (_, i) => 30 + (i - (shown - 1) / 2) * Math.min(11, 50 / Math.max(1, shown - 1)));
  };
  return (
    <svg viewBox="0 0 208 62" aria-hidden="true">
      {ys(leans).map((y) => (
        <Fragment key={y}>
          <path d={`M26 ${y} C 62 ${y} 62 30 92 30`} />
          <circle cx="22" cy={y} r="3.5" />
        </Fragment>
      ))}
      {ys(by).map((y) => (
        <Fragment key={y}>
          <path d={`M182 ${y} C 146 ${y} 146 30 116 30`} />
          <circle cx="186" cy={y} r="3.5" />
        </Fragment>
      ))}
      <rect className={bad ? 'bad' : undefined} x="92" y="20" width="24" height="20" rx="5" />
    </svg>
  );
}

const n = (x: number): string => x.toLocaleString('en-US');

export function Ties({ t }: { readonly t: TiesCard }) {
  return (
    <a className={t.excused ? 'rd-card five' : 'rd-card'} href={t.href} title="How it connects">
      <span className="h">
        How it connects<span>Open</span>
      </span>
      <Picture leans={t.leans} by={t.by} bad={t.breaks.count > 0} />
      <span className={t.leans ? undefined : 'no'}>
        Leans on<b>{n(t.leans)}</b>
      </span>
      <span className={t.by ? undefined : 'no'}>
        Cited by<b>{n(t.by)}</b>
      </span>
      <span className={t.built ? undefined : 'no'}>
        Built on it<b>{n(t.built)}</b>
      </span>
      <span className={t.breaks.count ? 'bad' : 'no'} {...(t.breaks.silent ? { title: 'The catalog did not answer, so the checks that fail are not known.' } : {})}>
        Breaks it<b>{t.breaks.silent && !t.breaks.count ? 'Not known' : n(t.breaks.count)}</b>
      </span>
      {t.excused ? (
        <span>
          Excused<b>{n(t.excused)}</b>
        </span>
      ) : null}
    </a>
  );
}

/** How many records a side shows before the rest fold, and how many rows a list does. */
const SIDE = 6;
const ROWS = 8;

const hid = (x: number): string => `${n(x)} more in ${x === 1 ? 'a place' : 'places'} you cannot open.`;

function Side({ title, rows, to, none, hidden }: { readonly title: string; readonly rows: readonly TieRow[]; readonly to: 'from' | 'to'; readonly none: string; readonly hidden: number }) {
  return (
    <div className={`rd-col ${to}`}>
      <h3>
        {title} {n(rows.length)}
      </h3>
      <div className="cards">
        {rows.length ? (
          <Few of={rows} first={SIDE} more={(x) => `Show ${n(x)} more`}>
            {(r) => (
              <a key={r.ref} className="rd-box" href={validHref(r.href)}>
                <i aria-hidden="true" />
                <span className="rd-key">
                  {r.ref}
                  <small>{r.note}</small>
                </span>
                {r.title}
              </a>
            )}
          </Few>
        ) : (
          <p className="rd-none">{none}</p>
        )}
      </div>
      {hidden ? <p className="rd-hid">{hid(hidden)}</p> : null}
    </div>
  );
}

const Item = ({ i }: { readonly i: TiedItem }) => (
  <a className="rd-r" href={i.href}>
    <b>
      <span className="rd-key">{i.key}</span>
      {i.title}
    </b>
    <small>{i.state}</small>
    {i.quote ? <p>{`Goes against: “${i.quote}”`}</p> : null}
  </a>
);

const Name = ({ p }: { readonly p: Place }) => (p.href ? <a href={p.href}>{p.title}</a> : <>{p.title}</>);

export function RecordTiesView({ view: m }: { readonly view: ViewOf<'record-ties'> }) {
  const ties = m.leans.length + m.by.length;
  const b = m.breaks;
  const parts: readonly (Entry & { readonly short?: string })[] = [
    { id: 'rt-records', label: 'Records', count: n(ties) },
    { id: 'rt-breaks', label: 'Breaks it', count: n(b.count), ...(b.count ? { bad: true } : {}) },
    ...(m.excused.length ? [{ id: 'rt-excused', label: 'Excused from it', short: 'Excused', count: n(m.excused.length) }] : []),
    { id: 'rt-built', label: 'Built on it', count: n(m.built) },
    ...(m.named ? [{ id: 'rt-named', label: 'Named in', count: n(m.named.in.length + (m.named.more ?? 0)) }] : []),
  ];
  return (
    <div className="rd">
      <div className="rd-page">
        <Contents
          of={parts}
          back={
            <a className="rd-back" href={m.href}>
              ‹ Back to the record
            </a>
          }
        />
        <article className="rd-view">
          <header>
            <span className="rd-key rd-id">{m.ref}</span>
            <PageTitle>{m.title}</PageTitle>
            <div className="rd-facts">
              <span className="rd-key rd-one">{m.ref}</span>
              <Standing status={m.status} label={m.statusLabel} />
              {m.day ? (
                <span>
                  Decided <b>{m.day}</b>
                </span>
              ) : null}
            </div>
            <nav className="rd-go" aria-label="Parts of this page">
              {parts.map((p) => (
                <a key={p.id} href={`#${p.id}`} className={p.bad ? 'bad' : undefined}>
                  {p.short ?? p.label} {p.count}
                </a>
              ))}
            </nav>
          </header>
          <section id="rt-records">
            <h2>Records</h2>
            <p className="rd-mute">What this record leans on, and the records that cite it.{ties ? ' Each label names the part of the citing record where the link is.' : ''}</p>
            <div className="rd-line">
              <Side title="Leans on" rows={m.leans} to="from" none="It leans on nothing." hidden={m.hidden.leans} />
              <div className={`rd-me${m.leans.length && m.by.length ? ' both' : m.leans.length ? ' from' : m.by.length ? ' to' : ''}`}>
                <span className="rd-key">{m.ref}</span>
                <small>this record</small>
              </div>
              <Side title="Cited by" rows={m.by} to="to" none="Nothing cites it yet." hidden={m.hidden.by} />
            </div>
          </section>
          <section id="rt-breaks">
            <h2>Breaks it</h2>
            {b.says ? <p className="rd-mute">{b.says}</p> : <p className="rd-none">No check fails, and no work was weighed against it.</p>}
            <Few of={b.places} first={ROWS} more={(x) => `Show ${n(x)} more ${b.place}`}>
              {(x) => {
                const rows = (
                  <>
                    <b>{x.name}</b>
                    <small className={x.high ? 'bad' : undefined}>{x.checks}</small>
                    {x.says.map((s) => (
                      <p key={s}>{s}</p>
                    ))}
                    {x.features ? <p className="rd-mute">{x.features}</p> : null}
                  </>
                );
                return x.href ? (
                  <a key={x.name} className="rd-r" href={validHref(x.href)}>
                    {rows}
                  </a>
                ) : (
                  <div key={x.name} className="rd-r">
                    {rows}
                  </div>
                );
              }}
            </Few>
            {b.work.length ? (
              <>
                <h3 className="rd-group">
                  Open work <span>{n(b.work.length)}</span>
                </h3>
                <Few of={b.work} first={ROWS} more={(x) => `Show ${n(x)} more`}>
                  {(i) => <Item key={i.key} i={i} />}
                </Few>
              </>
            ) : null}
          </section>
          {m.excused.length ? (
            <section id="rt-excused">
              <h2>Excused from it</h2>
              <p className="rd-mute">
                {m.excused.length === 1 ? 'One thing may break this rule, until a set day.' : `${n(m.excused.length)} things may break this rule, each until a set day.`}
                {b.count || b.silent ? '' : ' Nothing else breaks it.'}
              </p>
              <Few of={m.excused} first={ROWS} more={(x) => `Show ${n(x)} more`}>
                {(x, i) => (
                  <a key={i} className="rd-r" href={validHref(x.href)}>
                    <b>{x.name}</b>
                    <small>{x.ends}</small>
                    {x.reason ? <p>{x.reason}</p> : null}
                    {x.kind ? <p className="rd-mute">{x.kind}</p> : null}
                  </a>
                )}
              </Few>
            </section>
          ) : null}
          <section id="rt-built">
            <h2>Built on it</h2>
            <p className="rd-mute">Work that follows this decision, by domain and feature, and the diagrams that draw it.</p>
            {m.groups.map((g) => (
              <Fragment key={`${g.domain.title} ${g.feature?.title ?? ''}`}>
                <h3 className="rd-group">
                  <Name p={g.domain} />
                  {g.feature ? (
                    <>
                      <span aria-hidden="true">›</span>
                      <Name p={g.feature} />
                    </>
                  ) : null}
                  <span>{g.note}</span>
                </h3>
                <Few of={g.items} first={ROWS} more={(x) => `Show ${n(x)} more`}>
                  {(i) => <Item key={i.key} i={i} />}
                </Few>
              </Fragment>
            ))}
            {m.documents.length ? (
              <>
                <h3 className="rd-group">
                  Diagrams and pages <span>{n(m.documents.length)}</span>
                </h3>
                <Few of={m.documents} first={ROWS} more={(x) => `Show ${n(x)} more`}>
                  {(d) => (
                    <a key={d.href} className="rd-r" href={validHref(d.href)}>
                      <b>{d.title}</b>
                      <small>{d.note}</small>
                    </a>
                  )}
                </Few>
              </>
            ) : null}
            {m.built || m.hidden.built ? null : <p className="rd-none">No work, feature, or diagram names this record yet.</p>}
            {m.hidden.built ? <p className="rd-hid">{hid(m.hidden.built)}</p> : null}
          </section>
          {m.named ? (
            <section id="rt-named">
              <h2>Named in</h2>
              <p className="rd-mute">What says this record’s name and does not cite it.</p>
              <NamedIn list={m.named} />
            </section>
          ) : null}
        </article>
      </div>
    </div>
  );
}
