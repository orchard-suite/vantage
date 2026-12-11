/**
 * Today (VAN-5044 point 1): home as a short written brief of the reader's
 * day. A sentence whose numbers open what they count; the asks that free
 * the most, each with the acts that need nothing pressed in place; their
 * day so far, told in chapters (VAN-5052, `today-day.tsx`); a bar
 * of questions for Sprout built from the page's numbers; the programs the
 * reader stewards, each a sentence with its health and its split of work;
 * the year's goals against its pace; their agents since yesterday; upkeep
 * in batches; and what shipped today. Arrange this page orders and hides
 * the sections, and the reader keeps it (`today.sections`).
 */
import { useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { Act } from '../../../hub/src/web/desk-stage-model.ts';
import { actBody } from '../../../hub/src/web/desk-stage-model.ts';
import { deskHref, detailOf, lookOf } from '../../../hub/src/web/desk-model.ts';
import { SECTION_WORD, type TodaySection } from '../../../hub/src/prefs/today.ts';
import type { TodayAsk, TodayModel, TodayProgram, TodayRun } from '../../../hub/src/web/today-model.ts';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { dock } from '../frame/dock-store.ts';
import { Icon } from '../kit/icon.tsx';
import { KeyChip } from '../kit/marks.tsx';
import { Ago, DeskGlyph, WhyTokens } from './desk-marks.tsx';
import { Upkeep } from './desk.tsx';
import { ItemQuestion } from './item-question.tsx';
import { YourDay } from './today-day.tsx';

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** An act Today can press in place: one that needs no words, no values, and nothing only the item's page gives. */
const inPlace = (a: Act): boolean => !a.needsNote && !a.ticks && !a.needs?.inputs.length && !a.needs?.elsewhere.length;

/** The opening: the date, and one sentence whose numbers open what they count. */
function Brief({ m }: { readonly m: TodayModel }) {
  const day = new Date(m.at).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const { asks, shipped, behind } = m.counts;
  const parts = [
    asks ? <a key="asks" href={deskHref('needs')}>{plural(asks, 'thing waits', 'things wait')} on you</a> : <span key="asks">Nothing waits on you</span>,
    shipped ? <a key="shipped" href="#shipped">{plural(shipped, 'thing', 'things')} shipped today</a> : null,
    behind ? <a key="behind" href="#goals">{plural(behind, 'goal is', 'goals are')} behind pace</a> : null,
  ].filter((x) => x !== null);
  return (
    <header className="td-brief">
      <div className="td-top">
        <p className="td-date">{day}</p>
        <Arrange m={m} />
      </div>
      <h1 className="td-line">
        {parts.map((p, i) => (
          <span key={i}>
            {i === 0 ? null : i === parts.length - 1 ? ', and ' : ', '}
            {p}
          </span>
        ))}
        .
      </h1>
    </header>
  );
}

/** One section: its heading, a count, a line of what it holds, and a link to the page with all of it. */
function Section({ id, title, count, hint, more, children }: { readonly id: TodaySection; readonly title: string; readonly count?: number; readonly hint?: string; readonly more?: { readonly href: string; readonly text: string } | undefined; readonly children: React.ReactNode }) {
  return (
    <section className="td-sec" id={id} aria-label={title}>
      <h2 className="td-sh">
        <span className="td-sn">{title}</span>
        {count !== undefined ? <span className="td-sc">{count}</span> : null}
        {hint ? <span className="td-ss">{hint}</span> : null}
        {more ? (
          <a className="td-more" href={more.href}>
            {more.text}
            <Icon name="right" size={12} />
          </a>
        ) : null}
      </h2>
      {children}
    </section>
  );
}

/** One ask: its mark, what it asks, its key and why it ranks here, and the acts that need nothing, pressed in place. */
function AskCard({ a }: { readonly a: TodayAsk }) {
  const { refresh, say } = useActs();
  const [busy, setBusy] = useState(false);
  const r = a.row;
  const look = lookOf(r);
  const open = deskHref('needs', r.id);
  const acts = (a.stage?.acts ?? []).filter(inPlace);
  // A question is answered in its own form, the one its card in the Inbox shows.
  const question = a.stage?.form === 'question' ? a.stage : undefined;
  const press = (act: Act): void => {
    setBusy(true);
    send<{ readonly state?: string; readonly message?: string }>('POST', act.api, actBody(act, '', [], 0), { 'idempotency-key': crypto.randomUUID() })
      .then((j) => {
        if (j?.state === 'failed') throw new Error(j.message || 'It did not go through.');
        say(`${r.key}: ${act.outcome ? act.outcome.after : `${act.label}, done.`}`);
        return refresh();
      })
      .catch((e: Error) => {
        setBusy(false);
        say(e.message || 'That did not work.');
      });
  };
  return (
    <li className="td-ask" data-row={r.id}>
      <DeskGlyph g={look.glyph} tone={look.tone} />
      <div className="td-ab">
        <a className="td-at" href={open}>
          {r.title}
        </a>
        <span className="dq-sub">
          <KeyChip k={r.key} {...(r.keyHref ? { href: r.keyHref } : {})} />
          <span className={`dq-st t-${look.tone}`}>{look.word}</span>
          <span className="dq-d">{detailOf(r)}</span>
          <Ago at={r.at} />
        </span>
        <WhyTokens w={r.weight} />
      </div>
      <div className="td-acts" role="group" aria-label="Your answer">
        {acts.map((act) =>
          act.href ? (
            <a key={act.label} className={`btn sm${act.primary ? ' primary' : ''}`} href={act.href} target="_blank" rel="noopener" title={act.result}>
              {act.label}
              <Icon name="out" size={12} />
            </a>
          ) : (
            <button key={act.label} type="button" className={`btn sm${act.primary ? ' primary' : ''}`} disabled={busy} title={act.outcome?.before ?? act.result} onClick={() => press(act)}>
              {act.label}
            </button>
          ),
        )}
        <a className="btn sm ghost" href={open}>
          {acts.length || question ? 'Open' : 'Review'}
        </a>
      </div>
      {question ? (
        <div className="td-answer">
          <ItemQuestion
            card={question.card}
            onDone={(text) => {
              say(`${r.key}: ${text}`);
              void refresh();
            }}
          />
        </div>
      ) : null}
    </li>
  );
}

/** A program's work as one bar: not started, in progress, done, and parked. */
function Split({ s }: { readonly s: TodayProgram['split'] }) {
  const all = s['not-started'] + s['in-progress'] + s.done + s.parked;
  if (!all) return <span className="td-none">No work yet</span>;
  const parts = [
    ['done', s.done, 'done'],
    ['doing', s['in-progress'], 'in progress'],
    ['todo', s['not-started'], 'not started'],
    ['parked', s.parked, 'parked'],
  ] as const;
  return (
    <span className="td-split">
      <span className="td-bar" role="img" aria-label={parts.map(([, n, w]) => `${n} ${w}`).join(', ')}>
        {parts.map(([k, n]) => (n ? <i key={k} className={`td-${k}`} style={{ flexGrow: n }} /> : null))}
      </span>
      <span className="td-key">{parts.filter(([, n]) => n).map(([, n, w]) => `${n} ${w}`).join(' · ')}</span>
    </span>
  );
}

const GRADE: Readonly<Record<TodayProgram['grade'], string>> = { 'on track': 'ok', watch: 'warn', 'at risk': 'bad' };

/** Each program the reader stewards, as a sentence with its health and its split of work. */
function Programs({ m }: { readonly m: TodayModel }) {
  if (!m.programs.length) return null;
  return (
    <Section id="programs" title={SECTION_WORD.programs} count={m.programs.length}>
      <ul className="td-progs">
        {m.programs.map((p) => (
          <li key={p.scope}>
            <p className="td-ps">
              <a href={p.href}>{p.name}</a> is <span className={`td-grade ${GRADE[p.grade]}`}>{p.grade}</span>
              {p.why ? `: ${p.why}` : '.'}
            </p>
            <Split s={p.split} />
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** The year's goals: each a bar with a tick where its own period's pace stands; one more than 12 points under it reads behind. */
function Goals({ m }: { readonly m: TodayModel }) {
  const g = m.goals;
  if (!g.rows.length) return null;
  return (
    <Section id="goals" title={`Goals for ${g.year}`} count={g.rows.length} hint={`${plural(g.daysLeft, 'day', 'days')} left in ${g.year}; each tick is where that goal's own period stands`}>
      <GoalBars g={g} />
    </Section>
  );
}

/** Each goal as a bar against its own period's pace, the ones behind it marked; a goal with no period has no tick. */
export function GoalBars({ g }: { readonly g: TodayModel['goals'] }) {
  return (
    <ul className="td-goals">
      {g.rows.map((r) => (
        <li key={r.key} className={r.behind ? 'behind' : undefined}>
          <a href={r.href}>{r.title}</a>
          <span className="td-gbar" role="img" aria-label={`${Math.round(r.progress * 100)}% done${r.pace !== undefined ? ` against ${Math.round(r.pace * 100)}% of its period` : ', no period set'}`}>
            <i style={{ width: `${Math.round(r.progress * 100)}%` }} />
            {r.pace !== undefined ? <b style={{ left: `${Math.round(r.pace * 100)}%` }} /> : null}
          </span>
          <span className="td-gp">{`${Math.round(r.progress * 100)}%`}</span>
          {r.behind ? <span className="td-behind">Behind</span> : null}
        </li>
      ))}
    </ul>
  );
}

const RUN_WORD: Readonly<Record<TodayRun['state'], string>> = { working: 'Working', waiting: 'Waiting', stopped: 'Stopped', finished: 'Finished', failed: 'Failed' };

/** The reader's agents and jobs since yesterday; a failed run in red. */
function Agents({ m }: { readonly m: TodayModel }) {
  const a = m.agents;
  if (!a.runs.length && !a.stopped) return null;
  return (
    <Section id="agents" title={SECTION_WORD.agents} hint="Since yesterday" more={{ href: '/floor', text: 'All agents' }}>
      <ul className="td-runs">
        {a.runs.map((r) => (
          <li key={r.id} data-state={r.state}>
            <span className={`td-rs ${r.state}`}>{RUN_WORD[r.state]}</span>
            <a href={r.href}>{r.who}</a>
            <span className="td-rt">{r.text}</span>
            <Ago at={r.at} />
          </li>
        ))}
      </ul>
      {a.stopped ? (
        <p className="td-note">
          <a href={deskHref('upkeep')}>{plural(a.stopped, 'agent', 'agents')} stopped before finishing</a>, in upkeep below.
        </p>
      ) : null}
    </Section>
  );
}

/** Questions for Sprout, built from the page's own numbers. */
function AskBar({ m }: { readonly m: TodayModel }) {
  return (
    <section className="td-askbar" id="ask" aria-label={SECTION_WORD.ask}>
      <Icon name="chat" size={14} />
      {m.questions.map((q) => (
        <button key={q} type="button" className="td-q" title="Puts the question in Sprout's open conversation, for you to send." onClick={() => dock.handOver(q)}>
          {q}
        </button>
      ))}
    </section>
  );
}

/** Arrange this page: each section in order, moved up or down, shown or hidden; the reader keeps it. */
function Arrange({ m }: { readonly m: TodayModel }) {
  const { refresh, say } = useActs();
  const all = [...m.sections, ...m.hidden];
  const save = (order: readonly TodaySection[], hidden: readonly TodaySection[]): void => {
    send('PUT', '/api/v1/me/prefs', { 'today.sections': { order, hidden } })
      .then(() => refresh())
      .catch((e: Error) => say(e.message || 'That did not save.'));
  };
  const moveBy = (s: TodaySection, by: -1 | 1): void => {
    const at = all.indexOf(s);
    const next = [...all];
    const to = at + by;
    if (to < 0 || to >= next.length) return;
    [next[at], next[to]] = [next[to]!, next[at]!];
    save(next, m.hidden);
  };
  const toggle = (s: TodaySection): void => save(all, m.hidden.includes(s) ? m.hidden.filter((x) => x !== s) : [...m.hidden, s]);
  return (
    <details className="td-arrange">
      <summary>
        <Icon name="sliders" size={13} />
        Arrange this page
      </summary>
      <ol>
        {all.map((s, i) => {
          const shown = !m.hidden.includes(s);
          return (
            <li key={s} data-shown={shown}>
              <label>
                <input type="checkbox" checked={shown} onChange={() => toggle(s)} />
                {SECTION_WORD[s]}
              </label>
              <button type="button" className="ib" aria-label={`Move ${SECTION_WORD[s]} up`} disabled={i === 0} onClick={() => moveBy(s, -1)}>
                <Icon name="chevron" size={12} className="td-up" />
              </button>
              <button type="button" className="ib" aria-label={`Move ${SECTION_WORD[s]} down`} disabled={i === all.length - 1} onClick={() => moveBy(s, 1)}>
                <Icon name="chevron" size={12} />
              </button>
            </li>
          );
        })}
      </ol>
    </details>
  );
}

/** One section by its name, or nothing when it holds nothing. */
function Part({ s, m }: { readonly s: TodaySection; readonly m: TodayModel }) {
  switch (s) {
    case 'asks':
      return m.asks.length ? (
        <Section id="asks" title={SECTION_WORD.asks} count={m.counts.asks} hint="Work under way first" more={m.counts.asks > m.asks.length ? { href: deskHref('needs'), text: `All ${m.counts.asks} in the Inbox` } : undefined}>
          <ul className="td-asks">
            {m.asks.map((a) => (
              <AskCard key={a.row.id} a={a} />
            ))}
          </ul>
        </Section>
      ) : null;
    case 'day':
      return <YourDay />;
    case 'ask':
      return <AskBar m={m} />;
    case 'programs':
      return <Programs m={m} />;
    case 'goals':
      return <Goals m={m} />;
    case 'agents':
      return <Agents m={m} />;
    case 'upkeep':
      return m.upkeep.length ? (
        <Section id="upkeep" title={SECTION_WORD.upkeep} count={m.upkeep.reduce((n, b) => n + b.n, 0)} hint="In batches" more={{ href: deskHref('upkeep'), text: 'Upkeep' }}>
          <Upkeep batches={m.upkeep} here={{ tab: 'upkeep' }} head={false} />
        </Section>
      ) : null;
    case 'shipped':
      return m.shipped.length ? (
        <Section id="shipped" title={SECTION_WORD.shipped} count={m.shipped.length}>
          <ul className="td-shipped">
            {m.shipped.map((x) => (
              <li key={x.key}>
                <Icon name="check" size={13} />
                <KeyChip k={x.key} href={x.href} />
                <a href={x.href}>{x.title}</a>
              </li>
            ))}
          </ul>
        </Section>
      ) : null;
  }
}

/** The sections that sit in two columns on a wide screen, and the column each takes; the rest run the full width. */
const SIDE: Partial<Record<TodaySection, 'left' | 'right'>> = { programs: 'left', goals: 'left', agents: 'right', upkeep: 'right' };

/** The sections in the reader's order, each run of column sections joined into one pair of columns. */
function blocks(sections: readonly TodaySection[]): (TodaySection | { readonly left: TodaySection[]; readonly right: TodaySection[] })[] {
  const out: (TodaySection | { left: TodaySection[]; right: TodaySection[] })[] = [];
  for (const s of sections) {
    const side = SIDE[s];
    const last = out[out.length - 1];
    if (!side) out.push(s);
    else if (last && typeof last !== 'string') last[side].push(s);
    else out.push({ left: side === 'left' ? [s] : [], right: side === 'right' ? [s] : [] });
  }
  return out;
}

export function TodayView({ view }: { readonly view: ViewOf<'today'> }) {
  return (
    <div className="td-page">
      <Brief m={view} />
      {blocks(view.sections).map((b) =>
        typeof b === 'string' ? (
          <Part key={b} s={b} m={view} />
        ) : (
          <div key={[...b.left, ...b.right].join()} className="td-pair">
            {[b.left, b.right].map((col, i) =>
              col.length ? (
                <div key={i} className="td-col">
                  {col.map((s) => (
                    <Part key={s} s={s} m={view} />
                  ))}
                </div>
              ) : null,
            )}
          </div>
        ),
      )}
    </div>
  );
}
