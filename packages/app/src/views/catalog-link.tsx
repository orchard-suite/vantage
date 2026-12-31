/**
 * What an item is about, on its own page: the thing by the name the catalog
 * gives this reader now, and the box that finds one to add. The hub keeps
 * the link and never the name, so the page asks for it as the reader; a
 * thing the catalog does not show them keeps the key the link names.
 */
import { useEffect, useRef, useState } from 'react';
import type { ThingName } from '../../../hub/src/catalog/thing.ts';
import { get } from '../lib/api.ts';

/** A pause this long is the end of a word, in milliseconds. */
const PAUSE = 300;

/** A thing's name and what kind of thing it is, once the catalog says; its key until then. */
export function ThingLink({ href, text }: { readonly href: string; readonly text: string }) {
  const [name, setName] = useState<ThingName>();
  const path = new URL(href, 'http://hub').pathname;
  useEffect(() => {
    const gone = new AbortController();
    setName(undefined);
    void get<ThingName>(`/api/v1/catalog/things${path.replace(/^\/catalog/, '')}`, gone.signal).then(setName, () => undefined);
    return () => gone.abort();
  }, [path]);
  return (
    <>
      <a className={name ? 'link' : 'oi-key'} href={path}>
        {name?.title ?? text}
      </a>
      {name ? <span className="oi-m">{name.kindTitle}</span> : null}
    </>
  );
}

type Found = ThingName & { readonly about: string };

/** A box that finds a thing by a person's words, as the catalog shows it to them; a press on one picks it. */
export function FindThing({ pick }: { readonly pick: (about: string) => void }) {
  const [words, setWords] = useState('');
  const [found, setFound] = useState<readonly Found[]>();
  const [bad, setBad] = useState(false);
  const turn = useRef(0);
  const q = words.trim();
  useEffect(() => {
    const mine = ++turn.current;
    setBad(false);
    if (!q) {
      setFound(undefined);
      return undefined;
    }
    const timer = setTimeout(
      () =>
        void get<{ readonly things: readonly Found[] }>(`/api/v1/catalog/things?q=${encodeURIComponent(q)}`).then(
          (a) => turn.current === mine && setFound(a.things),
          () => turn.current === mine && setBad(true),
        ),
      PAUSE,
    );
    return () => clearTimeout(timer);
  }, [q]);
  return (
    <div className="it-find">
      <input className="field" type="search" value={words} maxLength={200} placeholder="Its name in the catalog" aria-label="Find what it is about" autoFocus onChange={(e) => setWords(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} />
      {bad ? <p className="it-found">The catalog did not answer. Type again to try once more.</p> : null}
      {found && !bad ? (
        found.length ? (
          <ul className="it-found" aria-label="Things the catalog found">
            {found.map((t) => (
              <li key={t.about}>
                <button type="button" onClick={() => pick(t.about)}>
                  {t.title}
                  <small>{t.kindTitle}</small>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="it-found">Nothing by that name that you may see.</p>
        )
      ) : null}
    </div>
  );
}
