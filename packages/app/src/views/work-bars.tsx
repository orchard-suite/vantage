/**
 * The Work tab's bars (work-bulk.ts, work-saved.ts, work-board-views.ts):
 * the one filter bar, its query as chips that narrow as a plain address;
 * the views down the left, and Save view, which keeps the query in force
 * as the reader's own view or shares it with the space; the bar above a board, which picks a shared view, toggles
 * Mine, and lets an author save or remove a view; and the bar of acts on
 * the picked rows, which sends one call per row through the same gate as a
 * single move and says which landed and which were refused.
 */
import { useRef, useState, type FormEvent } from 'react';
import type { BulkBar, FilterBar } from '../../../hub/src/web/work-bulk.ts';
import type { WorkViews } from '../../../hub/src/web/work-saved.ts';
import type { BoardBar } from '../../../hub/src/web/work-board-views.ts';
import { MenuButton } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { here, navigate } from '../lib/router.ts';
import { MarkView } from './list/cells.tsx';
import { useListFilter } from '../frame/list-filter.ts';

/** A slug made from a view's name. */
const slugOf = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);

/** Saves the query in force as a view: the reader's own, or shared with the space for everyone who opens its Work tab. */
export function SaveView({ s }: { readonly s: NonNullable<WorkViews['save']> }) {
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
      <button type="button" className="btn ghost sm" onClick={() => setOpen(true)}>
        Save view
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

/** The views down the left: the four the hub keeps with their counts, then the saved ones. */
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

/** The query in force as chips, each removed by its ×, or taken back into the input by a click to change it; the input adds to them. */
export function FilterBarView({ f }: { readonly f: FilterBar }) {
  // The palette's Tab narrows this list (VAN-5044).
  useListFilter(f);
  const [chips, setChips] = useState<readonly string[]>(f.tokens.map((t) => t.text));
  const [typed, setTyped] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const go = (query: string): void => {
    const p = new URLSearchParams(f.keep);
    if (query) p.set('query', query);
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
          {shown.map((t) => (
            <span key={t.text} className="wq-chip">
              <button type="button" className="wq-t" title="Change this filter" onClick={() => edit(chips.indexOf(t.text))}>
                {t.field ? (
                  <>
                    <i>{t.not ? `not ${t.field}` : t.field}</i> {t.value}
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
            <input ref={input} className="field" id="wq" name="query" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={f.hint} spellCheck={false} />
          </label>
        </div>
      </form>
      {f.menus.map((m) => (
        <MenuButton key={m.label} label={m.items.find((i) => i.checked)?.label ?? m.label} ariaLabel={m.label} align="left" items={m.items.map((i) => ({ label: i.label, href: i.href, ...(i.lead ? { lead: <MarkView m={i.lead} /> } : {}) }))} />
      ))}
      {f.clear ? (
        <a className="btn ghost sm" href={f.clear}>
          Clear
        </a>
      ) : null}
      {f.error ? (
        <p className="wq-err" role="alert">
          {f.error}
        </p>
      ) : null}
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
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'view';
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
      <a className="chip" href={b.mine.href} aria-pressed={b.mine.on}>
        Mine
      </a>
      <span className="bv-said">{b.said}</span>
      <span className="sp" />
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

type BulkAct = 'move' | 'assign' | 'delegate' | 'label';

/** The bar of acts on the picked rows: move, assign, delegate to agents, and set a label. It floats at the foot of the page while rows are picked. */
export function BulkBarView({ b, picked, clear }: { readonly b: BulkBar; readonly picked: readonly string[]; readonly clear: () => void }) {
  const { refresh } = useActs();
  const [note, setNote] = useState('');
  const [owner, setOwner] = useState('');
  const [label, setLabel] = useState('');
  const [value, setValue] = useState('');
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(false);
  const once = (): Record<string, string> => ({ 'idempotency-key': crypto.randomUUID() });
  const call = (act: BulkAct, key: string, to?: string): Promise<unknown> => {
    if (act === 'move') return send('POST', `/api/v1/items/${encodeURIComponent(key)}/move`, { to, ...(note.trim() ? { note: note.trim() } : {}) }, once());
    if (act === 'assign') return send('PUT', '/api/v1/items', { item: key, owner: owner.trim() || null }, once());
    if (act === 'delegate') return send('PUT', '/api/v1/items', { item: key, delegate: b.hand?.agent ?? true }, once());
    const v = value.trim();
    const n = Number(v);
    return send('PUT', '/api/v1/items', { item: key, labels: { [label]: v === '' ? null : b.numeric.includes(label) && !Number.isNaN(n) ? n : v } }, once());
  };
  const run = async (act: BulkAct, to?: string): Promise<void> => {
    if (!picked.length) return;
    if (act === 'label' && !label) return setSaid('Pick a label first.');
    setBusy(true);
    let landed = 0;
    const refused: string[] = [];
    for (const key of picked) {
      try {
        await call(act, key, to);
        landed++;
      } catch (e) {
        refused.push(`${key}: ${e instanceof Error ? e.message : 'refused'}`);
      }
    }
    setBusy(false);
    setSaid(`${landed} of ${picked.length} landed${refused.length ? `. Refused: ${refused.join('; ')}` : '.'}`);
    if (landed && !refused.length) {
      clear();
      await refresh();
    }
  };
  return (
    <form className="wb" aria-label="Act on the selected items" hidden={!picked.length} onSubmit={(e) => e.preventDefault()}>
      <span className="wb-g">
        <b className="wb-n" aria-live="polite">
          {picked.length} selected
        </b>
        <button className="btn ghost sm" type="button" aria-label="Clear the selection" onClick={clear}>
          <Icon name="close" size={14} />
        </button>
      </span>
      <span className="wb-g">
        <MenuButton label="Move to" ariaLabel="Move the selected items to" items={b.states} onPick={(to) => void run('move', to)} />
        <input className="field" placeholder="Note, if the move needs one" aria-label="Note for the move" value={note} onChange={(e) => setNote(e.target.value)} />
      </span>
      <span className="wb-g">
        <input className="field" placeholder="me, an email, or team:slug" aria-label="New owner" value={owner} onChange={(e) => setOwner(e.target.value)} />
        <button className="btn sm" type="button" disabled={busy} onClick={() => void run('assign')}>
          <Icon name="user" size={14} />
          Assign
        </button>
      </span>
      {b.hand ? (
        <button className="btn sm" type="button" disabled={busy} title={`${b.hand.name} picks them up and starts`} onClick={() => void run('delegate')}>
          <Icon name="floor" size={14} />
          Hand to {b.hand.name}
        </button>
      ) : null}
      {b.labels.length ? (
        <span className="wb-g">
          <MenuButton label="Label" ariaLabel="Label to set" items={b.labels.map((l) => ({ ...l, checked: l.value === label }))} onPick={setLabel} />
          <input className="field" placeholder="Value, empty to clear" aria-label="Label value" value={value} onChange={(e) => setValue(e.target.value)} />
          <button className="btn sm" type="button" disabled={busy} onClick={() => void run('label')}>
            Set label
          </button>
        </span>
      ) : null}
      <p className="wb-say" role="status">
        {said}
      </p>
    </form>
  );
}
