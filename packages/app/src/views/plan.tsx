/**
 * A plan's page (VAN-3211; plan-page.ts builds it): its work in the order
 * its person gave, whether it fits, the backlog it fills from, and the
 * plans beside it. Each open row says whether it starts at once or what it
 * waits on (plan-waits.tsx). A row is dragged to a new place; a backlog card is
 * dragged in at any place or added last with +; a key, a title, or a query
 * is typed into Add work. Only a person runs, stops, closes, or reopens it.
 */
import { Fragment, useState, type DragEvent, type FormEvent, type ReactNode } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { PlanCard, PlanMove, PlanRow } from '../../../hub/src/web/plan-page.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { Face, PageHeader } from '../kit/marks.tsx';
import { Icon } from '../kit/icon.tsx';
import { whoName } from '../lib/people.ts';
import { Starts, Waits } from './plan-waits.tsx';

type Plan = ViewOf<'plan'>;

/** The backlog cards drawn before a filter is typed; a filter reads every card the page holds. */
const BACKLOG_CARDS = 6;
const STATE_WORD = { draft: 'Draft', running: 'Running', closed: 'Closed' } as const;
const KEY = /^[A-Za-z][A-Za-z0-9]*-\d+$/;
/** Where a drop lands: before or after a row, or last. */
type Spot = { readonly before: string } | { readonly after: string } | 'last';

export const Type = ({ t }: { readonly t?: string | undefined }) => (t ? <span className={`pl-typ ${t.toLowerCase()}`}>{t.charAt(0).toUpperCase() + t.slice(1)}</span> : <span />);

export function Feature({ r }: { readonly r: PlanRow }) {
  if (!r.feature) return <span className="pl-feat none">no feature</span>;
  return (
    <span className="pl-feat">
      {r.feature.domain} › <b>{r.feature.name}</b>
    </span>
  );
}

/** A plan's moves as buttons. Stop and Reopen ask for a note first. */
function Moves({ plan, moves, small, primary }: { readonly plan: string; readonly moves: readonly PlanMove[]; readonly small?: boolean; readonly primary?: boolean }) {
  const w = useWrite();
  const [noting, setNoting] = useState<PlanMove | null>(null);
  const to = (m: PlanMove): string => (m === 'run' ? 'running' : m === 'close' ? 'closed' : 'draft');
  const go = (m: PlanMove, note?: string): void => void w.run('POST', `/api/v1/items/${encodeURIComponent(plan)}/move`, { to: to(m), ...(note ? { note } : {}) });
  const sm = small ? ' sm' : '';
  if (noting) {
    const submit = (e: FormEvent<HTMLFormElement>): void => {
      e.preventDefault();
      const note = String(new FormData(e.currentTarget).get('note') ?? '').trim();
      if (note) go(noting, note);
    };
    return (
      <form className="pl-note" onSubmit={submit}>
        <input className="field" name="note" autoFocus required placeholder={noting === 'stop' ? 'Why it stops' : 'Why it opens again'} aria-label="Note" />
        <button type="submit" className={`btn${sm} primary`} disabled={w.busy}>
          {noting === 'stop' ? 'Stop' : 'Reopen'}
        </button>
        <button type="button" className={`btn${sm} ghost`} onClick={() => setNoting(null)}>
          Cancel
        </button>
        <WriteError text={w.error} />
      </form>
    );
  }
  return (
    <>
      {moves.includes('run') ? (
        <button type="button" className={`btn${sm}${primary !== false ? ' primary' : ''}`} disabled={w.busy} onClick={() => go('run')}>
          ▶ Run
        </button>
      ) : null}
      {moves.includes('stop') ? (
        <button type="button" className={`btn${sm}`} disabled={w.busy} onClick={() => setNoting('stop')}>
          Stop
        </button>
      ) : null}
      {moves.includes('close') && !moves.includes('run') ? (
        <button type="button" className={`btn${sm}`} disabled={w.busy} onClick={() => go('close')}>
          Close
        </button>
      ) : null}
      {moves.includes('reopen') ? (
        <button type="button" className={`btn${sm} ghost`} disabled={w.busy} onClick={() => setNoting('reopen')}>
          Reopen
        </button>
      ) : null}
      <WriteError text={w.error} />
    </>
  );
}

function Header({ m }: { readonly m: Plan }) {
  const w = useWrite();
  const sub: ReactNode[] = [
    m.space,
    m.owner ? (
      <>
        <Face who={m.owner} /> {whoName(m.owner)}
      </>
    ) : null,
    m.dates,
    m.cadence,
    <a href={m.edit}>{m.key}</a>,
  ].filter(Boolean);
  return (
    <div className="pl-head">
      <PageHeader
        tile={{ form: 'work' }}
        title={m.title}
        sub={sub}
        actions={
          <span className="pl-acts">
            <span className={`pl-pill ${m.state}`}>{STATE_WORD[m.state]}</span>
            {m.again ? (
              <button type="button" className="btn ghost" disabled={w.busy} title="The hub works out the waits and the order again, and the planner reads it once more. What a person set stays." onClick={() => void w.run('PUT', '/api/v1/items', { item: m.key, workout: true })}>
                Work it out again
              </button>
            ) : null}
            <a className="btn" href={m.edit}>
              Edit
            </a>
            <Moves plan={m.key} moves={m.moves} />
          </span>
        }
      />
      {m.goal ? <div className="pl-goal">Goal: {m.goal}</div> : null}
      <div className="pl-fit">
        {m.fit.fits === undefined ? <span className="pl-ok none">{m.fit.head}</span> : <span className={`pl-ok${m.fit.fits ? '' : ' over'}`}>
          <span className="pl-dot" />
          {m.fit.head}
        </span>}
        <span>{m.fit.hours}</span>
        {m.fit.from ? (
          <>
            <span className="pl-sep">·</span>
            <span className="pl-from">{m.fit.from}</span>
          </>
        ) : null}
        {m.graph ? (
          <>
            <span className="pl-sep">·</span>
            <span className="pl-graph">{m.graph}</span>
          </>
        ) : null}
      </div>
      <WriteError text={w.error} />
    </div>
  );
}

/** The plan's rows: dragged to a new place, and a backlog card dropped in at any place. */
function Rows({ m }: { readonly m: Plan }) {
  const w = useWrite();
  const [spot, setSpot] = useState<Spot | null>(null);
  const [adding, setAdding] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const place = (key: string, at: Spot): void => void w.run('PUT', '/api/v1/items', { item: key, plan: m.key, ...(at === 'last' ? {} : { place: at }) });
  const over = (e: DragEvent<HTMLElement>, at: Spot): void => {
    if (!m.fills) return;
    e.preventDefault();
    setSpot(at);
  };
  const drop = (e: DragEvent<HTMLElement>): void => {
    e.preventDefault();
    const key = e.dataTransfer.getData('text/x-item');
    const at = spot;
    setSpot(null);
    if (key && at && !('before' in (at as object) && (at as { before: string }).before === key) && !('after' in (at as object) && (at as { after: string }).after === key)) place(key, at);
  };
  const rowOver = (e: DragEvent<HTMLElement>, key: string): void => {
    const box = e.currentTarget.getBoundingClientRect();
    over(e, e.clientY < box.top + box.height / 2 ? { before: key } : { after: key });
  };
  const line = (key: string, side: 'before' | 'after'): boolean => !!spot && spot !== 'last' && side in spot && (spot as Record<string, string>)[side] === key;
  const add = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const t = adding.trim();
    if (!t) return;
    const done = (): void => setAdding('');
    if (KEY.test(t)) void w.run('PUT', '/api/v1/items', { item: t.toUpperCase(), plan: m.key }).then((ok) => ok && done());
    else if (/\w:\s*\S/.test(t)) void w.run('POST', '/api/v1/items/command', { command: `${t} | plan: ${m.key}` }).then((ok) => ok && done());
    else if (m.adds) void w.run('PUT', '/api/v1/items', { kind: m.adds, title: t, plan: m.key }).then((ok) => ok && done());
    else w.fail('Type a key or a query: this space has no list to make new work in.');
  };
  return (
    <div className="pl-list" onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setSpot(null)} onDrop={drop}>
      <div className="pl-lh">
        <span />
        <span className="pl-lbl">#</span>
        <span className="pl-lbl">Type</span>
        <span className="pl-lbl">Key</span>
        <span className="pl-lbl">Title</span>
        <span className="pl-lbl">Domain › Feature</span>
        <span className="pl-lbl">Starts</span>
        <span />
        <span className="pl-lbl pl-num">Size</span>
      </div>
      {m.rows.map((r, i) => (
        <Fragment key={r.key}>
        <div
          className={`pl-r${r.done ? ' done' : ''}${line(r.key, 'before') ? ' pl-drop-before' : ''}${line(r.key, 'after') ? ' pl-drop-after' : ''}`}
          draggable={m.fills}
          onDragStart={(e) => {
            e.dataTransfer.setData('text/x-item', r.key);
            e.dataTransfer.effectAllowed = 'move';
          }}
          onDragOver={(e) => rowOver(e, r.key)}
        >
          <span className="pl-hd" aria-hidden="true">
            {m.fills ? <Icon name="grip" size={14} /> : null}
          </span>
          <span className="pl-rk">{i + 1}</span>
          <Type t={r.type} />
          <a className="pl-key" href={r.url}>
            {r.key}
          </a>
          <a className="pl-ti" href={r.url}>
            {r.title}
          </a>
          <Feature r={r} />
          <Starts r={r} state={m.state} open={open === r.key} toggle={() => setOpen(open === r.key ? null : r.key)} />
          <span>{r.owner ? <Face who={r.owner} /> : null}</span>
          <span className="pl-sz">{r.size ?? ''}</span>
        </div>
        {open === r.key && r.starts ? <Waits r={r} plan={m.key} state={m.state} fills={m.fills} rows={m.rows} /> : null}
        </Fragment>
      ))}
      {m.fills ? (
        <form className={`pl-add${spot === 'last' ? ' pl-drop-before' : ''}`} onSubmit={add} onDragOver={(e) => over(e, 'last')}>
          <span className="pl-plus" aria-hidden="true">
            +
          </span>
          <input className="pl-in" value={adding} onChange={(e) => setAdding(e.target.value)} placeholder="Add work: type a title or a key, or paste a query" aria-label="Add work" />
          <span className="pl-hint">Drag a row to change the order. It picks which free item starts first.</span>
        </form>
      ) : null}
      <WriteError text={w.error} />
    </div>
  );
}

/** The two other ways in: the Plan menu on any list's selection, and a search ended with a plan. */
function Ways({ m }: { readonly m: Plan }) {
  const w = useWrite();
  const [q, setQ] = useState('');
  const run = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    if (q.trim()) void w.run('POST', '/api/v1/items/command', { command: `${q.trim()} | plan: ${m.key}` }).then((ok) => ok && setQ(''));
  };
  return (
    <div className="pl-ways">
      <div className="pl-way">
        <div className="pl-lbl">Pick and add, from any list</div>
        <div className="pl-bulk" aria-hidden="true">
          <b>3 selected</b>
          <span className="btn sm">Plan ▾</span>
          <span className="btn sm">Owner ▾</span>
          <span className="btn sm">Type ▾</span>
          <span className="pl-x">✕</span>
        </div>
        <div className="pl-menu" aria-hidden="true">
          {m.menu.map((p) => (
            <div key={p.title} className={p.title === m.title ? 'on' : ''}>
              <span>{p.title}</span>
              <span>{p.state}</span>
            </div>
          ))}
          <div>
            <span>No plan</span>
            <span />
          </div>
        </div>
      </div>
      <div className="pl-way">
        <div className="pl-lbl">End a search with a plan</div>
        <form className="pl-q" onSubmit={run}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="type: bug state: open" aria-label="A search whose items join the plan" disabled={!m.fills} />
          <span className="pl-pipe">|</span>
          <span>plan: {m.title}</span>
        </form>
        <div className="pl-small">Adds every item the search finds, in key order, each last. One undo takes them all back out.</div>
        <WriteError text={w.error} />
      </div>
    </div>
  );
}

function Backlog({ m }: { readonly m: Plan }) {
  const w = useWrite();
  const [filter, setFilter] = useState('');
  const f = filter.trim().toLowerCase();
  const shown = f ? m.backlog.rows.filter((r) => [r.key, r.title, r.type ?? '', r.feature?.domain ?? '', r.feature?.name ?? ''].some((x) => x.toLowerCase().includes(f))) : m.backlog.rows.slice(0, BACKLOG_CARDS);
  return (
    <aside className="pl-side" aria-label="Backlog">
      <div className="pl-sh">
        <b>Backlog</b>
        <span className="pl-mono">{m.backlog.total} not in a plan</span>
      </div>
      <input className="pl-f" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="⌕ Filter, or group by feature" aria-label="Filter the backlog" />
      {shown.map((r) => (
        <div
          key={r.key}
          className={r.type ? 'pl-b' : 'pl-b pl-nt'}
          draggable={m.fills}
          onDragStart={(e) => {
            e.dataTransfer.setData('text/x-item', r.key);
            e.dataTransfer.effectAllowed = 'copyMove';
          }}
        >
          <span className="pl-hd" aria-hidden="true">
            {m.fills ? <Icon name="grip" size={14} /> : null}
          </span>
          {r.type ? <Type t={r.type} /> : null}
          <div className="pl-bt">
            <div>
              <a className="pl-key" href={r.url}>
                {r.key}
              </a>{' '}
              {r.title}
            </div>
            <Feature r={r} />
          </div>
          {m.fills ? (
            <button type="button" className="pl-addb" aria-label={`Add ${r.key} to the plan, last`} disabled={w.busy} onClick={() => void w.run('PUT', '/api/v1/items', { item: r.key, plan: m.key })}>
              +
            </button>
          ) : (
            <span />
          )}
        </div>
      ))}
      <div className="pl-small">Drag a card into the plan at any place, or press + to add it last.</div>
      <WriteError text={w.error} />
    </aside>
  );
}

function Strip({ plans }: { readonly plans: readonly PlanCard[] }) {
  return (
    <div className="pl-states">
      {plans.map((c) => (
        <div key={c.key} className={`pl-st${c.self ? ' self' : ''}`}>
          <div className="pl-hl">
            <a className="pl-stt" href={c.url}>
              {c.title}
            </a>
            <span className={`pl-pill ${c.state}`}>{STATE_WORD[c.state]}</span>
            <span className="pl-acts">
              <Moves plan={c.key} moves={c.moves} small />
            </span>
          </div>
          <p>{c.line}</p>
        </div>
      ))}
    </div>
  );
}

export function PlanView({ view: m }: { readonly view: Plan }) {
  return (
    <div className="pl-page">
      <Header m={m} />
      <div className="pl-grid">
        <div>
          <Rows m={m} />
          <Ways m={m} />
        </div>
        <Backlog m={m} />
      </div>
      <Strip plans={m.plans} />
    </div>
  );
}
