/**
 * The search page at /search?q= (VAN-5017), the palette's "see all": the
 * search box, the kinds with their counts, the space filter, and the hits,
 * best matches first. Narrowing by kind or space is an address, so the back
 * button and a shared link keep it.
 */
import { useBarAbout } from '../frame/page-bar.ts';
import { useEffect, useState } from 'react';
import { dayOf, shortDay } from '../../../hub/src/day.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { KIND_ICON, KIND_ONE, KIND_WORD, SEARCH_KINDS, searchHref, type SearchKind, type SearchRow } from '../../../hub/src/web/search-model.ts';
import { Icon } from '../kit/icon.tsx';
import { KeyChip, SpaceTile } from '../kit/marks.tsx';
import { MenuButton, Segmented } from '../kit/controls.tsx';
import { navigate } from '../lib/router.ts';
import { HitMark } from '../frame/palette.tsx';
import { Time } from '../kit/time.tsx';
import { Results } from './files.tsx';
import { didIt } from '../lib/did.ts';
import { searched } from '../lib/searched.ts';
import { readsAsQuery } from '../../../hub/src/tracking/query.ts';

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

/** A thing of ours by a small picture of itself (VAN-5028 point 12): a document as the hub drew it, a record as its page with where it stands; none for a thing with neither. */
function OwnPicture({ r }: { readonly r: SearchRow }) {
  const [missing, setMissing] = useState(false);
  if (r.kind === 'records' && 'seal' in r.mark)
    return (
      <span className="own-pic own-rec" aria-hidden="true">
        <i />
        <i />
        <i />
        <span className={`own-seal${r.mark.seal === 'accepted' ? ' ok' : ''}`}>
          <HitMark m={r.mark} />
        </span>
      </span>
    );
  if (r.kind !== 'docs') return null;
  return (
    <span className="own-pic" aria-hidden="true">
      {r.picture && !missing ? <img src={r.picture} alt="" loading="lazy" decoding="async" onError={() => setMissing(true)} /> : <HitMark m={r.mark} />}
    </span>
  );
}

function Hit({ r }: { readonly r: SearchRow }) {
  const said = r.headline?.replace(/<\/?b>/g, '').trim();
  const lower = r.title.toLowerCase();
  const snip = r.headline && said && !lower.includes(said.toLowerCase()) && !said.toLowerCase().startsWith(lower);
  const own = r.kind === 'docs' || r.kind === 'records';
  return (
    <li className={own ? 'sr own' : 'sr'}>
      {own ? (
        <OwnPicture r={r} />
      ) : (
        <span className="sr-mk">
          <HitMark m={r.mark} />
        </span>
      )}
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
            {r.line ? <span>{r.line}</span> : null}
            {r.space ? <SpaceTile slug={r.space} name={r.where} /> : null}
            {r.where}
          </span>
        ) : null}
        {r.aside ? <p className="sr-old">{r.aside[0]!.toUpperCase() + r.aside.slice(1)}</p> : null}
        {r.stale ? <p className="sr-old">Out of date: {r.stale}</p> : null}
      </div>
      <span className="sr-kind hide-s">{r.on ? <Time at={r.on}>{shortDay(r.on.length > 10 ? dayOf(r.on) : r.on)}</Time> : KIND_ONE[r.kind]}</span>
    </li>
  );
}

/** The search box: a new search is a new address. */
function SearchBox({ m, count }: { readonly m: ViewOf<'search'>; readonly count: number }) {
  const [typed, setTyped] = useState(m.q);
  const submit = (e: React.FormEvent): void => {
    e.preventDefault();
    const q = typed.trim();
    if (readsAsQuery(q)) didIt('power-search');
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

/** The order of the results, at the end of the filters; a phone says it in the guide beside the page. */
const ORDER = 'Best matches first.';

export function SearchView({ view: m }: { readonly view: ViewOf<'search'> }) {
  useBarAbout(ORDER);
  const inSpace = m.space ? m.rows.filter((r) => r.space === m.space) : m.rows;
  const shown = m.only ? inSpace.filter((r) => r.kind === m.only) : inSpace;
  const count = (k: SearchKind): number => inSpace.filter((r) => r.kind === k).length;
  const narrowed = m.only !== undefined || m.space !== undefined;
  // The reader's own files sit in no space and are none of these kinds, so they show while nothing narrows the search.
  const files = Boolean(m.files) && !narrowed;
  const [filed, setFiled] = useState<{ readonly q: string; readonly found: boolean }>();
  const found = m.rows.some((r) => !r.quotes) || (files ? (filed?.q === m.q ? filed.found : undefined) : false);
  useEffect(() => {
    if (m.q && found !== undefined) searched(m.q, found);
  }, [m.q, found]);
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
  return (
    <div className="searchpage">
      {box}
      <div className="sfilters pline">
        <Segmented label="Kind" options={[{ label: `All ${inSpace.length}`, href: searchHref(m, { only: null }), pressed: !m.only }, ...SEARCH_KINDS.filter((k) => count(k) || m.only === k).map((k) => ({ label: `${KIND_WORD[k]} ${count(k)}`, icon: KIND_ICON[k], href: searchHref(m, { only: k }), pressed: m.only === k }))]} />
        {m.spaces.length > 1 || m.space ? <MenuButton label="Space" ariaLabel="Space" align="right" items={[{ label: 'Every space', href: searchHref(m, { space: null }), checked: !m.space }, ...m.spaces.map((s) => ({ label: s.name, href: searchHref(m, { space: s.slug }), checked: m.space === s.slug }))]} /> : null}
        <span className="sp" />
        <span className="shint">{ORDER}</span>
      </div>
      {files && shown.length ? <h2 className="lgrp-h sgrp">In Vantage</h2> : null}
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
      {files ? (
        <section className="lgrp" aria-labelledby="sr-files">
          <h2 className="lgrp-h" id="sr-files">
            Your files
          </h2>
          <Results q={m.q} onSettled={(q, any) => setFiled({ q, found: any })} />
        </section>
      ) : null}
    </div>
  );
}
