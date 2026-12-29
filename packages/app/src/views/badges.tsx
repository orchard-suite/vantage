/**
 * Every badge there is, and how far the reader is on each (VAN-5102): the
 * second tab of their own page, for them alone. It opens with three firsts
 * to try, then the badges by the part of the guide that teaches them, then
 * the firsts, set by set. Each one says what to do and where to begin.
 */
import { useState } from 'react';
import type { BadgeRow, FirstRow, FirstsOf } from '../../../hub/src/badges/progress.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { BadgeArt, Pin } from '../kit/badge.tsx';
import { Chips, PrestigeCard, StartButton, useLooked } from '../kit/badge-parts.tsx';
import { PART_KEY } from '../kit/badge-shapes.ts';
import { Icon } from '../kit/icon.tsx';
import { PageTitle } from '../kit/marks.tsx';
import { ViewTabs } from '../kit/view-tabs.tsx';
import { Head } from './person.tsx';

type Show = 'all' | 'close' | 'none' | 'got' | 'open';
const SHOWS = [
  ['all', 'All'],
  ['close', 'Close to landing'],
  ['none', 'Not started'],
  ['got', 'Earned'],
  ['open', 'First is still open'],
] as const;

/** Half of the way there, or more. */
const CLOSE = 0.5;
const n = (x: number): string => x.toLocaleString('en-US');
const held = (r: BadgeRow): boolean => r.art.level > 0 || r.art.stars > 0;

const FITS: Readonly<Record<Show, (r: BadgeRow) => boolean>> = {
  all: () => true,
  close: (r) => !!r.next && r.next.count / r.next.need >= CLOSE,
  none: (r) => !held(r) && !r.next?.count,
  got: held,
  open: (r) => r.open === true,
};
const FITS_FIRST: Readonly<Record<Show, (f: FirstRow) => boolean>> = { all: () => true, close: () => false, none: (f) => !f.art.level, got: (f) => f.art.level > 0, open: () => false };

const New = () => <em className="ab-new">New</em>;

function Levels({ r }: { readonly r: BadgeRow }) {
  if (r.surprise) return null;
  if (!r.levels.length) return <span className={held(r) ? 'ab-k got' : 'ab-k'}>{held(r) ? 'Earned' : 'Once'}</span>;
  return (
    <>
      {r.levels.map((l) => (
        <span key={l.need} className={l.got ? 'ab-k got' : 'ab-k'}>
          {n(l.need)}
        </span>
      ))}
    </>
  );
}

function Row({ r, people }: { readonly r: BadgeRow; readonly people: number }) {
  const [offer, setOffer] = useState(false);
  return (
    <li className="ab-r" id={`badge-${r.art.id}`}>
      <BadgeArt art={r.art} size={46} mark={r.mark} rare={r.rare} />
      <div className="ab-what">
        <b>
          {r.art.name} {r.fresh ? <New /> : null}
        </b>
        <span>{r.does}</span>
        {r.next ? (
          <span className="ab-next">
            <progress max={r.next.need} value={r.next.count} aria-label={`${r.art.name}: ${n(r.next.count)} of ${n(r.next.need)} ${r.next.to}`} />
            {n(r.next.count)} of {n(r.next.need)} {r.next.to}
          </span>
        ) : null}
        {r.start ? <StartButton start={r.start} className="pf-link" /> : null}
        {r.prestige && !offer ? (
          <button type="button" className="btn sm" onClick={() => setOffer(true)}>
            Prestige
          </button>
        ) : null}
      </div>
      <span className="ab-levels">
        <Levels r={r} />
      </span>
      <span className="ab-n">{r.open ? 'Nobody yet' : people < 100 ? `${r.holders} of ${people}` : `${share(r.holders, people)}%`}</span>
      {r.prestige && offer ? <PrestigeCard art={r.art} mark={r.mark} offer={r.prestige} onStay={() => setOffer(false)} /> : null}
    </li>
  );
}
const share = (holders: number, people: number): string => (holders && (100 * holders) / people < 1 ? '<1' : String(Math.round((100 * holders) / people)));

/** One set of firsts: a wall of pins, and what the one pressed is for. */
function FirstSet({ s, show }: { readonly s: FirstsOf; readonly show: Show }) {
  const [at, setAt] = useState<string | null>(null);
  const list = s.firsts.filter(FITS_FIRST[show]);
  const open = list.find((f) => f.art.id === at);
  if (!list.length) return null;
  return (
    <div className="ab-set">
      <p>
        <b>{s.set}</b>
        <span>
          {s.got} of {s.firsts.length}
        </span>
      </p>
      <div className="ab-pins">
        {list.map((f) => (
          <button key={f.art.id} type="button" aria-expanded={f.art.id === at} onClick={() => setAt(f.art.id === at ? null : f.art.id)}>
            <Pin art={f.art} size={40} />
            <span>
              {f.art.name} {f.fresh ? <New /> : null}
            </span>
          </button>
        ))}
      </div>
      {open ? (
        <div className="ab-open" role="status">
          <Pin art={open.art} size={40} />
          <div>
            <b>{open.art.name}</b>
            <span>{open.does}</span>
          </div>
          {open.art.level ? <span className="ab-k got">Earned</span> : <StartButton start={open.start} />}
        </div>
      ) : null}
    </div>
  );
}

export function BadgesView({ view: m }: { readonly view: ViewOf<'badges'> }) {
  const all = m.all;
  const [show, setShow] = useState<Show>('all');
  // The parts a person opened; a filter opens each part it finds something in.
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  useLooked(m.readAt);
  const toggle = (part: string): void =>
    setOpen((o) => {
      const next = new Set(o);
      if (!next.delete(part)) next.add(part);
      return next;
    });
  const parts = all.parts.map((p) => ({ ...p, rows: p.rows.filter(FITS[show]) })).filter((p) => p.rows.length);
  const firsts = all.firsts.filter((s) => s.firsts.some(FITS_FIRST[show]));
  return (
    <div className="prof">
      <div className="ab-tabs">
        <ViewTabs label={m.name} tabs={m.tabs} />
        <span className="pf-only">
          <span>
            <Icon name="eyeoff" size={14} />
            Only you see your progress
          </span>
        </span>
      </div>
      <header className="ab-head">
        <PageTitle>
          {n(all.held)} of {n(all.of)} badges
        </PageTitle>
        <p>
          {n(all.levels.held)} of {n(all.levels.of)} levels.{all.founder ? ' Founding Member sits apart, because it is given.' : ''}
        </p>
      </header>
      {all.tryNext.length ? (
        <section>
          <Head>Try next</Head>
          <ul className="ab-try">
            {all.tryNext.map((f) => (
              <li key={f.art.id}>
                <Pin art={f.art} size={40} />
                <b>{f.art.name}</b>
                <span>{f.does}</span>
                <StartButton start={f.start} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section>
        <Chips label="Show" options={SHOWS} on={show} pick={setShow} />
        <div className="ab-parts">
          {parts.map((p) => {
            const on = show !== 'all' || open.has(p.part);
            const whole = all.parts.find((x) => x.part === p.part)!.rows.length;
            return (
              <div key={p.part} className={`ab-part bd-c-${PART_KEY[p.part]}`}>
                <button type="button" aria-expanded={on} disabled={show !== 'all'} onClick={() => toggle(p.part)}>
                  <i aria-hidden="true" />
                  <b>{p.part}</b>
                  <progress max={whole} value={p.got} aria-hidden="true" />
                  <span>
                    {p.got} of {whole}
                  </span>
                  <Icon name={on ? 'chevron' : 'right'} size={12} />
                </button>
                {on ? (
                  <>
                    <p className="ab-r ab-cols" aria-hidden="true">
                      <span />
                      <span />
                      <span>Levels</span>
                      <span>People here</span>
                    </p>
                    <ul>
                      {p.rows.map((r) => (
                        <Row key={r.art.id} r={r} people={all.people} />
                      ))}
                    </ul>
                  </>
                ) : null}
              </div>
            );
          })}
          {!parts.length && !firsts.length ? <p className="pf-none">None of them now.</p> : null}
        </div>
      </section>
      {firsts.length ? (
        <section id="firsts">
          <Head
            aside={
              <span className="pf-n">
                {n(all.firsts.reduce((x, s) => x + s.got, 0))} of {n(all.firsts.reduce((x, s) => x + s.firsts.length, 0))}
              </span>
            }
          >
            Firsts
          </Head>
          {firsts.map((s) => (
            <FirstSet key={s.set} s={s} show={show} />
          ))}
        </section>
      ) : null}
    </div>
  );
}
