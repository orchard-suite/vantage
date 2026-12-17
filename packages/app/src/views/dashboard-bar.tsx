/**
 * A dashboard's filters on its header line (VAN-5072, VAN-5067): the time
 * range its panels read over, and each choice it offers, such as which
 * services a trend charts. A reader's change goes in the address, so a
 * link opens the board as they saw it and nothing is saved. While its
 * owner customizes it, the range is the dashboard's own, and a choice is
 * added or taken away; each saves at once.
 */
import { useState, type FormEvent } from 'react';
import { RANGES, RANGE_WORD, type DashboardFilters, type DashboardVar, type Range } from '../../../hub/src/dashboards/range.ts';
import { filtersQuery, type BoardFilters } from '../../../hub/src/widgets/panel/filters.ts';
import { navigate } from '../lib/router.ts';
import { Icon } from '../kit/icon.tsx';
import { useChoices } from '../widgets/panel-source.tsx';

/** One choice: what the reader picked, and the resources of its blueprint to tick. */
function Choice({ v, picked, set }: { readonly v: DashboardVar; readonly picked: readonly string[]; readonly set: (keys: readonly string[]) => void }) {
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState('');
  const [keys, setKeys] = useState(picked);
  const found = useChoices('entities', { blueprint: v.blueprint, ...(words ? { q: words } : {}) }, !open);
  const toggle = (k: string): void => setKeys((now) => (now.includes(k) ? now.filter((x) => x !== k) : [...now, k]));
  return (
    <details className="db-var" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="btn">
        <Icon name="filter" size={13} />
        {v.title}
        {picked.length ? `: ${picked.length}` : ''}
      </summary>
      {open ? (
        <div className="db-var-menu">
          <input className="field" type="search" placeholder="Find by name" value={words} onChange={(e) => setWords(e.target.value)} autoFocus />
          <ul>
            {typeof found === 'string' ? <li className="f-error">{found}</li> : null}
            {Array.isArray(found)
              ? found.map((c) => (
                  <li key={c.id}>
                    <label>
                      <input type="checkbox" checked={keys.includes(c.id)} onChange={() => toggle(c.id)} />
                      {c.title}
                    </label>
                  </li>
                ))
              : null}
          </ul>
          <span className="pb-row">
            <button type="button" className="btn sm ghost" onClick={() => setKeys([])}>
              Clear
            </button>
            <button type="button" className="btn sm primary" onClick={() => (setOpen(false), set(keys))}>
              Show
            </button>
          </span>
        </div>
      ) : null}
    </details>
  );
}

/** A choice the owner adds: what it is called and which blueprint's resources it offers. */
function NewChoice({ add }: { readonly add: (v: DashboardVar) => void }) {
  const [open, setOpen] = useState(false);
  const blueprints = useChoices('blueprints', {}, !open);
  const take = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const title = String(f.get('title') ?? '').trim();
    const blueprint = String(f.get('blueprint') ?? '');
    const id = title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 'c$1').slice(0, 32) || 'choice';
    if (title && blueprint) (setOpen(false), add({ id, title, blueprint }));
  };
  return (
    <details className="db-var" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="btn ghost">
        <Icon name="plus" size={13} />
        Add a choice
      </summary>
      {open ? (
        <form className="db-var-menu" onSubmit={take}>
          <label className="pb-f">
            Called
            <input className="field" name="title" required maxLength={60} placeholder="Services" autoFocus />
          </label>
          <label className="pb-f">
            Resources of
            <select className="field" name="blueprint" required>
              {Array.isArray(blueprints)
                ? blueprints.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title}
                    </option>
                  ))
                : null}
            </select>
          </label>
          <button className="btn sm primary">Add</button>
        </form>
      ) : null}
    </details>
  );
}

export function FilterBar({ f, editing, keep }: { readonly f: BoardFilters; readonly editing: boolean; readonly keep: (saved: DashboardFilters) => void }) {
  const picks = Object.fromEntries(f.vars.map((v) => [v.id, v.picked]));
  const go = (range: Range, next: Readonly<Record<string, readonly string[]>>): void => {
    const q = filtersQuery(f.saved, { range, picks: next });
    navigate(`${location.pathname}${q ? `?${q}` : ''}`, { replace: true });
  };
  const vars = f.saved.vars ?? [];
  return (
    <span className="db-bar">
      {f.vars.map((v) =>
        editing ? (
          <span key={v.id} className="btn ghost">
            {v.title}
            <button type="button" className="btn sm ghost" aria-label={`Take away ${v.title}`} onClick={() => keep({ ...f.saved, vars: vars.filter((x) => x.id !== v.id) })}>
              <Icon name="close" size={12} />
            </button>
          </span>
        ) : (
          <Choice key={v.id} v={v} picked={v.picked} set={(keys) => go(f.range, { ...picks, [v.id]: keys })} />
        ),
      )}
      {editing && vars.length < 6 ? <NewChoice add={(v) => keep({ ...f.saved, vars: [...vars.filter((x) => x.id !== v.id), v] })} /> : null}
      <select className="field" aria-label={editing ? "The dashboard's range" : 'Time range'} value={editing ? (f.saved.range ?? f.range) : f.range} onChange={(e) => (editing ? keep({ ...f.saved, range: e.target.value as Range }) : go(e.target.value as Range, picks))}>
        {RANGES.map((r) => (
          <option key={r} value={r}>
            {RANGE_WORD[r]}
          </option>
        ))}
      </select>
    </span>
  );
}
