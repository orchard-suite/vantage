/**
 * The filter of Orchestrate's Work and Map (VAN-3180): what is on, as chips
 * that come off with a press, and the picker that adds one from lists with
 * how many each choice would leave. Nobody types a filter.
 */
import { useState } from 'react';
import { APART, chipsIn, OPEN, picked, ticked, viewNamed, VIEWS } from '../../../hub/src/web/orchestrate-filter.ts';
import { send } from '../lib/api.ts';
import { Icon } from '../kit/icon.tsx';
import { chipText, choicesOf, FIELD_WORD, FIELDS, SINGLE, type Choice, type Field } from './orchestrate-model.ts';
import { Drop, Line, Panes, useOz } from './orchestrate-kit.tsx';

/** A list this long brings a box to find one. */
const FIND_FROM = 8;

/** Sets the query in force, keeping a view's own rule beside it. */
function useQuerySet(): (query: string) => void {
  const { v, go } = useOz();
  const rule = viewNamed(v.view)?.only ? v.view : undefined;
  return (query) => go({ view: rule, query: query === OPEN || !query.trim() ? undefined : query });
}

/** The chips and the button that adds one. The map is always of open work, so it does not say so. */
export function Filters({ map }: { readonly map?: boolean }) {
  const { p, v, go } = useOz();
  const set = useQuerySet();
  const rule = viewNamed(v.view)?.only ? viewNamed(v.view)! : undefined;
  const chips = chipsIn(v.query).filter((c) => !(map && c.field === 'state' && c.value === 'open'));
  return (
    <>
      {rule ? (
        <span className="fchip">
          {rule.name}
          <button type="button" aria-label={`Take off ${rule.name}`} onClick={() => go({ view: undefined })}>
            <Icon name="close" size={11} />
          </button>
        </span>
      ) : null}
      {chips.map((c) => {
        const text = `${c.not ? 'Not ' : ''}${chipText(p, c.field, c.value)}`;
        // Open work is what the page is of: the chip comes off only while something else narrows it.
        const stays = !c.rest.trim() && c.field === 'state' && c.value === 'open';
        return (
          <span className="fchip" key={`${c.field}:${c.value}`}>
            {text}
            {stays ? null : (
              <button type="button" aria-label={`Take off ${text}`} onClick={() => set(c.rest)}>
                <Icon name="close" size={11} />
              </button>
            )}
          </span>
        );
      })}
      <Drop label="Filter" icon="plus" className="btn s" chevron={false} wide>
        {() => <Picks />}
      </Drop>
    </>
  );
}

/** What a tick in a list makes of the query: where it stands takes several, and open work is every one of them. */
function toggled(query: string, field: Field, c: Choice): string {
  const on = [...ticked(query, field)];
  if (field === 'start') {
    if (c.value === 'open') return picked(query, 'state', c.on ? [] : ['open']);
    return picked(query, 'start', c.on ? on.filter((x) => x.toLowerCase() !== c.value) : [...on.filter((x) => x !== 'open'), c.value]);
  }
  if (SINGLE.has(field) || c.value === 'none' || on.includes('none')) return picked(query, field, c.on ? [] : [c.value]);
  const values = c.value.toLowerCase().split(',');
  return picked(query, field, c.on ? on.filter((x) => !values.includes(x.toLowerCase())) : [...on, ...c.value.split(',')]);
}

function Picks() {
  const { p, v, today } = useOz();
  const set = useQuerySet();
  const fields = FIELDS.filter((f) => (f !== 'link' || p.goals.length > 0) && (f !== 'scope' || p.lanes.filter((l) => l.program).length > 1));
  const [at, setAt] = useState<Field>(fields[0]!);
  const [find, setFind] = useState('');
  // Each choice is counted over every row, so a list waits for them.
  const all = p.work?.rest ? [] : choicesOf(p, at, v.query, today);
  const words = find.trim().toLowerCase();
  const shown = words ? all.filter((c) => c.text.toLowerCase().includes(words)) : all;
  return (
    <Panes
      fields={fields}
      at={at}
      set={(f) => {
        setAt(f);
        setFind('');
      }}
      word={(f) => FIELD_WORD[f]}
    >
      {all.length >= FIND_FROM ? <input className="oz-find" type="search" placeholder={`Find ${FIELD_WORD[at].toLowerCase()}`} aria-label={`Find ${FIELD_WORD[at].toLowerCase()}`} value={find} onChange={(e) => setFind(e.target.value)} /> : null}
      <div className="oz-list">
        {shown.map((c) => (
          <Line key={c.value} text={c.text} n={c.n} on={c.on} tick onPick={() => set(toggled(v.query, at, c))} />
        ))}
        {shown.length ? null : p.work?.rest ? <p className="none">Reading the work…</p> : <p className="none">{all.length ? 'Nothing matches.' : `Nothing here has a ${FIELD_WORD[at].toLowerCase()}.`}</p>}
      </div>
    </Panes>
  );
}

const saveView = async (slug: string, name: string, query: string): Promise<void> => void (await send('PUT', `/api/v1/queries/${encodeURIComponent(slug)}`, { name, query }));

/** A view's address from its name, unlike any the reader has. */
function slugOf(name: string, taken: readonly string[]): string {
  const stem = name.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'view';
  let slug = stem;
  for (let i = 2; taken.includes(slug); i++) slug = `${stem}-${i}`;
  return slug;
}

/** The views, the reader's own, and what is kept out of the way: the list at the left of Work, and one menu on a phone. */
export function Views({ close }: { readonly close?: () => void }) {
  const { p, v, go, run } = useOz();
  const [name, setName] = useState<string | undefined>(undefined);
  const on = (id: string): boolean => v.view === id || (id === 'open' && !v.view && v.query === OPEN);
  const open = (view: string | undefined): void => {
    go({ view, query: undefined, group: undefined, sort: undefined, cols: undefined });
    close?.();
  };
  const save = (): void => {
    const title = name?.trim();
    if (!title) return;
    void run('Saving the view', async () => {
      const slug = slugOf(title, p.saved.map((s) => s.slug));
      await saveView(slug, title, v.query);
      setName(undefined);
      go({ view: slug, query: undefined });
    });
  };
  const known = p.saved.some((s) => s.query === v.query) || (v.query === OPEN && !v.view) || [...VIEWS, ...APART].some((x) => x.query === v.query);
  const machines = p.work?.machines;
  const aside = p.work?.rest?.aside ?? p.work?.rows.filter((r) => r.state === 'aside').length;
  return (
    <>
      <h3>Views</h3>
      {VIEWS.map((x) => (
        <button type="button" key={x.id} className={`sl v${on(x.id) ? ' on' : ''}`} aria-pressed={on(x.id)} onClick={() => open(x.id === 'open' ? undefined : x.id)}>
          <b>{x.name}</b>
        </button>
      ))}
      <h3>Yours</h3>
      {p.saved.map((s) => (
        <span className="oz-mine" key={s.slug}>
          <button type="button" className={`sl v${v.view === s.slug ? ' on' : ''}`} aria-pressed={v.view === s.slug} onClick={() => open(s.slug)}>
            <b>
              {s.name}
              {s.count === undefined ? null : <i>{s.count.toLocaleString('en-US')}</i>}
            </b>
          </button>
          <button
            type="button"
            className="oz-x"
            aria-label={`Remove the view ${s.name}`}
            title="Remove this view"
            onClick={() =>
              void run('Removing the view', async () => {
                await saveView(s.slug, s.name, '');
                if (v.view === s.slug) go({ view: undefined, query: s.query });
                return { text: `${s.name} is removed. The work it found is untouched.`, undo: () => saveView(s.slug, s.name, s.query) };
              })
            }
          >
            <Icon name="close" size={12} />
          </button>
        </span>
      ))}
      {name === undefined ? (
        <button type="button" className="sl v add" disabled={known} title={known ? 'Filter the list first: what is on now has a view already.' : undefined} onClick={() => setName('')}>
          <b>+ Save this view</b>
        </button>
      ) : (
        <form
          className="oz-name"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <input autoFocus className="oz-find" value={name} placeholder="Name this view" aria-label="Name this view" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setName(undefined)} />
          <button type="submit" className="btn s" disabled={!name.trim()}>
            Save
          </button>
        </form>
      )}
      <h3>Kept out of the way</h3>
      {APART.map((x) => {
        const n = x.id === 'aside' ? aside : machines;
        return (
          <button type="button" key={x.id} className={`sl v${on(x.id) ? ' on' : ''}`} aria-pressed={on(x.id)} onClick={() => open(x.id)}>
            <b>
              {x.name}
              {n === undefined ? null : <i>{n.toLocaleString('en-US')}</i>}
            </b>
          </button>
        );
      })}
    </>
  );
}
