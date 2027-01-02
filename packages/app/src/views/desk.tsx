/**
 * The Inbox (VAN-5017, VAN-5024, VAN-5044): only what asks the reader for
 * something, grouped by lane, beside the open row's card; items that ask
 * one question are one row and one card, and so are requests that share
 * one need. Upkeep is a tab of batches, each
 * cleared by one act; Updates holds what the hub told the reader and what
 * their agents and jobs did; Your requests everything they asked, in
 * every space; Snoozed what comes back later. An admin reads
 * in one line that something waits on an admin, and the Admin tab holds it.
 * The head links to all their work, which Orchestrate's Work holds. Each person
 * keeps how it shows: the list beside the card, the card alone (Focus), or
 * the list alone; with too little room it shows as Focus. A row opens its
 * card in place and keeps the address, so a reload or a shared link opens
 * the same row. When an act goes through, its row leaves and the next one
 * opens at once, from the card read ahead of it; the stage is empty only
 * when no row is left. j and k step through the rows.
 */
import { usePhone } from '../frame/page-bar.ts';
import { AskChief } from '../frame/ask-chief.tsx';
import { EmptyState } from '../kit/empty-state.tsx';
import { Fragment, use, useEffect, useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { DeskRow } from '../../../hub/src/desk/queue.ts';
import { lineId, linesOf, type Line } from '../../../hub/src/desk/stack.ts';
import type { UpkeepBatch } from '../../../hub/src/desk/upkeep.ts';
import type { AdminAsk } from '../../../hub/src/desk/admin-asks.ts';
import { isAsk, LANES } from '../../../hub/src/desk/words.ts';
import { INBOX_TABS, INBOX_VIEWS, deskHref, rowsOf, withoutRows, type DeskModel, type InboxTab, type InboxView } from '../../../hub/src/web/desk-model.ts';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { useFrame } from '../lib/frame.ts';
import { useGone } from '../lib/gone.ts';
import { navigate } from '../lib/router.ts';
import { SeenContext } from '../lib/seen.ts';
import { Icon } from '../kit/icon.tsx';
import { KeyChip, PageHeader } from '../kit/marks.tsx';
import { Segmented } from '../kit/controls.tsx';
import { Ago } from './desk-marks.tsx';
import { hrefOf, LaneGroup, LineRow, type Here } from './desk-rows.tsx';
import { ComingCard, DeskStage, SaidLine, type Said } from './desk-stage.tsx';
import type { StageAt } from '../../../hub/src/web/desk-stage-model.ts';
import { typing } from '../lib/keys.ts';
import { DeskSide, firstPart, type SidePart } from './desk-side.tsx';
import { UnsnoozeButton } from './snooze-menu.tsx';
import { AskFor, YourRequests } from './your-requests.tsx';
import { DeskPeek, peekable, usePeek } from './desk-peek.tsx';
import { nextLine, placeOf, useCardAhead, useCardMove, useCardPass } from './desk-move.ts';

/** Upkeep in batches: how many of each kind, the keys, each opening its own card with its acts, and one act that clears them all in one call; a page with its own heading leaves out this one. */
export function Upkeep({ batches, here, head = true }: { readonly batches: readonly UpkeepBatch[]; readonly here: Here; readonly head?: boolean }) {
  const { refresh, say } = useActs();
  const [busy, setBusy] = useState<string | null>(null);
  if (!batches.length) return null;
  const n = batches.reduce((a, b) => a + b.n, 0);
  const clear = (b: UpkeepBatch): void => {
    setBusy(b.form);
    send<{ done: number; refused: readonly string[] }>('POST', `/api/v1/desk/upkeep/${b.form}`, {})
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

/** One line that something waits on an admin: the worst of it, how many more, and the tab that holds them. */
function AdminLine({ asks, here }: { readonly asks: readonly AdminAsk[]; readonly here: Here }) {
  const more = asks.length - 1;
  return (
    <a role="status" className={`ib-adl ${asks[0]!.tone}`} href={hrefOf({ tab: 'admin', view: here.view })}>
      <span>
        <b>{asks[0]!.title}</b>
        {more ? `, and ${more} more for an admin` : ', for an admin'}
      </span>
      <span className="ib-go">
        Open
        <Icon name="right" size={12} />
      </span>
    </a>
  );
}

/** What waits on an admin (VAN-5048 point 5), worst first: each kind one ask, its act, and what the act leads to, said before it runs. */
export function AdminAsks({ asks }: { readonly asks: readonly AdminAsk[] }) {
  if (!asks.length) return null;
  return (
    <section className="ib-up ib-adm" aria-label="Admin">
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
            {t.plan ? (
              <a className="btn sm" href={t.plan}>
                Open plan
              </a>
            ) : null}
            <AskChief ask={`About this update: "${t.outcome}: ${t.line}"`} className="ib" label={`Ask my chief of staff about: ${t.outcome}`} says="Ask my chief of staff about this update" size={13}>
              {null}
            </AskChief>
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
  return { needs: m.desk.counts.all, upkeep: m.desk.counts.check, updates: m.told.length + m.desk.mentioned.length, requests: m.requests.n, snoozed: m.snoozed.length, admin: m.admin?.length ?? 0 };
}

const TAB_WORD: Readonly<Record<InboxTab, string>> = { needs: 'Needs you', upkeep: 'Upkeep', updates: 'Updates', requests: 'Your requests', snoozed: 'Snoozed', admin: 'Admin' };

/** All the reader's work, which Orchestrate's Work holds: on the title line, and at the end of the tabs on a phone. */
const AllWork = ({ m }: { readonly m: DeskModel }) => (
  <a className="ib-all" href={m.work.href}>
    All your work <b>{m.work.n.toLocaleString('en-US')} open</b>
    <Icon name="right" size={12} />
  </a>
);

/** The tabs, each with its count. */
function Tabs({ m, here }: { readonly m: DeskModel; readonly here: Here }) {
  const n = tabCounts(m);
  const phone = usePhone();
  return (
    <nav className="ib-tabs" aria-label="Inbox">
      {INBOX_TABS.filter((t) => t !== 'admin' || m.admin).map((t) => (
        <a key={t} href={hrefOf({ tab: t, view: here.view })} aria-current={m.tab === t ? 'page' : undefined}>
          {TAB_WORD[t]}
          <span>{n[t]}</span>
        </a>
      ))}
      {phone ? <AllWork m={m} /> : null}
    </nav>
  );
}

/** The list a tab shows. */
function List({ m, list, here }: { readonly m: DeskModel; readonly list: readonly DeskRow[]; readonly here: Here }) {
  const d = m.desk;
  // One lane alone: its heading ends with the way back to every lane.
  const back = m.lane ? (
    <a className="link" href={hrefOf({ tab: 'needs', view: here.view })}>
      <Icon name="left" size={12} />
      Every ask
    </a>
  ) : undefined;
  return (
    <section className="ib-list" aria-label={TAB_WORD[m.tab]}>
      {m.tab === 'needs' ? (
        <>
          {back && !list.length ? <p className="dq-filter">{back}</p> : null}
          {m.lane || !m.admin?.length ? null : <AdminLine asks={m.admin} here={here} />}
          {LANES.filter(isAsk).map((l) => (
            <LaneGroup key={l} lane={l} rows={list.filter((r) => r.lane === l)} here={here} open={m.open} back={back} />
          ))}
          {list.length ? null : <p className="dq-none">Nothing asks you for anything.</p>}
        </>
      ) : m.tab === 'admin' ? (
        <>
          <AdminAsks asks={m.admin ?? []} />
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
                {linesOf(list).map((l) => (
                  <LineRow key={lineId(l)} l={l} here={here} open={m.open} />
                ))}
              </ol>
            </section>
          ) : null}
          {list.length || m.told.length ? null : <p className="dq-none">No news this week.</p>}
        </>
      ) : m.tab === 'requests' ? (
        m.requests.list ? (
          <YourRequests list={m.requests.list} at={(n) => `${deskHref('requests')}${n > 1 ? `&page=${n}` : ''}`} act={<AskFor places={m.requests.list.places} />} />
        ) : null
      ) : (
        <SnoozedList m={m} />
      )}
      {d.more && m.tab !== 'requests' ? (
        <p className="dq-more">
          <Icon name="chevron" size={12} />
          {`${d.more} more not shown`}
        </p>
      ) : null}
      {m.elsewhere ? <EmptyState spot="inbox" size="s" failed /> : null}
    </section>
  );
}

const VIEW_WORD: Readonly<Record<InboxView, string>> = { inbox: 'Inbox', focus: 'Focus', list: 'List' };

/** The head: the page's name and the switch for how it shows, which the reader keeps. */
function Head({ m, here, open }: { readonly m: DeskModel; readonly here: Here; readonly open: string | undefined }) {
  const { refresh, say } = useActs();
  const phone = usePhone();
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
      actions={phone ? null : (
        <span className="ib-head">
          <AllWork m={m} />
          <Segmented label="How the Inbox shows, kept for you" className="ib-views" options={INBOX_VIEWS.map((v) => ({ label: VIEW_WORD[v], value: v, pressed: m.view === v }))} onPick={pick} />
        </span>
      )}
    />
  );
}

/** The card the stage shows: the page's own, or the one opening in its place, each with its place among the rows left; none while the one opening is still read. */
function stageOf(m: DeskModel, coming: Line | undefined, read: StageAt | undefined, moved: boolean): StageAt | undefined {
  const at = coming ? read : m.stage;
  if (!at || 'empty' in at || (!coming && !moved)) return at;
  // The hub counts a card among its whole tab, never only the lane shown.
  const row = 'stage' in at ? at.stage.row : undefined;
  const rows = rowsOf(m.desk, row?.plain ? 'updates' : row?.lane === 'check' ? 'upkeep' : 'needs');
  const id = row ? row.id : 'stack' in at ? at.stack.id : undefined;
  const line = linesOf(rows).find((l) => lineId(l) === id);
  return line ? { ...at, ...placeOf(rows, line) } : at;
}

export function DeskView({ view }: { readonly view: ViewOf<'desk'> }) {
  const { refresh } = useActs();
  const kept = useFrame().shell.prefs['inbox.view'];
  const gone = useGone([...view.desk.rows, ...view.desk.mentioned]);
  // A card whose every ask was answered is over at once, though a read straight after may still hold it.
  const over = 'stage' in view.stage ? gone.has(view.stage.stage.row.id) : 'stack' in view.stage ? view.stage.stack.items.every((x) => gone.has(x.row)) : !view.stage.gone;
  const m: DeskModel = { ...view, desk: withoutRows(view.desk, gone.ids), ...(over ? { stage: { empty: true, gone: false } } : {}) };
  const plain = 'stage' in m.stage && m.stage.stage.row.plain;
  const tab = plain ? 'updates' : m.tab;
  const list = rowsOf(m.desk, tab, m.lane);
  const rowLines = linesOf(list);
  const lines = rowLines.map(lineId);
  // A row opened from the list alone opens as Focus for this visit; the reader's kept view stays as it is.
  const here: Here = { tab: m.tab, lane: m.lane, view: m.view !== kept ? m.view : undefined };
  const rowHere: Here = m.view === 'list' ? { ...here, view: 'focus' } : here;

  const seen = use(SeenContext);
  const move = useCardMove();
  const pass = useCardPass();
  // With no card on the stage and rows left, a row's card is opening: the one the address names, else the first.
  const cards = m.tab === 'needs' || m.tab === 'upkeep' || m.open !== undefined;
  const coming = over && cards ? (rowLines.find((l) => lineId(l) === m.open) ?? rowLines[0]) : undefined;
  const ahead = useCardAhead(coming, (id) => hrefOf(here, id));
  const opening = ahead?.stage;
  const stage = stageOf(m, coming, opening, gone.ids.size > 0);
  const own = new Set(!stage || 'empty' in stage ? (m.open ? [m.open] : []) : 'stack' in stage ? stage.stack.items.map((x) => x.row) : [stage.stage.row.id]);
  // The line after the open card, whose card is read while the reader reads this one.
  const next = nextLine(rowsOf(view.desk, tab, m.lane), rowLines, own);
  useCardAhead(m.open && m.view !== 'list' && stage && !('empty' in stage) ? next : undefined, (id) => hrefOf(here, id));
  // j and k step through the rows, in the order the list shows them.
  useEffect(() => {
    const press = (e: KeyboardEvent): void => {
      if ((e.key !== 'j' && e.key !== 'k') || e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || document.querySelector('dialog[open]')) return;
      const i = m.open ? lines.indexOf(m.open) : -1;
      const next = lines[Math.max(0, Math.min(lines.length - 1, i + (e.key === 'j' ? 1 : -1)))];
      if (!next || next === m.open) return;
      e.preventDefault();
      move(hrefOf(here, next));
    };
    document.addEventListener('keydown', press);
    return () => document.removeEventListener('keydown', press);
  }, [lines.join('\n'), m.open, here.tab, here.lane, here.view]); // eslint-disable-line react-hooks/exhaustive-deps

  // What went through leaves; the line after it opens, or the one before when it was last.
  const [said, setSaid] = useState<Said | null>(null);
  const [part, setPart] = useState<SidePart>(() => firstPart(view));
  // A notice that opens a delivery names the part; the Inbox may already be open.
  const asked = view.side?.run ?? view.side?.part;
  useEffect(() => {
    if (view.side) setPart(view.side.part);
  }, [asked]); // eslint-disable-line react-hooks/exhaustive-deps
  const done = (what: Said): void => {
    setSaid(what);
    for (const id of own) if (!what.kept?.includes(id)) gone.hide(id);
    const to = next && lineId(next);
    pass(hrefOf(here, to), to);
    // The act changed the queue, so the page is read again, once it stands at the address it moved to.
    setTimeout(() => void refresh(), 0);
  };

  // A link on the open card opens beside the queue; another card closes it.
  const [peek, setPeek] = usePeek(m.open);

  return (
    <div className="inbox" data-view={m.view} data-tab={m.tab}>
      <Head m={m} here={here} open={m.open} />
      <div className={`ib-split${peek ? ' peek-on' : ''}`}>
        <Tabs m={m} here={here} />
        <List m={coming ? { ...m, open: lineId(coming) } : m} list={list} here={rowHere} />
        {/* A request opens on its own page, so its list takes the whole width. */}
        {m.tab === 'requests' ? null : (
          <section className="ib-pane" aria-label={m.tab === 'updates' && !m.open ? 'What happened' : 'The open card'}>
            {m.tab === 'updates' && !m.open ? (
              <DeskSide m={m} part={part} onPart={setPart} />
            ) : m.tab === 'snoozed' ? (
              <p className="dq-none">Each comes back to your Inbox on its day.</p>
            ) : m.tab === 'admin' ? (
              <p className="dq-none">Each ask opens the room that fixes it.</p>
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
                {coming && !stage ? <ComingCard line={coming} {...placeOf(list, coming)} /> : (
                  // A card read ahead says where it was read; one that came with the page says the page's.
                  <SeenContext value={coming ? ahead?.seen : seen}>
                    <DeskStage at={stage ?? m.stage} unread={m.elsewhere} onDone={done} onEach={gone.hide} onOpen={(row) => move(hrefOf(here, row))} />
                  </SeenContext>
                )}
              </div>
            )}
          </section>
        )}
        {peek ? <DeskPeek href={peek} onClose={() => setPeek(undefined)} /> : null}
      </div>
    </div>
  );
}
