/**
 * The search page at /search?q= (VAN-5017), the palette's "see all": the
 * search box, the kinds with their counts, the space filter, and the hits,
 * best matches first. Narrowing by kind or space is an address, so the back
 * button and a shared link keep it.
 */
import { useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { KIND_ICON, KIND_ONE, KIND_WORD, SEARCH_KINDS, searchHref, type SearchKind, type SearchRow } from '../../../hub/src/web/search-model.ts';
import { Icon } from '../kit/icon.tsx';
import { KeyChip, SpaceTile } from '../kit/marks.tsx';
import { MenuButton, Segmented } from '../kit/controls.tsx';
import { navigate } from '../lib/router.ts';
import { HitMark } from '../frame/palette.tsx';

/** A passage as Postgres marked it: `<b>` around each match, everything else plain words. */
export function Snippet({ text }: { readonly text: string }) {
  return (
    <>
      {text.split(/(<b>.*?<\/b>)/g).map((part, i) => {
        const hit = /^<b>(.*)<\/b>$/.exec(part);
        return hit ? <mark key={i}>{hit[1]}</mark> : part;
      })}
    </>
  );
}

function Hit({ r }: { readonly r: SearchRow }) {
  const said = r.headline?.replace(/<\/?b>/g, '').trim();
  const lower = r.title.toLowerCase();
  const snip = r.headline && said && !lower.includes(said.toLowerCase()) && !said.toLowerCase().startsWith(lower);
  return (
    <li className="sr">
      <span className="sr-mk">
        <HitMark m={r.mark} />
      </span>
      <div className="sr-b">
        <div className="sr-t">
          {r.key ? (
            <>
              <KeyChip k={r.key} href={r.href} />{' '}
            </>
          ) : null}
          <a href={r.href}>{r.title}</a>
        </div>
        {snip ? (
          <p className="sr-snip">
            <Snippet text={r.headline!} />
          </p>
        ) : null}
        {r.where ? (
          <span className="sr-where">
            {r.space ? <SpaceTile slug={r.space} name={r.where} /> : null}
            {r.where}
          </span>
        ) : null}
      </div>
      <span className="sr-kind hide-s">{KIND_ONE[r.kind]}</span>
    </li>
  );
}

/** The search box: a new search is a new address. */
function SearchBox({ m, count }: { readonly m: ViewOf<'search'>; readonly count: number }) {
  const [typed, setTyped] = useState(m.q);
  const submit = (e: React.FormEvent): void => {
    e.preventDefault();
    const q = typed.trim();
    navigate(q ? searchHref({ q, ...(m.only ? { only: m.only } : {}), ...(m.space ? { space: m.space } : {}) }, {}) : '/search');
  };
  return (
    <form className="sbox" method="get" action="/search" role="search" onSubmit={submit}>
      <Icon name="search" size={18} />
      <input type="search" name="q" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Search items, records, documents, people, and spaces" aria-label="Search" autoComplete="off" spellCheck={false} autoFocus={!m.q} />
      {m.q ? <span className="sbox-n">{count === 1 ? '1 result' : `${count} results`}</span> : null}
    </form>
  );
}

export function SearchView({ view: m }: { readonly view: ViewOf<'search'> }) {
  const inSpace = m.space ? m.rows.filter((r) => r.space === m.space) : m.rows;
  const shown = m.only ? inSpace.filter((r) => r.kind === m.only) : inSpace;
  const count = (k: SearchKind): number => inSpace.filter((r) => r.kind === k).length;
  // The box is keyed by the words, so a search from the palette fills it anew.
  const box = <SearchBox key={m.q} m={m} count={inSpace.length} />;
  if (!m.q)
    return (
      <div className="searchpage">
        {box}
        <p className="sempty">
          Type what you are looking for. Searches names, IDs like <span className="key">BCN-12</span>, and text.
        </p>
      </div>
    );
  const narrowed = m.only !== undefined || m.space !== undefined;
  return (
    <div className="searchpage">
      {box}
      <div className="sfilters">
        <Segmented label="Kind" options={[{ label: `All ${inSpace.length}`, href: searchHref(m, { only: null }), pressed: !m.only }, ...SEARCH_KINDS.filter((k) => count(k) || m.only === k).map((k) => ({ label: `${KIND_WORD[k]} ${count(k)}`, icon: KIND_ICON[k], href: searchHref(m, { only: k }), pressed: m.only === k }))]} />
        <span className="sp" />
        {m.spaces.length > 1 || m.space ? <MenuButton label="Space" ariaLabel="Space" align="right" items={[{ label: 'Every space', href: searchHref(m, { space: null }), checked: !m.space }, ...m.spaces.map((s) => ({ label: s.name, href: searchHref(m, { space: s.slug }), checked: m.space === s.slug }))]} /> : null}
      </div>
      <p className="shint">Best matches first.</p>
      {shown.length ? (
        <ol className="srs">
          {shown.map((r) => (
            <Hit key={r.href} r={r} />
          ))}
        </ol>
      ) : (
        <div className="sempty">
          <b>
            Nothing you can open matches “{m.q}”{narrowed ? ' here' : ''}.
          </b>
          <p>
            Searches names, IDs, and text.
            {narrowed ? (
              <>
                {' '}
                <a className="link" href={searchHref(m, { only: null, space: null })}>
                  Search everything
                </a>
              </>
            ) : null}
          </p>
        </div>
      )}
    </div>
  );
}
