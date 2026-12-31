/**
 * The Work tab's bars (work-bulk.ts, work-saved.ts, work-facets.ts,
 * work-board-views.ts): the views across the top, each with how many it
 * holds, and Save view, which keeps the query in force as the reader's own
 * view or shares it with the space; the one query bar, its clauses as chips
 * in a person's words; the facets, each a menu that writes one clause; the
 * bar above a board, which picks a shared view, toggles Mine, and lets an
 * author save or remove a view; and the bar of acts on the picked rows,
 * which sends one call per row through the same gate as a single move and
 * says which landed and which were refused.
 */
import { WriteError } from '../kit/controls.tsx';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { BulkBar, FilterBar } from '../../../hub/src/web/work-bulk.ts';
import type { ListRow } from '../../../hub/src/web/list/model.ts';
import { itemCalls, useBulk } from './bulk-acts.ts';
import { PlanPop } from './plan-pop.tsx';
import type { WorkViews } from '../../../hub/src/web/work-saved.ts';
import type { Facet } from '../../../hub/src/web/work-facets.ts';
import type { BoardBar } from '../../../hub/src/web/work-board-views.ts';
import { DisplayPop, MenuButton } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { send } from '../lib/api.ts';
import { here, navigate } from '../lib/router.ts';
import { MarkView } from './list/cells.tsx';
import { useListFilter } from '../frame/list-filter.ts';

/** A slug made from a view's name. */
const slugOf = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);

/** Saves the query in force as a view: the reader's own, or shared with the space for everyone who opens its Work tab. */
/** Save view; `fold` lets a phone show it as a bookmark alone, its words kept for a screen reader. */
export function SaveView({ s, fold }: { readonly s: NonNullable<WorkViews['save']>; readonly fold?: true }) {
  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState('');
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const name = String(data.get('name') ?? '').trim();
    const slug = slugOf(name);
    if (!slug) return setSaid('Give it a name with a letter or a digit.');
    const share = data.get('share') === 'space' && s.space ? { space: s.space.slug } : {};
    send<{ url?: string }>('PUT', `/api/v1/queries/${encodeURIComponent(slug)}`, { name, query: s.query, ...share })
      .then(() => {
        const u = new URL(here(), location.origin);
        u.searchParams.set('query', `saved: ${slug}`);
        navigate(`${u.pathname}${u.search}`);
      })
      .catch((err: unknown) => setSaid(err instanceof Error ? err.message : 'It was not saved.'));
  };
  if (!open)
    return (
      <button type="button" className={`btn ghost sm${fold ? ' wk-keep' : ''}`} onClick={() => setOpen(true)}>
        {fold ? <Icon name="bookmark" size={14} /> : null}
        <span className="wk-keep-l">Save view</span>
      </button>
    );
  return (
    <form className="wk-save" aria-label="Save this view" onSubmit={submit}>
      <input className="field" name="name" placeholder="Name the view" aria-label="Name for the view" required autoFocus />
      {s.space ? (
        <select className="field" name="share" aria-label="Who sees it" defaultValue="me">
          <option value="me">Just me</option>
          <option value="space">Share with {s.space.name}</option>
        </select>
      ) : null}
      <button className="btn sm">Save</button>
      <button type="button" className="btn ghost sm" onClick={() => setOpen(false)}>
        Cancel
      </button>
      {said ? (
        <span className="wq-say" role="status">
          {said}
        </span>
      ) : null}
    </form>
  );
}

/** The views across the top: the hub's, each with how many it holds, then the saved ones, then Save view. On a phone they fold to one menu. */
export function ViewsStrip({ v, after }: { readonly v: WorkViews; readonly after?: ReactNode }) {
  const all = [...v.built, ...v.saved];
  const on = all.find((l) => l.on);
  const link = (l: WorkViews['built'][number]) => (
    <a key={l.href} href={l.href} {...(l.on ? { 'aria-current': 'page' as const } : {})}>
      {l.text}
      {l.shared ? <em>shared</em> : null}
      {l.n !== undefined ? <i>{l.n.toLocaleString('en-US')}</i> : null}
    </a>
  );
  return (
    <div className="wv-at">
      <nav className="wv" aria-label="Views">
        {v.built.map(link)}
        {v.saved.length ? <span className="wv-rule" aria-hidden="true" /> : null}
        {v.saved.map(link)}
      </nav>
      {after}
      <div className="wv-ph">
        <MenuButton label="Views" ariaLabel="Views" align="left" current={on ? `${on.text}${on.n !== undefined ? ` ${on.n.toLocaleString('en-US')}` : ''}` : 'Your query'} items={all.map((l) => ({ label: l.text, href: l.href, checked: l.on, ...(l.n !== undefined ? { count: l.n } : {}) }))} />
      </div>
    </div>
  );
}

/** The views down the left, for the goals place: the views the hub keeps with their counts, then the saved ones. */
export function ViewsAside({ v }: { readonly v: WorkViews }) {
  const list = (links: WorkViews['built']) => (
    <ul>
      {links.map((l) => (
        <li key={l.href}>
          <a href={l.href} {...(l.on ? { 'aria-current': 'page' as const } : {})}>
            <span>{l.text}</span>
            {l.shared ? <em>shared</em> : null}
            {l.n !== undefined ? <i>{l.n}</i> : null}
          </a>
        </li>
      ))}
    </ul>
  );
  return (
    <nav className="wk-views" aria-label="Views">
      <div>
        <h3>Views</h3>
        {list(v.built)}
      </div>
      {v.saved.length ? (
        <div>
          <h3>Saved</h3>
          {list(v.saved)}
        </div>
      ) : null}
    </nav>
  );
}

/** The facets: each a menu of the choices for one field, with how many each holds; a pick writes its clause into the query. */
export function Facets({ facets }: { readonly facets: readonly Facet[] }) {
  return (
    <span className="wk-facets" role="group" aria-label="Narrow the list">
      {facets.map((f) => (
        <MenuButton
          key={f.label}
          label={f.label}
          ariaLabel={f.label}
          align="left"
          current={
            <>
              <Icon name={f.icon} size={14} />
              {f.on ? <b title={`${f.label}: ${f.on}`}>{f.label}</b> : f.label}
            </>
          }
          items={f.items.map((i) => ({ label: i.label, href: i.href, checked: i.checked, ...(i.n !== undefined ? { count: i.n } : {}), ...(i.lead ? { lead: <MarkView m={i.lead} /> } : {}) }))}
        />
      ))}
    </span>
  );
}

/** The query in force as chips, each removed by its ×, or taken back into the input by a click to change it; the input adds to them. At the right, how many the list holds. `focus` when a press opened the bar, so what the reader types next goes into it. */
export function FilterBarView({ f, count, after, focus }: { readonly f: FilterBar; readonly count?: string; readonly after?: ReactNode; readonly focus?: boolean }) {
  // The palette's Tab narrows this list (VAN-5044).
  useListFilter(f);
  const [chips, setChips] = useState<readonly string[]>(f.tokens.map((t) => t.text));
  const [typed, setTyped] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const go = (query: string): void => {
    const p = new URLSearchParams(f.keep);
    p.set('query', query);
    navigate(`${f.action}?${p.toString()}`);
  };
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    go([...chips, typed.trim()].filter(Boolean).join(' '));
  };
  const edit = (i: number): void => {
    setTyped(chips[i] ?? '');
    setChips(chips.filter((_, j) => j !== i));
    input.current?.focus();
  };
  const shown = f.tokens.filter((t) => chips.includes(t.text));
  return (
    <div className="work-bar" id="work-bar" role="search">
      <form className="wf" aria-label="Filter the items" onSubmit={submit}>
        <div className="wq">
          <span className="wq-ic" aria-hidden="true">
            <Icon name="search" size={14} />
          </span>
          {shown.map((t) => (
            <span key={t.text} className="wq-chip">
              <button type="button" className="wq-t" title="Change this filter" onClick={() => edit(chips.indexOf(t.text))}>
                {t.field ? (
                  <>
                    <i>{`${t.not ? 'not ' : ''}${(t.label ?? t.field).toLowerCase()}:`}</i> {t.shown ?? t.value}
                  </>
                ) : (
                  t.value
                )}
              </button>
              <a className="wq-x" href={t.drop} aria-label={`Remove ${t.text}`}>
                <Icon name="close" size={12} />
              </a>
            </span>
          ))}
          <label className="wq-in">
            <span className="sr-only">Query</span>
            <input ref={input} autoFocus={focus} className="field" id="wq" name="query" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={shown.length ? 'Search, or add a filter' : f.hint} aria-label="Search or filter the list" spellCheck={false} />
          </label>
          {count ? <span className="wq-n">{count}</span> : null}
          {f.clear ? (
            <a className="btn ghost sm" href={f.clear}>
              Clear
            </a>
          ) : null}
        </div>
      </form>
      {after}
      {f.menus.map((m) => (
        <MenuButton key={m.label} label={m.items.find((i) => i.checked)?.label ?? m.label} ariaLabel={m.label} align="left" items={m.items.map((i) => ({ label: i.label, href: i.href, ...(i.lead ? { lead: <MarkView m={i.lead} /> } : {}) }))} />
      ))}
      <WriteError text={f.error ?? null} />
    </div>
  );
}

/** The filter behind one button, for a line of controls with no room for the bar: the bar, and what else narrows the list, open under it. The button says how many filters are on; `bare` leaves it its icon. */
export function FilterPop({ f, bare, count, children }: { readonly f: FilterBar; readonly bare?: true; readonly count?: string; readonly children?: ReactNode }) {
  const n = f.tokens.length;
  return (
    <div className={`fpop${bare ? ' bare' : ''}`}>
      <DisplayPop label={n ? `Filter, ${n} on` : 'Filter'} icon="filter">
        <div className="fpop-in">
          <FilterBarView key={f.query} f={f} {...(count ? { count } : {})} />
          {children}
        </div>
      </DisplayPop>
    </div>
  );
}

/** Opens the board on a view by its id: `all` for the whole board. */
function goView(id: string): void {
  const u = new URL(here(), location.origin);
  u.searchParams.set('bv', id);
  navigate(`${u.pathname}${u.search}`);
}

export function BoardBarView({ b, say }: { readonly b: BoardBar; readonly say: (text: string) => void }) {
  const save = (): void => {
    if (!b.save) return;
    const name = (prompt('Name this view. Everyone who opens this board can pick it.') ?? '').trim();
    if (!name) return;
    const id =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'view';
    send('PUT', `${b.save.api}/views/${id}`, { name, ...b.save.now })
      .then(() => goView(id))
      .catch((e: unknown) => say(e instanceof Error ? e.message : 'That view was not saved.'));
  };
  const remove = (): void => {
    if (!b.remove || !confirm(`Remove the view ${b.remove.name} for everyone?`)) return;
    send('DELETE', b.remove.url)
      .then(() => goView('all'))
      .catch((e: unknown) => say(e instanceof Error ? e.message : 'That view was not removed.'));
  };
  return (
      <div className="bv-bar" role="group" aria-label="Board views">
        <MenuButton label={b.label} ariaLabel="Shared views of this board" align="left" items={b.views} />
        {b.said ? <span className="bv-said">{b.said}</span> : null}
        {b.save ? (
          <button type="button" className="btn sm" onClick={save}>
            Save as a view
          </button>
        ) : null}
        {b.remove ? (
          <button type="button" className="btn sm" onClick={remove}>
            Remove view
          </button>
        ) : null}
      </div>
  );
}

/** The bar of acts on the picked rows: move, assign, delegate to agents, and set a label. It floats at the foot of the page while rows are picked. */
export function BulkBarView({ b: all, picked, clear, rows }: { readonly b: BulkBar; readonly picked: readonly string[]; readonly clear: () => void; readonly rows: readonly ListRow[] }) {
  const rowOf = (key: string): ListRow | undefined => rows.find((r) => r.key === key);
  const kinds = new Set(picked.map((k) => rowOf(k)?.groups['kind']));
  const one = kinds.size === 1 ? [...kinds][0] : undefined;
  const b = (one && all.byKind?.[one]) || all;
  const [note, setNote] = useState('');
  const [owner, setOwner] = useState('');
  const [label, setLabel] = useState('');
  const [value, setValue] = useState('');
  const { busy, said, say, each, makePlan } = useBulk(clear);
  const setLabels = (): void => (label ? void each(picked, (k) => itemCalls.label(k, label, value, b.numeric)) : say('Pick a label first.'));
  return (
    <form className="wb" aria-label="Act on the selected items" hidden={!picked.length} onSubmit={(e) => e.preventDefault()}>
      <b className="wb-n" aria-live="polite">
        {picked.length} selected
      </b>
      {b.states.length ? (
        <DisplayPop label="Move to" icon="arrow">
          <div className="wb-pop">
            <input className="field" placeholder="Note, if the move needs one" aria-label="Note for the move" value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="wb-to">
              {b.states.map((x) => (
                <button key={x.value} type="button" className="btn sm" disabled={busy} onClick={() => void each(picked, (k) => itemCalls.move(k, x.value, note))}>
                  {x.label}
                </button>
              ))}
            </div>
          </div>
        </DisplayPop>
      ) : null}
      {b.plans ? (
        <DisplayPop label="Plan" icon="calendar">
          <PlanPop b={b} picked={picked} rowOf={rowOf} busy={busy} add={(plan, keys) => void each(keys, (k) => itemCalls.plan(k, plan))} make={(at, title, dates, keys) => void makePlan(at, title, dates, keys)} out={() => void each(picked, (k) => itemCalls.plan(k, ''))} />
        </DisplayPop>
      ) : null}
      <DisplayPop label="Owner" icon="user">
        <div className="wb-pop">
          <input className="field" placeholder="me, an email, or team:slug" aria-label="New owner" value={owner} onChange={(e) => setOwner(e.target.value)} />
          <button className="btn sm primary" type="button" disabled={busy} onClick={() => void each(picked, (k) => itemCalls.assign(k, owner))}>
            Assign
          </button>
        </div>
      </DisplayPop>
      {b.types?.length ? (
        <DisplayPop label="Type" icon="type">
          <div className="wb-pop">
            <div className="wb-to">
              {b.types.map((t) => (
                <button key={t} type="button" className="btn sm" disabled={busy} onClick={() => void each(picked, (k) => itemCalls.type(k, t))}>
                  {t.charAt(0).toUpperCase() + t.slice(1)}
                </button>
              ))}
            </div>
          </div>
        </DisplayPop>
      ) : null}
      {b.labels.length ? (
        <DisplayPop label="Label" icon="flag">
          <div className="wb-pop">
            <MenuButton label="Label" ariaLabel="Label to set" items={b.labels.map((l) => ({ ...l, checked: l.value === label }))} onPick={setLabel} />
            <input className="field" placeholder="Value, empty to clear" aria-label="Label value" value={value} onChange={(e) => setValue(e.target.value)} />
            <button className="btn sm primary" type="button" disabled={busy} onClick={setLabels}>
              Set
            </button>
          </div>
        </DisplayPop>
      ) : null}
      {b.hand ? (
        <button className="btn sm" type="button" disabled={busy} title={`${b.hand.name} picks them up and starts`} onClick={() => void each(picked, (k) => itemCalls.delegate(k, b.hand?.agent ?? true))}>
          <Icon name="bot" size={14} />
          Hand to an agent
        </button>
      ) : null}
      <button className="ib" type="button" aria-label="Clear the selection" onClick={clear}>
        <Icon name="close" size={14} />
      </button>
      <p className="wb-say" role="status">
        {said}
      </p>
    </form>
  );
}
