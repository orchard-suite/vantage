/**
 * The Desk, the hub's home (VAN-5017, VAN-5024): the queue of what waits on
 * the reader by what they must do, heaviest first; the open row's stage;
 * and the Floor of their agents at work, under their jobs. A row opens its
 * stage in place and keeps the address, so a reload or a shared link opens
 * the same row. When an act goes through, its row leaves and the next one
 * opens. j and k step through the rows.
 */
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { DeskRow } from '../../../hub/src/desk/queue.ts';
import { LANES, LANE_WORD, type Lane } from '../../../hub/src/desk/words.ts';
import { AskButton } from './desk-stage-ends.tsx';
import { HINT, deskHref, detailOf, foldAt, lookOf, rowsOf, stateWord, withoutRows, type DeskModel, type DeskTab, type JobAct, type JobRun } from '../../../hub/src/web/desk-model.ts';
import { plural } from '../../../hub/src/web/library-model.ts';
import { money, spendOf } from '../../../hub/src/floor/words.ts';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { navigate } from '../lib/router.ts';
import { Icon } from '../kit/icon.tsx';
import { KeyChip } from '../kit/marks.tsx';
import { RAIL } from '../frame/rail.tsx';
import { Ago, AskerLine, DeskGlyph, WhyTokens } from './desk-marks.tsx';
import { DeskStage, SaidLine, type Said } from './desk-stage.tsx';
import { typing } from '../lib/keys.ts';
import { FloorCard } from './floor-card.tsx';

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

/** The head: how many wait, the mix of what they are, and the lanes as filters. */
function Head({ m }: { readonly m: DeskModel }) {
  const c = m.desk.counts;
  const cur = (t: DeskTab): 'page' | undefined => (m.tab === t || (t === 'all' && m.tab === 'mentioned') ? 'page' : undefined);
  return (
    <header className="dq-head">
      <h1>
        {c.all ? (
          <>
            <b>{c.all}</b>
            <span>{c.all === 1 ? 'waits on you' : 'wait on you'}</span>
          </>
        ) : (
          'Nothing waits on you'
        )}
      </h1>
      {c.all ? (
        <div className="dq-mix" aria-hidden="true">
          {LANES.filter((l) => c[l]).map((l) => (
            <i key={l} className={`mx-${l}`} style={{ flexGrow: c[l] }} />
          ))}
        </div>
      ) : null}
      <nav className="dq-tabs" aria-label="What waits on you">
        <a href="/" aria-current={cur('all')}>
          All
        </a>
        {LANES.map((l) => (
          <a key={l} className={`tb-${l}`} href={deskHref(l)} aria-current={cur(l)}>
            <i />
            <b>{c[l]}</b>
            {LANE_WORD[l].toLowerCase()}
          </a>
        ))}
      </nav>
    </header>
  );
}

/** What the hub told the reader this week: news, never an act, so it sits under the queue. */
function Told({ m }: { readonly m: DeskModel }) {
  if (!m.told.length) return null;
  return (
    <details className="dq-told">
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
          </li>
        ))}
      </ul>
    </details>
  );
}

function Queue({ m }: { readonly m: DeskModel }) {
  const d = m.desk;
  const list = rowsOf(d, m.tab);
  return (
    <section className="dq" aria-label="Queue">
      <Head m={m} />
      {(m.tab === 'all' || m.tab === 'mentioned') && d.mentioned.length ? (
        <p className="dq-filter">
          {m.tab === 'mentioned' ? (
            <>
              <a className="link" href="/">
                <Icon name="left" size={12} />
                Everything that waits
              </a>
              <span>{plural(d.mentioned.length, 'mention')}, no reply needed</span>
            </>
          ) : (
            <a className="link" href={deskHref('mentioned')}>
              <Icon name="at" size={12} />
              Mentions, no reply needed {d.mentioned.length}
            </a>
          )}
        </p>
      ) : null}
      {m.tab === 'mentioned' ? (
        <ol className="dq-list" aria-label="Mentions, no reply needed">
          {list.map((r) => (
            <Row key={r.id} r={r} tab={m.tab} open={m.open} />
          ))}
        </ol>
      ) : (
        LANES.filter((l) => m.tab === 'all' || m.tab === l).map((l) => <LaneGroup key={l} lane={l} rows={list.filter((r) => r.lane === l)} tab={m.tab} open={m.open} />)
      )}
      {list.length ? null : <p className="dq-none">{m.tab === 'all' ? 'Nothing waits on you.' : m.tab === 'mentioned' ? 'No mentions here.' : `Nothing to ${LANE_WORD[m.tab].toLowerCase()}.`}</p>}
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
      {m.load ? (
        <p className={`dq-load${m.load.over ? ' over' : ''}`} title="Your open items, against how fast you usually finish.">
          {`Your load: ${m.load.text}${m.load.over ? '. More than you usually finish soon.' : ''}`}
        </p>
      ) : null}
    </section>
  );
}

/** A button that posts once, then reads the page again; it says why when it fails. */
function PostButton({ api, label, className }: { readonly api: string; readonly label: string; readonly className: string }) {
  const { refresh, say } = useActs();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={className}
      disabled={busy}
      onClick={() => {
        setBusy(true);
        send('POST', api, {})
          .then(() => refresh())
          .catch((e: Error) => say(e.message || 'That did not work.'))
          .finally(() => setBusy(false));
      }}
    >
      {label}
    </button>
  );
}

function RunRow({ r }: { readonly r: JobRun }) {
  const s = stateWord(r.state);
  return (
    <li className="dj-run">
      <span className="dj-top">
        {r.open ? (
          <a className="link" href={r.open}>
            <b>{r.template}</b>
          </a>
        ) : (
          <b>{r.template}</b>
        )}
        <span className={`pill${s.tone ? ` ${s.tone}` : ''}`}>{s.word}</span>
        <Ago at={r.at} />
      </span>
      {r.made.length || r.moved || r.report ? (
        <span className="dj-made">
          {r.made.map((x) => (
            <a key={x.href} className="link" href={x.href}>
              {x.title}
            </a>
          ))}
          {r.moved ? <span className="dj-n">{`${r.moved} ${r.moved === 1 ? 'move' : 'moves'}`}</span> : null}
          {r.report ? (
            <a className="link" href={r.report}>
              Report
            </a>
          ) : null}
        </span>
      ) : null}
      <span className="dj-acts">
        <AskButton about={{ run: r.run }} small />
      </span>
    </li>
  );
}

function ActRow({ a }: { readonly a: JobAct }) {
  const api = `/api/v1/desk/acts/${encodeURIComponent(a.id)}`;
  return (
    <li className="dj-act">
      <span className="dj-top">
        <a className="link" href={a.href}>
          {a.title}
        </a>
        <Ago at={a.at} />
      </span>
      <span className="dj-by">{a.template}</span>
      <span className="dj-acts">
        {a.undo ? <PostButton api={`${api}/undo`} label="Undo" className="btn sm" /> : null}
        <PostButton api={`${api}/dismiss`} label="Dismiss" className="btn sm ghost" />
      </span>
    </li>
  );
}

/** What jobs did for the reader (VAN-5022); nothing at all when there is nothing to show. */
function Jobs({ j }: { readonly j: DeskModel['jobs'] }) {
  if (!j.runs.length && !j.acts.length) return null;
  return (
    <section className="dj" aria-labelledby="dj-h">
      <header className="df-head">
        <Icon name="clock" size={16} />
        <h2 id="dj-h">Your jobs</h2>
      </header>
      {j.acts.length ? (
        <>
          <h3 className="df-sub">Done for you</h3>
          <ul className="dj-list">
            {j.acts.map((a) => (
              <ActRow key={a.id} a={a} />
            ))}
          </ul>
        </>
      ) : null}
      {j.runs.length ? (
        <>
          <h3 className="df-sub">Runs since you last looked</h3>
          <ul className="dj-list">
            {j.runs.map((r) => (
              <RunRow key={r.run} r={r} />
            ))}
          </ul>
          <PostButton api="/api/v1/desk/look" label="Mark seen" className="btn sm ghost dj-seen" />
        </>
      ) : null}
    </section>
  );
}

/** The Floor column: the reader's agents at work now, then the ones that stopped before they finished. */
function Floor({ m }: { readonly m: DeskModel }) {
  const f = m.floor;
  const spend = spendOf([...f.working, ...f.stopped])
    .map((x) => money(x.amount, x.currency))
    .join(', ');
  return (
    <aside className="df" aria-label="Floor">
      <Jobs j={m.jobs} />
      <header className="df-head">
        <Icon name="floor" size={16} />
        <h2>Floor</h2>
        <span>{f.working.length ? `${f.working.length} at work` : 'nobody at work'}</span>
        {spend ? <span className="df-spend">{spend}</span> : null}
        <a className="link" href={RAIL.floor}>
          All runs
        </a>
      </header>
      {f.working.length ? (
        <div className="fcards">
          {f.working.map((r) => (
            <FloorCard key={r.id} r={r} reader={m.reader} />
          ))}
        </div>
      ) : null}
      {f.stopped.length ? (
        <>
          <h3 className="df-sub">Stopped before it finished</h3>
          <div className="fcards">
            {f.stopped.map((r) => (
              <FloorCard key={r.id} r={r} reader={m.reader} />
            ))}
          </div>
        </>
      ) : null}
      {!f.working.length && !f.stopped.length ? <p className="df-none">No agents are working. Open an item and hand it to an agent.</p> : null}
    </aside>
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
      <div className="ds" id="desk-stage" aria-live="polite">
        {said ? <SaidLine said={said} onClose={() => setSaid(null)} /> : null}
        <DeskStage at={m.stage} onDone={done} />
      </div>
      <Queue m={m} />
      <Floor m={m} />
    </div>
  );
}
