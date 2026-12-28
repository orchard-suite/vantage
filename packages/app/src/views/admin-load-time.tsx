/**
 * Where the time goes in the Health room (VAN-3107): the hours of the
 * window as bars, each a link that reads its hour, then the picked hour's
 * work as three rows of blocks (the areas, each area's work, and what is
 * inside the widest), and the picked block's numbers and statements. A
 * narrow page lists the widest work in place of the blocks.
 */
import { useState } from 'react';
import type { TimeModel } from '../../../hub/src/web/admin-load.ts';
import type { FlameWork } from '../../../hub/src/load/flame.ts';
import { Segmented } from '../kit/controls.tsx';
import { Mark, saidWork, shortWork } from './admin-load-kit.tsx';

/** How many bars keep the wide gap between them. */
const WIDE_GAP = 48;
/** How many of the widest a narrow page lists. */
const LISTED = 7;
const TONE = { ok: 'ok', few: 'few', off: 'warn', over: 'bad' } as const;

export function TimePanel({ t }: { readonly t: TimeModel }) {
  const f = t.flame;
  const works = f.areas.flatMap((a) => a.works.map((w) => ({ w, area: a.area })));
  const [picked, setPicked] = useState(f.widest);
  const cur: FlameWork | undefined = (works.find((x) => x.w.name === picked) ?? works.find((x) => x.w.name === f.widest) ?? works[0])?.w;
  const listed = [...works].sort((a, b) => b.w.share - a.w.share).slice(0, LISTED);
  const top = listed[0]?.w.share || 1;
  return (
    <div className="ld-time">
      <div className="ld-tb">
        <Segmented label="Read the time by" options={t.by.map((b) => ({ label: b.label, href: b.href, pressed: b.pressed }))} />
        <span className="sp" />
        <small>{t.note}</small>
      </div>
      <div className={`ld-hours${t.bars.length > WIDE_GAP ? ' many' : ''}`} role="group" aria-label={t.aria}>
        {t.bars.map((b) => (
          <a key={b.href} href={b.href} title={b.title} aria-label={b.title} className={b.picked ? 'sel' : undefined} {...(b.picked ? { 'aria-current': 'true' as const } : {})} style={{ height: `${b.pct}%` }}>
            {b.segs.map((s) => (
              <i key={s.area} className={`ld-a-${s.area}`} style={{ flex: s.flex }} />
            ))}
          </a>
        ))}
      </div>
      {t.ends ? (
        <div className="ld-ends">
          <span>{t.ends[0]}</span>
          <span>{t.ends[1]}</span>
        </div>
      ) : null}
      {cur ? (
        <>
          <div className="ld-fr">
            {f.areas.map((a) => (
              <div key={a.area} className={`ld-f ld-a-${a.area}`} style={{ flexGrow: a.share }} title={`${a.label}: ${a.share}%`}>
                <b>{a.label}</b>
                <small>{a.share}%</small>
              </div>
            ))}
          </div>
          <div className="ld-fr">
            {f.areas.flatMap((a) => [
              ...a.works.map((w) => (
                <button key={`${a.area}\t${w.name}`} type="button" className={`ld-f l2 ld-a-${a.area}${w === cur ? ' sel' : ''}`} style={{ flexGrow: w.share }} title={`${saidWork(w.name)}: ${w.share}%`} aria-pressed={w === cur} onClick={() => setPicked(w.name)}>
                  <b>{shortWork(w.name)}</b>
                  <small>{w.share}%</small>
                </button>
              )),
              ...(a.more
                ? [
                    <div key={`${a.area}\tmore`} className={`ld-f l2 rest ld-a-${a.area}`} style={{ flexGrow: a.more.share }} title={`${a.more.n} more: ${a.more.share}%`}>
                      <b>{a.more.n} more</b>
                      <small>{a.more.share}%</small>
                    </div>,
                  ]
                : []),
            ])}
          </div>
          <div className="ld-fr">
            {f.areas.flatMap((a) => [
              ...a.works.flatMap((w) => {
                const rest = Number((w.share - w.inside.reduce((s, x) => s + x.share, 0)).toFixed(1));
                return [
                  ...w.inside.map((x, i) => (
                    <div key={`${a.area}\t${w.name}\t${i}`} className={`ld-f l3 ld-a-${a.area}`} style={{ flexGrow: x.share }} title={`${x.label}: ${x.share}%`}>
                      <b>{x.label}</b>
                      <small>{x.share}%</small>
                    </div>
                  )),
                  ...(rest > 0 ? [<div key={`${a.area}\t${w.name}\trest`} className="ld-f l3 none" style={{ flexGrow: rest }} />] : []),
                ];
              }),
              ...(a.more ? [<div key={`${a.area}\tmore`} className="ld-f l3 none" style={{ flexGrow: a.more.share }} />] : []),
            ])}
          </div>
          <div className="ld-fls">
            {listed.map(({ w, area }) => (
              <button key={`${area}\t${w.name}`} type="button" className={`ld-fl${w === cur ? ' sel' : ''}`} aria-pressed={w === cur} onClick={() => setPicked(w.name)}>
                <span className="ld-mono">{shortWork(w.name)}</span>
                <i className={`ld-a-${area}`} style={{ width: `${Math.round((w.share / top) * 100)}%` }} />
                <b>{w.share}%</b>
              </button>
            ))}
          </div>
          <div className="ld-det" aria-live="polite">
            <div>
              <h3>
                <Mark tone={TONE[cur.state]} />
                <span className="ld-mono">{saidWork(cur.name)}</span>
              </h3>
              <div className="ld-kv">
                {cur.figures.map((x, i) => (
                  <div key={i} className={x.over ? 'over' : undefined}>
                    <b>{x.big}</b>
                    <small>{x.small}</small>
                  </div>
                ))}
              </div>
            </div>
            <div className="ld-stm">
              <div>
                <span>{f.by === 'hub' ? 'Its parts' : 'Its statements'}</span>
                <span>Calls</span>
                <span>Time</span>
                <span>Rows</span>
              </div>
              {cur.lines.map((l, i) => (
                <div key={i}>
                  <code title={l.what}>{l.what}</code>
                  <span>{l.calls}</span>
                  <span>{l.time}</span>
                  <span>{l.rows}</span>
                </div>
              ))}
            </div>
          </div>
        </>
      ) : (
        <p className="ld-none">Nothing was counted in this {f.span > 1 ? 'day' : 'hour'}.</p>
      )}
    </div>
  );
}
