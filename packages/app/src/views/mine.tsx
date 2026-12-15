/**
 * My work (VAN-5044 point 4): the reader's work from now to later. The
 * year's goals sit in one line on top that opens to the full list against
 * pace. Under it the work in columns, laid out by the lens the reader
 * keeps: by when, by whose move, or by program. Work sitting in review
 * rises as one cluster with one act; Later says how big its pile is and
 * what its newest lack. On a phone the first column opens and the rest
 * fold, each opening on a tap. The reader's orders across every program
 * sit under the goals, open when one waits on them or their machine.
 */
import { EmptyState } from '../kit/empty-state.tsx';
import { useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { MineColumn, MineGroup, MinePile, MineRow } from '../../../hub/src/web/mine-model.ts';
import { LENS_WORD, MINE_LENSES } from '../../../hub/src/prefs/mine.ts';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { dock } from '../frame/dock-store.ts';
import { Icon } from '../kit/icon.tsx';
import { KeyChip } from '../kit/marks.tsx';
import { Segmented } from '../kit/controls.tsx';
import { GoalBars } from '../widgets/instruments.tsx';
import { movesText, OrderList } from './orders.tsx';

const ABOUT: Readonly<Record<ViewOf<'mine'>['lens'], string>> = {
  when: 'Everything you hold and everything your agents hold for you, by when it lands.',
  move: 'The same work, by whose move it is.',
  program: 'The same work, by the program it serves.',
};

/** The goals in one line: how many are behind, a mark for each, and the days left; it opens to every goal against pace. */
function GoalLine({ g }: { readonly g: ViewOf<'mine'>['goals'] }) {
  if (!g.rows.length) return null;
  const behind = g.rows.filter((r) => r.behind).length;
  return (
    <details className="mw-goals">
      <summary>
        <span className="mw-gy">{`${g.year} goals${g.across ? ` across ${g.across}` : ''}`}</span>
        <span className={behind ? 'mw-gb behind' : 'mw-gb'}>{behind ? `${behind} of ${g.rows.length} behind pace` : `${g.rows.length} on pace`}</span>
        <span className="mw-gm" aria-hidden="true">
          {g.rows.map((r) => (
            <i key={r.key} className={r.behind ? 'behind' : undefined} />
          ))}
        </span>
        <span className="mw-gd">{`${g.daysLeft} days left`}</span>
        <Icon name="chevron" size={12} />
      </summary>
      <GoalBars g={g} />
    </details>
  );
}

const TONE_WORD: Readonly<Record<NonNullable<MineRow['tone']>, string>> = { ask: 'ask', agent: 'agent', stopped: 'stopped', review: 'review' };

function Row({ r }: { readonly r: MineRow }) {
  return (
    <li className="mw-row" data-tone={r.tone ? TONE_WORD[r.tone] : undefined}>
      <i className="mw-dot" />
      <a className="mw-t" href={r.href}>
        {r.title}
      </a>
      {r.size ? <span className="mw-size">{r.size}</span> : null}
      <span className="mw-meta">
        <KeyChip k={r.key} href={r.href} />
        <span>{r.where}</span>
        <span className="mw-st">{r.state}</span>
      </span>
    </li>
  );
}

function Group({ g }: { readonly g: MineGroup }) {
  return (
    <section className="mw-grp" aria-label={g.title}>
      <h3>
        {g.title}
        <span>{g.n}</span>
      </h3>
      <ul>
        {g.rows.map((r) => (
          <Row key={r.key} r={r} />
        ))}
      </ul>
      {g.n > g.rows.length ? <p className="mw-rest">{`${g.n - g.rows.length} more`}</p> : null}
    </section>
  );
}

/** Later's pile: its size, what the newest lack, where they sit, how long at the reader's pace, and Sprout to sort it. */
function Pile({ p }: { readonly p: MinePile }) {
  const weeks = p.perWeek > 0 ? p.total / p.perWeek : null;
  const lasts = weeks === null ? null : weeks < 1 ? 'in under a week' : `in about ${Math.round(weeks)} ${Math.round(weeks) === 1 ? 'week' : 'weeks'}`;
  const of = p.sample < p.total ? `Of the newest ${p.sample}` : 'Of these';
  const bar = (n: number) => <i style={{ width: `${p.sample ? Math.round((n / p.sample) * 100) : 0}%` }} />;
  return (
    <div className="mw-pile">
      <p className="mw-big">{p.total}</p>
      <p className="mw-pl">
        {`not started and yours. ${of}, ${p.lacks.horizon} do not say when, so nothing here says what comes first.`}
        {lasts ? ` At ${Math.round(p.perWeek * 10) / 10} a week you finish this ${lasts}.` : null}
      </p>
      {p.sample ? <h3 className="mw-ph">{p.sample < p.total ? `The newest ${p.sample}` : 'Where they sit'}</h3> : null}
      {p.sample ? (
        <dl className="mw-lacks">
          {p.by.map((b) => (
            <div key={b.name}>
              <dt>{b.name}</dt>
              <dd>
                <span className="mw-lb">{bar(b.n)}</span>
                {b.n}
              </dd>
            </div>
          ))}
          {(
            [
              ['No size', p.lacks.size],
              ['No area', p.lacks.area],
              ['No when', p.lacks.horizon],
            ] as const
          ).map(([w, n]) => (
            <div key={w} className="lack">
              <dt>{w}</dt>
              <dd>
                <span className="mw-lb">{bar(n)}</span>
                {n}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {p.total ? (
        <button type="button" className="btn sm" title="Puts the question in Sprout's open conversation, for you to send." onClick={() => dock.handOver(p.ask)}>
          <Icon name="chat" size={13} />
          Sort them with Sprout
        </button>
      ) : null}
    </div>
  );
}

function Column({ c, first }: { readonly c: MineColumn; readonly first: boolean }) {
  // On a phone the first column opens and the rest fold; a wide screen shows them all.
  const [open, setOpen] = useState(first);
  const body = `mw-${c.id.replace(/[^a-z0-9]+/gi, '-')}`;
  return (
    <section className="mw-col" data-col={c.id} data-folded={open ? undefined : 'true'} aria-label={c.title}>
      <h2 className="mw-ch">
        <button type="button" className="mw-fold" aria-expanded={open} aria-controls={body} onClick={() => setOpen(!open)}>
          <span className="mw-cn">{c.title}</span>
          <span className="mw-cc">{c.n}</span>
          <span className="mw-cs">{c.hint}</span>
          <Icon name="chevron" size={12} />
        </button>
      </h2>
      <div className="mw-body" id={body}>
        {c.cluster ? (
          <div className="mw-cluster">
            <p className="mw-cl">
              <b>{c.cluster.n}</b> items sit in review
            </p>
            <p className="mw-ck">{c.cluster.keys.join(', ')}</p>
            <button type="button" className="btn sm" title="Puts the question in Sprout's open conversation, for you to send." onClick={() => dock.handOver(c.cluster!.ask)}>
              Review them as a set
            </button>
          </div>
        ) : null}
        {c.groups.map((g) => (
          <Group key={g.title} g={g} />
        ))}
        {c.pile?.total ? <Pile p={c.pile} /> : null}
        {!c.groups.length && !c.pile?.total && !c.cluster ? <p className="mw-none">Nothing here.</p> : null}
      </div>
    </section>
  );
}

export function MineView({ view: m }: { readonly view: ViewOf<'mine'> }) {
  const { refresh, say } = useActs();
  const pick = (v: string): void => {
    const lens = MINE_LENSES.find((x) => x === v);
    if (!lens) return;
    send('PUT', '/api/v1/me/prefs', { 'mine.lens': lens })
      .then(() => refresh())
      .catch((e: Error) => say(e.message || 'That did not save.'));
  };
  return (
    <div className="mw-page">
      <header className="mw-head">
        <div>
          <h1>From now to later</h1>
          <p>{ABOUT[m.lens]}</p>
        </div>
        <Segmented label="Lay out by, kept for you" options={MINE_LENSES.map((l) => ({ label: LENS_WORD[l], value: l, pressed: m.lens === l }))} onPick={pick} />
      </header>
      <GoalLine g={m.goals} />
      {m.orders.rows.length ? (
        <details className="mw-orders" open={m.orders.moves.person + m.orders.moves.machine > 0}>
          <summary>
            <span className="mw-gy">Your orders</span>
            <span className="mw-gb">{movesText(m.orders)}</span>
          </summary>
          <OrderList v={m.orders} />
        </details>
      ) : null}
      {/* A person who holds no work yet reads what My work holds and how it fills, not a row of empty columns (VAN-5066). */}
      {m.orders.rows.length || m.columns.some((c) => c.groups.length || c.pile?.total || c.cluster) ? (
        <div className="mw-cols" data-lens={m.lens}>
          {m.columns.map((c, i) => (
            <Column key={c.id} c={c} first={i === 0} />
          ))}
        </div>
      ) : (
        <EmptyState spot="mine" size="l" />
      )}
    </div>
  );
}
