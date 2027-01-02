/**
 * A space's records as one list (VAN-5017), read as an index of official
 * papers is: one search of every word they hold, which shows the part each
 * word was found in, facets that count what each choice would leave, then
 * the records that wait on the reader, with Accept and Decline in place,
 * and every other under its category. The address holds every choice. J and
 * K step through the rows that show.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { FilterLink, RecordRow, RecordsList } from '../../../hub/src/web/records-page.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { MenuButton } from '../kit/controls.tsx';
import { useFound } from '../kit/found.ts';
import { Icon } from '../kit/icon.tsx';
import { InBar, KeyChip, PageTitle } from '../kit/marks.tsx';
import { Ruling } from '../kit/record.tsx';
import { Time } from '../kit/time.tsx';
import { useActs } from '../lib/acts.tsx';
import { typing } from '../lib/keys.ts';
import { here, navigate } from '../lib/router.ts';
import { Few, Standing } from './record-frame.tsx';

/** How many rows a category shows before the rest fold, and how many a list with no categories does. */
const SHOWN = 12;
const SHOWN_FLAT = 14;
/** How long after the last key the words are asked for. */
const ASK_MS = 250;

const n = (x: number): string => x.toLocaleString('en-US');

function Row({ r }: { readonly r: RecordRow }) {
  return (
    <div className={`rf-e${r.gone ? ' gone' : ''}`}>
      <KeyChip k={r.ref} href={r.href} />
      <div className="rf-t">
        <h3>
          <a href={r.href}>{r.title}</a>
        </h3>
        {r.passages ? (
          r.passages.map((p, i) => (
            <div key={i} className="rf-p">
              <small data-plain="">{p.where}</small>
              <span>{p.text}</span>
            </div>
          ))
        ) : r.lead ? (
          <p>{r.lead}</p>
        ) : null}
        {r.state || r.see || r.clash || r.sets || r.by || r.breaks ? (
          <div className={`rf-tags${r.state || r.see || r.clash || r.sets ? '' : ' only'}`} data-plain="">
            {r.state ? <Standing status={r.status} label={r.state} /> : null}
            {r.see ? (
              <span>
                See <KeyChip k={r.see.ref} href={r.see.href} />
              </span>
            ) : null}
            {r.clash ? (
              <span className="bad">
                Clashes with{' '}
                {r.clash.map((k) => (
                  <KeyChip key={k.ref} k={k.ref} href={k.href} />
                ))}
              </span>
            ) : null}
            {r.sets ? <span>{r.sets}</span> : null}
            {r.by ? <span className="narrow">Cited by {n(r.by)}</span> : null}
            {r.breaks ? <span className="narrow warn">{n(r.breaks)} {r.breaks === 1 ? 'breaks' : 'break'} it</span> : null}
          </div>
        ) : null}
        {r.rule ? (
          <div className="rf-rule cs-btns" aria-label={`Rule on ${r.ref}`} data-plain="">
            <Ruling refKey={r.ref} suggested={r.suggested} />
          </div>
        ) : null}
      </div>
      <div className="rf-m" data-plain="">
        <Time at={r.on} title={r.onTitle}>
          {r.day}
        </Time>
        {r.by ? <span>Cited by {n(r.by)}</span> : null}
        {r.breaks ? <span className="warn">{n(r.breaks)} {r.breaks === 1 ? 'breaks' : 'break'} it</span> : null}
      </div>
    </div>
  );
}

const Facets = ({ l }: { readonly l: RecordsList }) => (
  <nav className="rf-facets" aria-label="Narrow the list">
    {l.facets.map((f) => (
      <div key={f.label}>
        <h2>{f.label}</h2>
        {f.links.map((x) => (
          <a key={x.label} href={x.href} {...(x.on ? { 'aria-current': 'true' as const } : {})}>
            {x.label}
            {x.count !== undefined ? <i>{n(x.count)}</i> : null}
          </a>
        ))}
      </div>
    ))}
  </nav>
);

/** A facet as a menu, where there is no room for the facets beside the list. */
function FacetMenu({ label, links }: { readonly label: string; readonly links: readonly FilterLink[] }) {
  const on = links.find((x) => x.on);
  return <MenuButton label={label} ariaLabel={label} align="left" current={on && on.label !== 'All' ? `${label}: ${on.label}` : label} items={links.map((x) => ({ label: x.label, href: x.href, checked: x.on, ...(x.count !== undefined ? { count: x.count } : {}) }))} />;
}

/** What the list is ordered by; `bare` is its name alone, where there is no room for the choice. */
const Order = ({ l, bare }: { readonly l: RecordsList; readonly bare?: boolean }) => {
  const at = l.orders.find((o) => o.on)?.label ?? '';
  return l.orders.length > 1 ? <MenuButton label={at} ariaLabel="Order" current={bare ? 'Order' : at} items={l.orders.map((o) => ({ label: o.label, href: o.href, checked: o.on }))} /> : null;
};

/** The search. It asks the hub, which reads every word, a moment after the reader stops typing, and at once on Enter. */
function Search({ l }: { readonly l: RecordsList }) {
  const [q, setQ] = useState(l.find.q);
  const box = useRef<HTMLInputElement>(null);
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  // The address moved without the reader typing: Back, or a link.
  useEffect(() => {
    if (document.activeElement !== box.current) setQ(l.find.q);
  }, [l.find.q]);
  useEffect(() => () => clearTimeout(wait.current), []);
  const ask = (words: string, replace: boolean): void => {
    clearTimeout(wait.current);
    const p = new URLSearchParams([...l.find.keep, ...(words.trim() ? [['q', words.trim()] as const] : [])].map(([k, v]) => [k, v]));
    const to = `${l.find.action}${p.size ? `?${p}` : ''}`;
    if (to !== here()) navigate(to, { replace });
  };
  const type = (words: string): void => {
    setQ(words);
    clearTimeout(wait.current);
    wait.current = setTimeout(() => ask(words, l.find.q !== ''), ASK_MS);
  };
  const find = (e: FormEvent): void => {
    e.preventDefault();
    ask(q, l.find.q !== '');
  };
  return (
    <form className="rf-find" role="search" onSubmit={find}>
      <label className="sr-only" htmlFor="rc-q">
        Search every word of these records
      </label>
      <Icon name="search" size={16} />
      <input ref={box} id="rc-q" name="q" type="search" autoComplete="off" placeholder={`Search every word of ${n(l.find.of)} record${l.find.of === 1 ? '' : 's'}`} value={q} onChange={(e) => type(e.target.value)} />
    </form>
  );
}

function List({ l }: { readonly l: RecordsList }) {
  return (
    <>
      {l.waiting.length ? (
        <section className="rf-waits" aria-labelledby="rc-w">
          <h2 id="rc-w">Needs your approval</h2>
          {l.waiting.map((r) => (
            <Row key={r.ref} r={r} />
          ))}
        </section>
      ) : null}
      {l.groups.map((g) => (
        <section key={g.name ?? 'all'} {...(g.name ? { 'aria-label': g.name } : {})}>
          {g.name ? (
            <div className="rf-g">
              <h2>{g.name}</h2>
              <span>{n(g.rows.length)}</span>
            </div>
          ) : null}
          <Few of={g.rows} first={g.name ? SHOWN : SHOWN_FLAT} more={(x) => `Show ${n(x)} more${g.name ? ` in ${g.name}` : ''}`}>
            {(r) => <Row key={r.ref} r={r} />}
          </Few>
        </section>
      ))}
    </>
  );
}

export function RecordsView({ view: m }: { readonly view: ViewOf<'records'> }) {
  const { act } = useActs();
  const l = m.list;
  const list = useRef<HTMLDivElement>(null);
  useFound(list, l?.marks ?? [], l);
  // J and K move between the rows that show, never while the reader types.
  useEffect(() => {
    const press = (e: KeyboardEvent): void => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.key !== 'j' && e.key !== 'k') || typing(e.target)) return;
      const rows = [...(list.current?.querySelectorAll<HTMLAnchorElement>('.rf-t>h3>a') ?? [])];
      if (!rows.length) return;
      e.preventDefault();
      const i = rows.indexOf(document.activeElement as HTMLAnchorElement);
      const next = rows[i < 0 ? (e.key === 'j' ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, i + (e.key === 'j' ? 1 : -1)))]!;
      next.focus();
      next.closest('.rf-e')?.scrollIntoView({ block: 'nearest' });
    };
    document.addEventListener('keydown', press);
    return () => document.removeEventListener('keydown', press);
  }, []);
  if (!l)
    return (
      <div className="rd rf">
        <header className="rf-h">
          <PageTitle>Decision records</PageTitle>
        </header>
        <p className="none-here">
          <b>No decision list yet.</b> Ask an editor to add one.
        </p>
      </div>
    );
  const order = l.orders.find((o) => o.on)?.label ?? '';
  return (
    <div className="rd rf">
      <div className="rf-page">
        <header className="rf-h">
          <PageTitle>{l.title}</PageTitle>
          {l.ruledBy ? <span title={l.ruledBy.title}>{l.ruledBy.text}</span> : null}
          {l.registries.length ? <MenuButton label="Registry" ariaLabel="Registry" align="left" items={l.registries.map((r) => ({ label: r.label, href: r.href, checked: r.on }))} /> : null}
          {l.create ? (
            <InBar>
              <button type="button" className="btn primary sm" aria-label="New record" onClick={() => act(`create:record:${m.slug}`)}>
                <Icon name="plus" size={14} />
                New record
              </button>
            </InBar>
          ) : null}
        </header>
        <Facets l={l} />
        <div className="rf-main">
          <Search l={l} />
          <div className="rf-menus">
            {l.facets.map((f) => (
              <FacetMenu key={f.label} {...f} />
            ))}
            <Order l={l} bare />
          </div>
          <div className={`rf-says${l.says.whole ? ' whole' : ''}`}>
            <span role="status">
              <b>{l.says.count}</b> {l.says.rest}
            </span>
            <Order l={l} />
          </div>
          {m.silent ? <p className="rf-quiet">The catalog did not answer, so what breaks each record is not shown.</p> : null}
          <div className="rc-list" ref={list} key={`${l.find.q}\n${l.facets.flatMap((f) => f.links.filter((x) => x.on).map((x) => x.label)).join()}\n${order}`}>
            <List l={l} />
          </div>
          {l.empty ? (
            <p className="none-here">
              {l.empty === 'filtered' ? (
                l.find.q ? (
                  `No record says “${l.find.q}”.`
                ) : (
                  'No record matches this filter.'
                )
              ) : (
                <>
                  <b>No decisions yet.</b>
                  {l.create ? ' Click New record.' : ''}
                </>
              )}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
