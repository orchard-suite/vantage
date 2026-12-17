/**
 * The Inbox (VAN-5017, VAN-5024, VAN-5044): only what asks the reader for
 * something, grouped by lane, beside the open row's card. Upkeep sits apart
 * in batches, each cleared by one act; Updates holds what the hub told the
 * reader and what their agents and jobs did; Snoozed what comes back
 * later. One quiet line above keeps what is ahead in sight. Each person
 * keeps how it shows: the list beside the card, the card alone (Focus), or
 * the list alone; with too little room it shows as Focus. A row opens its
 * card in place and keeps the address, so a reload or a shared link opens
 * the same row. When an act goes through, its row leaves and the next one
 * opens. j and k step through the rows.
 */
import { EmptyState } from '../kit/empty-state.tsx';
import { Fragment, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { DeskRow } from '../../../hub/src/desk/queue.ts';
import type { UpkeepBatch } from '../../../hub/src/desk/upkeep.ts';
import type { AdminAsk } from '../../../hub/src/desk/admin-asks.ts';
import { LANES, LANE_WORD, type Lane } from '../../../hub/src/desk/words.ts';
import { HINT, INBOX_VIEWS, deskHref, detailOf, foldAt, lookOf, rowsOf, withoutRows, type DeskModel, type InboxTab, type InboxView } from '../../../hub/src/web/desk-model.ts';
import { MINE } from '../../../hub/src/web/inbox-ahead.ts';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { useFrame } from '../lib/frame.ts';
import { navigate } from '../lib/router.ts';
import { Icon } from '../kit/icon.tsx';
import { KeyChip, PageHeader } from '../kit/marks.tsx';
import { Segmented } from '../kit/controls.tsx';
import { Ago, AskerLine, DeskGlyph, WhyTokens } from './desk-marks.tsx';
import { DeskStage, SaidLine, type Said } from './desk-stage.tsx';
import { typing } from '../lib/keys.ts';
import { DeskSide, firstPart, type SidePart } from './desk-side.tsx';
import { UnsnoozeButton } from './snooze-menu.tsx';
import { Waits } from './desk-waits.tsx';
import { dock } from '../frame/dock-store.ts';
import { DeskPeek, peekable, usePeek } from './desk-peek.tsx';
import { useCardMove } from './desk-move.ts';

/** Where a row, a tab, or a lane opens: the visit's own view rides along when it is not the reader's kept one. */
interface Here {
  readonly tab: InboxTab;
  readonly lane?: Lane | undefined;
  readonly view?: InboxView | undefined;
}

const hrefOf = (h: Here, open?: string): string => deskHref(h.tab, open, { lane: h.lane, view: h.view });

/** One row: its mark, what it asks, how long it waited, its key and state, who asked, and why it sits here. */
function Row({ r, here, open }: { readonly r: DeskRow; readonly here: Here; readonly open: string | undefined }) {
  const move = useCardMove();
  const look = lookOf(r);
  const detail = detailOf(r);
  const href = hrefOf(here, r.id);
  return (
    <li className="dq-row" data-row={r.id} data-lane={r.lane} aria-current={r.id === open ? 'true' : undefined}>
      <DeskGlyph g={look.glyph} tone={look.tone} />
      <a
        className="dq-open"
        href={href}
        onClick={(e) => {
          if (e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
          e.preventDefault();
          move(href);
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

/** One lane: its diamond, its name and count, its order, its rows, and its tail folded. */
function LaneGroup({ lane, rows, here, open, name }: { readonly lane: Lane; readonly rows: readonly DeskRow[]; readonly here: Here; readonly open: string | undefined; readonly name?: string }) {
  if (!rows.length) return null;
  const at = foldAt(rows, lane);
  const rest = rows.slice(at);
  return (
    <section className={`dq-grp ln-${lane}`} aria-label={LANE_WORD[lane]}>
      <h2 className="dq-gh">
        <i className="dq-gd" />
        {lane === 'check' || here.lane ? <span className="dq-gn">{name ?? LANE_WORD[lane]}</span> : <a className="dq-gn" href={hrefOf({ ...here, lane })}>{LANE_WORD[lane]}</a>}
        <span className="dq-gc">{rows.length}</span>
        <span className="dq-gs">{HINT[lane]}</span>
      </h2>
      <ol className="dq-list">
        {rows.slice(0, at).map((r) => (
          <Row key={r.id} r={r} here={here} open={open} />
        ))}
      </ol>
      {rest.length ? (
        <details className="dq-fold" open={rest.some((r) => r.id === open) || undefined}>
          <summary>
            <Icon name="right" size={12} />
            <span>{lane === 'start' ? `${rest.length} more yours to start` : `${rest.length} more that nothing waits on`}</span>
          </summary>
          <ol className="dq-list">
            {rest.map((r) => (
              <Row key={r.id} r={r} here={here} open={open} />
            ))}
          </ol>
        </details>
      ) : null}
    </section>
  );
}

/** Upkeep in batches: how many of each kind, the keys, each opening its own card with its acts, and one act that clears them all in one call; a page with its own heading leaves out this one. */
export function Upkeep({ batches, here, head = true }: { readonly batches: readonly UpkeepBatch[]; readonly here: Here; readonly head?: boolean }) {
  const { refresh, say } = useActs();
  const [busy, setBusy] = useState<string | null>(null);
  if (!batches.length) return null;
  const n = batches.reduce((a, b) => a + b.n, 0);
  const clear = (b: UpkeepBatch): void => {
    setBusy(b.form);
    send<{ done: number; refused: readonly string[] }>('POST', `/api/v1/desk/upkeep/${b.form}`, {}, { 'idempotency-key': crypto.randomUUID() })
      .then((a) => {
        say(a.refused.length ? `${a.done} cleared; ${a.refused.length} would not: ${a.refused[0]}` : `${a.done} cleared.`);
        return refresh();
      })
      .catch((e: Error) => say(e.message || 'That did not work.'))
      .finally(() => setBusy(null));
  };
  return (
    <section className="ib-up" aria-label="Upkeep">
      {head ? (
        <h2 className="dq-gh">
          {here.tab === 'upkeep' ? <span className="dq-gn">Upkeep</span> : <a className="dq-gn" href={hrefOf({ tab: 'upkeep', view: here.view })}>Upkeep</a>}
          <span className="dq-gc">{n}</span>
          <span className="dq-gs">Clear in batches</span>
        </h2>
      ) : null}
      <ul className="ib-batches">
        {batches.map((b) => (
          <li key={b.form} className="ib-batch" data-form={b.form}>
            <span className="ib-bt">
              <b>{b.n}</b>
              {b.title}
            </span>
            <span className="ib-bl">
              {b.cards.slice(0, 3).map((c, i) => (
                <Fragment key={c.key}>
                  {i ? ', ' : ''}
                  <a href={hrefOf(here, c.open)} title={`Open ${c.key} on its own, with its acts`}>
                    {c.key}
                  </a>
                </Fragment>
              ))}
              {b.cards.length > 3 ? `, and ${b.cards.length - 3} more` : ''}
            </span>
            <button type="button" className="btn sm" disabled={busy !== null} title={`${b.act}: ${b.result}`} onClick={() => clear(b)}>
              {b.act}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What waits on an admin (VAN-5048 point 5), worst first: each kind one ask, its act, and what the act leads to, said before it runs; the Admin tab lists them under its own heading. */
export function AdminAsks({ asks, here, head = true }: { readonly asks: readonly AdminAsk[]; readonly here: Here; readonly head?: boolean }) {
  if (!asks.length) return null;
  return (
    <section className="ib-up ib-adm" aria-label="Admin">
      {head ? (
        <h2 className="dq-gh">
          {here.tab === 'admin' ? <span className="dq-gn">Admin</span> : <a className="dq-gn" href={hrefOf({ tab: 'admin', view: here.view })}>Admin</a>}
          <span className="dq-gc">{asks.length}</span>
          <span className="dq-gs">Only an admin can clear these</span>
        </h2>
      ) : null}
      <ul className="ib-batches">
        {asks.map((a) => (
          <li key={a.id} className={`ib-batch ${a.tone}`} data-ask={a.id}>
            <span className="ib-bt">{a.title}</span>
            <span className="ib-bl">{a.detail}</span>
            <span className="ib-bl ib-res">{a.result}.</span>
            <a className="btn sm" href={a.act.href} title={a.result}>
              {a.act.label}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What the hub told the reader this week: news, never an act. */
function Told({ m }: { readonly m: DeskModel }) {
  if (!m.told.length) return null;
  return (
    <section className="dq-told" data-sprout-panel="Updates" aria-label="What the hub told you">
      <h2 className="dq-gh">
        <span className="dq-gn">This week</span>
        <span className="dq-gc">{m.told.length}</span>
      </h2>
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
    </section>
  );
}

/** What the reader snoozed, or what snoozed itself, with the time each comes back and Unsnooze (VAN-3141). */
function SnoozedList({ m }: { readonly m: DeskModel }) {
  if (!m.snoozed.length) return <p className="dq-none">Nothing snoozed.</p>;
  return (
    <section className="dq-told dq-snoozed" aria-label="Snoozed">
      <ul>
        {m.snoozed.map((s) => (
          <li key={s.key}>
            <KeyChip k={s.key} href={s.href} />
            <a className="dq-told-t" href={s.href}>
              {s.title}
            </a>
            <span className="dq-told-w">{s.follows ? `Until ${s.follows} moves to now` : s.auto ? `Until ${s.until}, the day its first part starts` : `Until ${s.until}`}</span>
            <UnsnoozeButton item={s.key} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** How many each tab holds. */
function tabCounts(m: DeskModel): Readonly<Record<InboxTab, number>> {
  return { needs: m.desk.counts.all, waits: m.desk.waits?.total ?? 0, admin: m.admin?.length ?? 0, upkeep: m.desk.counts.check, updates: m.told.length + m.desk.mentioned.length, snoozed: m.snoozed.length };
}

const TAB_WORD: Readonly<Record<InboxTab, string>> = { needs: 'Needs you', waits: 'You wait on', admin: 'Admin', upkeep: 'Upkeep', updates: 'Updates', snoozed: 'Snoozed' };

/** The tabs, each with its count. */
function Tabs({ m, here }: { readonly m: DeskModel; readonly here: Here }) {
  const n = tabCounts(m);
  return (
    <nav className="ib-tabs" aria-label="Inbox">
      {(Object.keys(TAB_WORD) as InboxTab[]).filter((t) => t !== 'admin' || m.admin).map((t) => (
        <a key={t} href={hrefOf({ tab: t, view: here.view })} aria-current={m.tab === t ? 'page' : undefined}>
          {TAB_WORD[t]}
          <span>{n[t]}</span>
        </a>
      ))}
    </nav>
  );
}

/** The list a tab shows. */
function List({ m, list, here }: { readonly m: DeskModel; readonly list: readonly DeskRow[]; readonly here: Here }) {
  const d = m.desk;
  return (
    <section className="ib-list" aria-label={TAB_WORD[m.tab]}>
      {m.tab === 'needs' ? (
        <>
          {m.lane ? (
            <p className="dq-filter">
              <a className="link" href={hrefOf({ tab: 'needs', view: here.view })}>
                <Icon name="left" size={12} />
                Every ask
              </a>
            </p>
          ) : null}
          {m.lane || !m.admin ? null : <AdminAsks asks={m.admin} here={here} />}
          {LANES.filter((l) => l !== 'check').map((l) => (
            <LaneGroup key={l} lane={l} rows={list.filter((r) => r.lane === l)} here={here} open={m.open} />
          ))}
          {list.length ? null : <p className="dq-none">Nothing asks you for anything.</p>}
          {m.lane ? null : <Upkeep batches={m.upkeep} here={here} />}
        </>
      ) : m.tab === 'waits' ? (
        <Waits waits={d.waits} />
      ) : m.tab === 'admin' ? (
        <>
          <AdminAsks asks={m.admin ?? []} here={here} head={false} />
          {m.admin?.length ? <p className="dq-none">Cleared asks leave on their own once their cause is gone.</p> : <p className="dq-none">Nothing waits on an admin.</p>}
        </>
      ) : m.tab === 'upkeep' ? (
        <>
          <Upkeep batches={m.upkeep} here={here} />
          <LaneGroup lane="check" rows={list} here={here} open={m.open} name="One at a time" />
          {list.length ? null : <p className="dq-none">Nothing to tidy.</p>}
        </>
      ) : m.tab === 'updates' ? (
        <>
          <Told m={m} />
          {list.length ? (
            <section className="dq-grp" aria-label="Mentions, no reply needed">
              <h2 className="dq-gh">
                <span className="dq-gn">Mentions</span>
                <span className="dq-gc">{list.length}</span>
                <span className="dq-gs">No reply needed</span>
              </h2>
              <ol className="dq-list">
                {list.map((r) => (
                  <Row key={r.id} r={r} here={here} open={m.open} />
                ))}
              </ol>
            </section>
          ) : null}
          {list.length || m.told.length ? null : <p className="dq-none">No news this week.</p>}
        </>
      ) : (
        <SnoozedList m={m} />
      )}
      {d.more && m.tab !== 'waits' ? (
        <p className="dq-more">
          <Icon name="chevron" size={12} />
          {`${d.more} more not shown`}
        </p>
      ) : null}
      {m.elsewhere ? <EmptyState spot="inbox" size="s" failed /> : null}
    </section>
  );
}

/** What is ahead, one quiet line above the list (VAN-5044 point 1). */
function Ahead({ m }: { readonly m: DeskModel }) {
  if (!m.ahead.length) return null;
  return (
    <nav className="ib-ahead" aria-label="Ahead of you">
      <span className="ib-al">Also yours</span>
      {m.ahead.map((f) => (
        <a key={f.text} href={f.href} className={f.over ? 'over' : undefined}>
          <b>{f.n}</b>
          <span>{f.text}</span>
        </a>
      ))}
      {m.ahead.length > 2 ? (
        <a className="ib-more" href={MINE}>
          <span>{`${m.ahead.length - 2} more ahead`}</span>
        </a>
      ) : null}
    </nav>
  );
}

const VIEW_WORD: Readonly<Record<InboxView, string>> = { inbox: 'Inbox', focus: 'Focus', list: 'List' };

/** The head: the page's name and the switch for how it shows, which the reader keeps. */
function Head({ m, here, open }: { readonly m: DeskModel; readonly here: Here; readonly open: string | undefined }) {
  const { refresh, say } = useActs();
  const pick = (v: string): void => {
    const view = INBOX_VIEWS.find((x) => x === v);
    if (!view) return;
    send('PUT', '/api/v1/me/prefs', { 'inbox.view': view })
      .then(() => {
        navigate(hrefOf({ tab: here.tab, lane: here.lane }, open), { replace: true });
        return refresh();
      })
      .catch((e: Error) => say(e.message || 'That did not work.'));
  };
  return (
    <PageHeader
      tile={{ form: 'desk' }}
      title="Inbox"
      sub={[<Ahead key="a" m={m} />]}
      actions={<Segmented label="How the Inbox shows, kept for you" className="ib-views" options={INBOX_VIEWS.map((v) => ({ label: VIEW_WORD[v], value: v, pressed: m.view === v }))} onPick={pick} />}
    />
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
  const kept = useFrame().shell.prefs['inbox.view'];
  const [gone, setGone] = useGone(view.desk);
  const held = 'stage' in view.stage && gone.has(view.stage.stage.row.id);
  const m: DeskModel = { ...view, desk: withoutRows(view.desk, gone), ...(held ? { stage: { empty: true, gone: false } } : {}) };
  const plain = 'stage' in m.stage && m.stage.stage.row.plain;
  const list = rowsOf(m.desk, plain ? 'updates' : m.tab, m.lane);
  // A row opened from the list alone opens as Focus for this visit; the reader's kept view stays as it is.
  const here: Here = { tab: m.tab, lane: m.lane, view: m.view !== kept ? m.view : undefined };
  const rowHere: Here = m.view === 'list' ? { ...here, view: 'focus' } : here;

  const move = useCardMove();
  // j and k step through the rows, in the order the list shows them.
  useEffect(() => {
    const press = (e: KeyboardEvent): void => {
      if ((e.key !== 'j' && e.key !== 'k') || e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || document.querySelector('dialog[open]')) return;
      const i = list.findIndex((r) => r.id === m.open);
      const next = list[Math.max(0, Math.min(list.length - 1, i + (e.key === 'j' ? 1 : -1)))];
      if (!next || next.id === m.open) return;
      e.preventDefault();
      move(hrefOf(here, next.id));
    };
    document.addEventListener('keydown', press);
    return () => document.removeEventListener('keydown', press);
  }, [list, m.open, here.tab, here.lane, here.view]); // eslint-disable-line react-hooks/exhaustive-deps

  // The row that went through leaves; the one after it opens, or the one before when it was last.
  const [said, setSaid] = useState<Said | null>(null);
  const [part, setPart] = useState<SidePart>(() => firstPart(view));
  // A notice that opens a delivery names the part; the Inbox may already be open.
  const asked = view.side?.run ?? view.side?.part;
  useEffect(() => {
    if (view.side) setPart(view.side.part);
  }, [asked]); // eslint-disable-line react-hooks/exhaustive-deps
  const done = (what: Said): void => {
    setSaid(what);
    const i = list.findIndex((r) => r.id === m.open);
    const next = list[i + 1] ?? list[i - 1];
    if (m.open) setGone(new Set([...gone, m.open]));
    // An act changed the queue, so the next card comes with the whole page read again.
    navigate(hrefOf(here, next?.id), { replace: true });
    void refresh();
  };

  // A link on the open card opens beside the queue; another card closes it.
  const [peek, setPeek] = usePeek(m.open);

  return (
    <div className="inbox" data-view={m.view} data-tab={m.tab}>
      <Head m={m} here={here} open={m.open} />
      <div className={`ib-split${peek ? ' peek-on' : ''}`}>
        <Tabs m={m} here={here} />
        <List m={m} list={list} here={rowHere} />
        <section className="ib-pane" aria-label={m.tab === 'updates' && !m.open ? 'What happened' : 'The open card'}>
          {m.tab === 'updates' && !m.open ? (
            <DeskSide m={m} part={part} onPart={setPart} />
          ) : m.tab === 'waits' ? (
            <p className="dq-none">Each opens its item. When one comes back to you, it moves to Needs you.</p>
          ) : m.tab === 'snoozed' ? (
            <p className="dq-none">Each comes back to your Inbox on its day.</p>
          ) : m.tab === 'admin' ? (
            <p className="dq-none">Each ask opens the room that fixes it. Only an admin sees these.</p>
          ) : (
            <div
              className="ds-card"
              id="desk-stage"
              aria-live="polite"
              onClick={(e) => {
                const href = peekable(e);
                if (!href) return;
                e.preventDefault();
                setPeek(href);
              }}
            >
              {said ? <SaidLine said={said} onClose={() => setSaid(null)} /> : null}
              <DeskStage at={m.stage} onDone={done} />
            </div>
          )}
        </section>
        {peek ? <DeskPeek href={peek} onClose={() => setPeek(undefined)} /> : null}
      </div>
    </div>
  );
}
