/**
 * The Desk, the hub's home (VAN-5017, VAN-5024): one thing at a time. A
 * sentence says how many wait, each lane's count in its color, which
 * filters to it; one card holds the open row; the next few wait under it,
 * and everything else folds below by lane, heaviest first. The side panel
 * keeps what shipped, the reader's agents at work, and a timeline. A row
 * opens its card in place and keeps the address, so a reload or a shared
 * link opens the same row. When an act goes through, its row leaves and
 * the next one opens. j and k step through the rows.
 */
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { DeskRow } from '../../../hub/src/desk/queue.ts';
import { LANES, LANE_WORD, type Lane } from '../../../hub/src/desk/words.ts';
import { HINT, deskHref, detailOf, foldAt, lookOf, rowsOf, withoutRows, type DeskModel, type DeskTab } from '../../../hub/src/web/desk-model.ts';
import { plural } from '../../../hub/src/web/library-model.ts';
import { useActs } from '../lib/acts.tsx';
import { navigate } from '../lib/router.ts';
import { Icon } from '../kit/icon.tsx';
import { KeyChip } from '../kit/marks.tsx';
import { Ago, AskerLine, DeskGlyph, WhyTokens } from './desk-marks.tsx';
import { DeskStage, SaidLine, type Said } from './desk-stage.tsx';
import { typing } from '../lib/keys.ts';
import { DeskSide, firstPart, SideJump, type SidePart } from './desk-side.tsx';
import { UnsnoozeButton } from './snooze-menu.tsx';
import { dock } from '../frame/dock-store.ts';

/** One row: its mark, what it asks, how long it waited, its key and state, who asked, and why it sits here. */
function Row({ r, tab, open }: { readonly r: DeskRow; readonly tab: DeskTab; readonly open: string | undefined }) {
  const look = lookOf(r);
  const detail = detailOf(r);
  return (
    <li className="dq-row" data-row={r.id} aria-current={r.id === open ? 'true' : undefined}>
      <DeskGlyph g={look.glyph} tone={look.tone} />
      <a
        className="dq-open"
        href={deskHref(tab, r.id)}
        onClick={(e) => {
          if (e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
          e.preventDefault();
          navigate(deskHref(tab, r.id), { replace: true });
        }}
      >
        {r.title}
      </a>
      <Ago at={r.at} />
      <span className="dq-sub">
        {r.form === 'approval' ? (
          <span className="dq-src">{r.key}</span>
        ) : (
          <>
            <KeyChip k={r.key} {...(r.keyHref ? { href: r.keyHref } : {})} />
            {r.also ? (
              <>
                <span className="dq-and">and</span>
                <KeyChip k={r.also.key} {...(r.also.href ? { href: r.also.href } : {})} />
              </>
            ) : null}
          </>
        )}
        <span className={`dq-st t-${look.tone}`}>{look.word}</span>
        {detail ? <span className="dq-d">{detail}</span> : null}
      </span>
      {r.form === 'question' && r.asks ? (
        <span className="dq-ask">
          <AskerLine a={r.who} />
          <span className="dq-q">{r.asks}</span>
        </span>
      ) : null}
      <WhyTokens w={r.weight} />
    </li>
  );
}

/** One lane: its heading with its count and order, its rows, and its tail folded. */
function LaneGroup({ lane, rows, tab, open }: { readonly lane: Lane; readonly rows: readonly DeskRow[]; readonly tab: DeskTab; readonly open: string | undefined }) {
  if (!rows.length) return null;
  const at = foldAt(rows, lane);
  const rest = rows.slice(at);
  return (
    <section className="dq-grp" aria-label={LANE_WORD[lane]}>
      <h2 className="dq-gh">
        <span className="dq-gn">{LANE_WORD[lane]}</span>
        <span className="dq-gc">{rows.length}</span>
        <span className="dq-gs">{HINT[lane]}</span>
      </h2>
      <ol className="dq-list">
        {rows.slice(0, at).map((r) => (
          <Row key={r.id} r={r} tab={tab} open={open} />
        ))}
      </ol>
      {rest.length ? (
        <details className="dq-fold" open={rest.some((r) => r.id === open) || undefined}>
          <summary>
            <Icon name="right" size={12} />
            <span>{rest.length} more that nothing waits on</span>
          </summary>
          <ol className="dq-list">
            {rest.map((r) => (
              <Row key={r.id} r={r} tab={tab} open={open} />
            ))}
          </ol>
        </details>
      ) : null}
    </section>
  );
}

/** How a lane's count reads in the head's sentence. */
const LANE_COUNT: Record<Lane, string> = { approve: 'to approve', answer: 'to answer', do: 'to do', decide: 'to decide', check: 'to review' };

/** The head: how many wait, as a sentence, and each lane's count in its color, which filters to it. */
function Head({ m }: { readonly m: DeskModel }) {
  const c = m.desk.counts;
  const all = m.tab === 'all' || m.tab === 'mentioned';
  return (
    <header className="dq-head">
      <h1>{c.all ? `${c.all} ${c.all === 1 ? 'thing waits' : 'things wait'} on you.` : 'Nothing waits on you.'}</h1>
      {c.all ? (
        <nav className="dq-tabs" aria-label="What waits on you">
          {LANES.filter((l) => c[l]).map((l) => (
            <a key={l} className={`tb-${l}`} href={m.tab === l ? '/' : deskHref(l)} aria-current={m.tab === l ? 'page' : undefined}>
              <i />
              <b>{c[l]}</b>
              {LANE_COUNT[l]}
            </a>
          ))}
          {all ? null : (
            <a className="dq-all" href="/">
              Show all
            </a>
          )}
        </nav>
      ) : null}
    </header>
  );
}

/** The few rows after the open one, each one line, so the reader sees what comes next without choosing. */
function UpNext({ list, m }: { readonly list: readonly DeskRow[]; readonly m: DeskModel }) {
  // The card shows the open row, or the queue's first when none is open.
  const shown = 'stage' in m.stage ? m.stage.stage.row.id : m.open;
  const i = list.findIndex((r) => r.id === shown);
  const next = [...list.slice(i + 1), ...list.slice(0, Math.max(0, i))].slice(0, NEXT);
  if (!next.length) return null;
  return (
    <section className="dq-next" aria-label="Up next">
      <h2 className="dq-gh">Up next</h2>
      <ol className="dq-list">
        {next.map((r) => (
          <Row key={r.id} r={r} tab={m.tab} open={m.open} />
        ))}
      </ol>
    </section>
  );
}

/** How many rows Up next shows. */
const NEXT = 3;

/** What the hub told the reader this week: news, never an act, so it sits under the queue. */
function Told({ m }: { readonly m: DeskModel }) {
  if (!m.told.length) return null;
  return (
    <details className="dq-told" data-sprout-panel="Updates">
      <summary>
        <Icon name="chat" size={14} />
        Updates<span>{m.told.length}</span>
      </summary>
      <ul>
        {m.told.map((t, i) => (
          <li key={i}>
            <span className="dq-told-t">{t.outcome}</span>
            <span className="dq-told-w">{t.line}</span>
            <Ago at={t.at} />
            <button type="button" className="ib" aria-label={`Ask Sprout about: ${t.outcome}`} title="Ask Sprout about this update" onClick={() => dock.handOver(`About this update: "${t.outcome}: ${t.line}"`)}>
              <Icon name="chat" size={13} />
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** What the reader snoozed, or what snoozed itself, with the time each comes back and Unsnooze (VAN-3141). */
function SnoozedList({ m }: { readonly m: DeskModel }) {
  if (!m.snoozed.length) return null;
  return (
    <details className="dq-told dq-snoozed">
      <summary>
        <Icon name="clock" size={14} />
        Snoozed<span>{m.snoozed.length}</span>
      </summary>
      <ul>
        {m.snoozed.map((s) => (
          <li key={s.key}>
            <KeyChip k={s.key} href={s.href} />
            <a className="dq-told-t" href={s.href}>
              {s.title}
            </a>
            <span className="dq-told-w">{s.auto ? `Until ${s.until}, the day its first part starts` : `Until ${s.until}`}</span>
            <UnsnoozeButton item={s.key} />
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Everything that waits, by lane, folded under Up next; then the mentions, the news, what is snoozed, and the reader's load. */
function Queue({ m, list }: { readonly m: DeskModel; readonly list: readonly DeskRow[] }) {
  const d = m.desk;
  return (
    <section className="dq" aria-label="Queue">
      {list.length > 1 ? (
        <details className="dq-fold dq-everything" open={m.tab === 'mentioned' || undefined}>
          <summary>
            <Icon name="right" size={12} />
            <span>{m.tab === 'mentioned' ? `${plural(list.length, 'mention')}, no reply needed` : `All ${list.length}`}</span>
          </summary>
          {m.tab === 'mentioned' ? (
            <ol className="dq-list" aria-label="Mentions, no reply needed">
              {list.map((r) => (
                <Row key={r.id} r={r} tab={m.tab} open={m.open} />
              ))}
            </ol>
          ) : (
            LANES.filter((l) => m.tab === 'all' || m.tab === l).map((l) => <LaneGroup key={l} lane={l} rows={list.filter((r) => r.lane === l)} tab={m.tab} open={m.open} />)
          )}
        </details>
      ) : null}
      {m.tab === 'mentioned' && !list.length ? <p className="dq-none">No mentions here.</p> : null}
      {(m.tab === 'all' || m.tab === 'mentioned') && d.mentioned.length ? (
        <p className="dq-filter">
          {m.tab === 'mentioned' ? (
            <a className="link" href="/">
              <Icon name="left" size={12} />
              Everything that waits
            </a>
          ) : (
            <a className="link" href={deskHref('mentioned')}>
              <Icon name="at" size={12} />
              {`${plural(d.mentioned.length, 'mention')}, no reply needed`}
            </a>
          )}
        </p>
      ) : null}
      {d.more ? (
        <p className="dq-more">
          <Icon name="chevron" size={12} />
          {`${d.more} more not shown`}
        </p>
      ) : null}
      {m.elsewhere ? (
        <p className="dq-more" role="status">
          <Icon name="warn" size={12} />
          {`Approvals from other systems are not shown: ${m.elsewhere}.`}
        </p>
      ) : null}
      {m.tab === 'all' ? <Told m={m} /> : null}
      {m.tab === 'all' ? <SnoozedList m={m} /> : null}
      {m.load ? (
        <p className={`dq-load${m.load.over ? ' over' : ''}`} title="Your open items, against how fast you usually finish.">
          {`Your load: ${m.load.text}${m.load.over ? '. More than you usually finish soon.' : ''}`}
        </p>
      ) : null}
    </section>
  );
}

const GONE_KEY = ['desk', 'gone'] as const;

/**
 * The rows the reader acted on, which leave at once though a read straight
 * after may still hold them (withoutRows). They live in the query cache, not
 * the view, because the next row opens at a new address and the page is
 * drawn again; a row drops out of the set once the queue no longer lists it.
 */
function useGone(desk: ViewOf<'desk'>['desk']): readonly [ReadonlySet<string>, (next: ReadonlySet<string>) => void] {
  const client = useQueryClient();
  const gone = useQuery({ queryKey: GONE_KEY, queryFn: () => new Set<string>(), initialData: () => new Set<string>(), staleTime: Infinity, gcTime: Infinity }).data;
  const set = (next: ReadonlySet<string>): void => void client.setQueryData(GONE_KEY, next);
  useEffect(() => {
    const listed = new Set([...desk.rows, ...desk.mentioned].map((r) => r.id));
    const kept = [...gone].filter((id) => listed.has(id));
    if (kept.length < gone.size) client.setQueryData(GONE_KEY, new Set(kept));
  }, [desk]); // eslint-disable-line react-hooks/exhaustive-deps
  return [gone, set];
}

export function DeskView({ view }: { readonly view: ViewOf<'desk'> }) {
  const { refresh } = useActs();
  const [gone, setGone] = useGone(view.desk);
  const held = 'stage' in view.stage && gone.has(view.stage.stage.row.id);
  const m: DeskModel = { ...view, desk: withoutRows(view.desk, gone), ...(held ? { stage: { empty: true, gone: false } } : {}) };
  const list = m.tab === 'mentioned' || !('stage' in m.stage) || !m.stage.stage.row.plain ? rowsOf(m.desk, m.tab) : rowsOf(m.desk, 'mentioned');

  // j and k step through the rows, in the order the queue lists them.
  useEffect(() => {
    const press = (e: KeyboardEvent): void => {
      if ((e.key !== 'j' && e.key !== 'k') || e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || document.querySelector('dialog[open]')) return;
      const i = list.findIndex((r) => r.id === m.open);
      const next = list[Math.max(0, Math.min(list.length - 1, i + (e.key === 'j' ? 1 : -1)))];
      if (!next || next.id === m.open) return;
      e.preventDefault();
      navigate(deskHref(m.tab, next.id), { replace: true });
    };
    document.addEventListener('keydown', press);
    return () => document.removeEventListener('keydown', press);
  }, [list, m.open, m.tab]);

  // The row that went through leaves; the one after it opens, or the one before when it was last.
  const [said, setSaid] = useState<Said | null>(null);
  const [part, setPart] = useState<SidePart>(() => firstPart(view));
  // A notice that opens a delivery names the part; the Desk may already be open.
  const asked = view.side?.run ?? view.side?.part;
  useEffect(() => {
    if (view.side) setPart(view.side.part);
  }, [asked]); // eslint-disable-line react-hooks/exhaustive-deps
  const done = (what: Said): void => {
    setSaid(what);
    const i = list.findIndex((r) => r.id === m.open);
    const next = list[i + 1] ?? list[i - 1];
    if (m.open) setGone(new Set([...gone, m.open]));
    navigate(deskHref(m.tab, next?.id), { replace: true });
    void refresh();
  };

  return (
    <div className="desk" data-tab={m.tab}>
      <div className="ds">
        <Head m={m} />
        <div className="ds-card" id="desk-stage" aria-live="polite" data-more={list.length > 1 || undefined}>
          {said ? <SaidLine said={said} onClose={() => setSaid(null)} /> : null}
          <DeskStage at={m.stage} onDone={done} />
        </div>
        <UpNext list={list} m={m} />
        <Queue m={m} list={list} />
      </div>
      <SideJump part={part} onPart={setPart} />
      <DeskSide m={m} part={part} onPart={setPart} />
    </div>
  );
}
