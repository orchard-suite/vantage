/**
 * Your files, the Library's second tab (VAN-5028 point 12): one box that
 * finds any file the person may open in OneDrive and SharePoint, and under
 * it what Sprout changed, with Undo, the files their work names, the ones
 * they opened here, and everything in their own store. The hub's own rows
 * draw at once. What the store finds joins below them, so no row a person
 * reaches for moves, and a store that does not answer costs one line.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { FilePage, FileRow, FilesHome, ListState } from '../../../hub/src/files/file-model.ts';
import type { FoundFiles } from '../../../hub/src/files/search.ts';
import { libraryTabs } from '../../../hub/src/web/files-model.ts';
import { useMediaQuery } from '../chat/lib/use-media-query.ts';
import { Alert } from '../kit/alert.tsx';
import { PageHeader } from '../kit/marks.tsx';
import { dock } from '../frame/dock-store.ts';
import { Refused, get } from '../lib/api.ts';
import { useFrame } from '../lib/frame.ts';
import { ChangedLine, Day, FileLine, said, useFilesLive, useNear } from './file-parts.tsx';
import { LibraryTabs } from './library-tabs.tsx';

const NOT_ANSWERED = 'OneDrive did not answer. These are the files Vantage knows.';

/** One group of the tab: its heading and its rows. */
function Group({ id, title, children }: { readonly id: string; readonly title: string; readonly children: ReactNode }) {
  return (
    <section className="lgrp" aria-labelledby={`ff-${id}`}>
      <h2 className="lgrp-h" id={`ff-${id}`}>
        {title}
      </h2>
      {children}
    </section>
  );
}

/** A quiet line under the rows, with at most one act. */
function Foot({ children, again }: { readonly children: ReactNode; readonly again?: () => void }) {
  return (
    <div className="ff-foot" role="status">
      <p>{children}</p>
      {again ? (
        <button type="button" className="btn sm" onClick={again}>
          Try again
        </button>
      ) : null}
    </div>
  );
}

/** What stands between the person and their files, as one line: a sign-in with its link, or the hub's own words. */
export function FilesRefusal({ words }: { readonly words: string }) {
  const link = /:?\s*(https?:\/\/\S+)\s*$/.exec(words);
  const line = link ? words.slice(0, link.index) : words;
  return (
    <Alert
      tone="warn"
      closable={false}
      {...(link
        ? {
            act: (
              <a className="btn sm" href={link[1]} target="_blank" rel="noopener noreferrer">
                Sign in
              </a>
            ),
          }
        : {})}
    >
      {`${line.charAt(0).toUpperCase()}${line.slice(1).replace(/\.$/, '')}.`}
    </Alert>
  );
}

/** The person's own store, newest first, a page at a time as they scroll. */
function AllFiles({ first, list }: { readonly first: FilePage; readonly list: ListState }) {
  const [more, setMore] = useState<readonly FilePage[]>([]);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  const next = more.length ? more.at(-1)!.next : first.next;
  const rows = useMemo(() => {
    const seen = new Set<string>();
    return [first, ...more].flatMap((p) => p.files).filter((f) => !seen.has(f.id) && seen.add(f.id));
  }, [first, more]);
  const load = (): void => {
    if (!next || busy.current) return;
    busy.current = true;
    setFailed(false);
    get<FilePage>(`/api/v1/files/all?after=${encodeURIComponent(next)}`)
      .then((p) => setMore((was) => [...was, p]))
      .catch(() => setFailed(true))
      .finally(() => (busy.current = false));
  };
  const at = useNear<HTMLDivElement>(failed ? undefined : next, load);
  if (!rows.length) return list.state === 'adding' && !list.gap ? <Foot>Still adding your files. You can leave this page.</Foot> : null;
  return (
    <Group id="all" title="All your files">
      <ul className="ff-rows">
        {rows.map((f) => (
          <FileLine key={f.id} f={f} end={<Day at={f.modified} />} />
        ))}
      </ul>
      <div ref={at}>{failed ? <Foot again={load}>More rows did not come.</Foot> : next ? <Foot>More rows come as you scroll</Foot> : null}</div>
      {list.state === 'adding' && !list.gap && !next ? <Foot>Still adding your files. You can leave this page.</Foot> : null}
    </Group>
  );
}

/** The first visit: what goes here, and how to start. */
function FirstVisit() {
  const w = useFrame().shell.empty.files;
  const act = w.act;
  return (
    <div className="lempty">
      <b>{w.what}</b>
      <p>{w.start}</p>
      {act && 'ask' in act ? (
        <button type="button" className="btn primary" onClick={() => dock.handOver(act.ask)}>
          {act.label}
        </button>
      ) : act ? (
        <a className="btn primary" href={act.href}>
          {act.label}
        </a>
      ) : null}
    </div>
  );
}

function Home({ m }: { readonly m: FilesHome }) {
  if (m.hidden) return <p className="none-here">Only the person themselves sees their files.</p>;
  const { gap, signIn } = m.list;
  const all = gap === 'no-feed' || gap === 'off' || gap === 'sign-in' ? false : m.all.files.length > 0;
  const none = !m.changed.length && !m.named.length && !m.opened.length && !all;
  return (
    <>
      {gap === 'sign-in' ? <FilesRefusal words={`Sign in once so Vantage can find your files${signIn ? `: ${signIn}` : ''}`} /> : null}
      {none ? <FirstVisit /> : null}
      {m.changed.length ? (
        <Group id="changed" title="Changed by Sprout">
          <ul className="ff-rows">
            {m.changed.map((c) => (
              <ChangedLine key={c.id} change={c} />
            ))}
          </ul>
        </Group>
      ) : null}
      {m.named.length ? (
        <Group id="named" title="Named in your work">
          <ul className="ff-rows">
            {m.named.map(({ file, in: by }) => (
              <FileLine key={file.id} f={file} line={<a href={by.href}>{by.key ? `${by.key} (${by.title})` : by.title}</a>} end={<Day at={file.modified} />} />
            ))}
          </ul>
        </Group>
      ) : null}
      {m.opened.length ? (
        <Group id="opened" title="Opened here lately">
          <ul className="ff-rows">
            {m.opened.map((f) => (
              <FileLine key={f.id} f={f} end={<Day at={f.modified} />} />
            ))}
          </ul>
        </Group>
      ) : null}
      {gap === 'no-feed' || gap === 'off' || gap === 'sign-in' ? null : <AllFiles first={m.all} list={m.list} />}
    </>
  );
}

/** How long a pause in the typing asks the store; the hub's own rows are asked for at every letter. */
const PAUSE_MS = 250;

interface Search {
  /** What the rows answer: while the next word's come, the last one's stay. */
  readonly known: readonly FileRow[];
  readonly found: readonly FileRow[];
  readonly next?: number | undefined;
  readonly state: 'looking' | 'done' | 'more' | { readonly failed: string } | { readonly refused: string };
}

const EMPTY: Search = { known: [], found: [], state: 'looking' };
const gone = (e: unknown): boolean => e instanceof DOMException && e.name === 'AbortError';

/** Finds files as the person types: the hub's own rows at once, then what the store finds, under them. */
function useSearch(q: string): { readonly s: Search; readonly again: () => void; readonly more: () => void } {
  const [s, setS] = useState<Search>(EMPTY);
  const [turn, setTurn] = useState(0);
  const running = useRef<AbortController>(undefined);
  useEffect(() => {
    if (!q) return setS(EMPTY);
    const stop = new AbortController();
    running.current = stop;
    const ask = encodeURIComponent(q);
    const drop = (e: unknown): void => {
      if (!gone(e) && !stop.signal.aborted) setS((w) => ({ ...w, state: e instanceof Refused && e.status !== 503 && e.status < 500 ? { refused: said(e) } : { failed: said(e) } }));
    };
    setS((w) => ({ ...w, state: 'looking', next: undefined }));
    // The rows of the word before stay until this one's come, and go together.
    const known = get<{ files: FileRow[] }>(`/api/v1/files/known?q=${ask}`, stop.signal).then(
      (r) => setS((w) => ({ ...w, known: r.files, found: [] })),
      (e: unknown) => {
        if (!gone(e)) setS((w) => ({ ...w, known: [], found: [] }));
      },
    );
    const t = setTimeout(() => {
      const found = get<FoundFiles>(`/api/v1/files?q=${ask}`, stop.signal);
      found.catch(() => undefined);
      void known.then(() => found.then((r) => !stop.signal.aborted && setS((w) => ({ ...w, found: r.files, next: r.next, state: 'done' })), drop));
    }, PAUSE_MS);
    return () => {
      clearTimeout(t);
      stop.abort();
    };
  }, [q, turn]);
  const more = (): void => {
    if (s.next === undefined || s.state !== 'done') return;
    const signal = running.current?.signal;
    setS((w) => ({ ...w, state: 'more' }));
    get<FoundFiles>(`/api/v1/files?q=${encodeURIComponent(q)}&from=${s.next}`, signal).then(
      (r) => signal?.aborted || setS((w) => ({ ...w, found: [...w.found, ...r.files], next: r.next, state: 'done' })),
      (e: unknown) => gone(e) || setS((w) => ({ ...w, state: { failed: said(e) } })),
    );
  };
  return { s, again: () => setTurn((n) => n + 1), more };
}

/** What a search finds of the person's files, under this tab's box and the search page's. */
export function Results({ q, onSettled }: { readonly q: string; readonly onSettled?: (q: string, found: boolean) => void }) {
  const { s, again, more } = useSearch(q);
  const rows = useMemo(() => {
    const seen = new Set<string>();
    // The store may name a file by its link alone, so the page it opens at tells it from one the hub knows.
    return [...s.known, ...s.found].filter((f) => !seen.has(f.id) && !(f.open && seen.has(f.open)) && (seen.add(f.id), f.open && seen.add(f.open), true));
  }, [s.known, s.found]);
  const at = useNear<HTMLDivElement>(s.state === 'done' && s.next !== undefined ? `${q} ${s.next}` : undefined, more);
  const end = s.state;
  useEffect(() => {
    if (end !== 'looking') onSettled?.(q, rows.length > 0);
  }, [q, end, rows.length]);
  return (
    <section aria-label="Files found">
      {rows.length ? (
        <ul className="ff-rows">
          {rows.map((f) => (
            <FileLine key={f.id} f={f} end={<Day at={f.modified} />} />
          ))}
        </ul>
      ) : null}
      <div ref={at}>
        {end === 'looking' ? (
          <Foot>Looking in OneDrive and SharePoint for more</Foot>
        ) : typeof end === 'object' && 'failed' in end ? (
          <Foot again={again}>{rows.length ? NOT_ANSWERED : 'OneDrive did not answer, and Vantage knows no file by that name.'}</Foot>
        ) : typeof end === 'object' ? (
          <FilesRefusal words={end.refused} />
        ) : s.next !== undefined ? (
          <Foot>More rows come as you scroll</Foot>
        ) : rows.length ? null : (
          <Foot>No file you may open holds “{q}”. A file made a moment ago can take a few minutes to be found.</Foot>
        )}
      </div>
    </section>
  );
}

/** The words looked for, kept in the address after its #, so Back from a file finds them again and typing loads no page. */
const typedHere = (): string | undefined => (/^#q=/.test(location.hash) ? decodeURIComponent(location.hash.slice(3)) : undefined);

export function FilesView({ view: m }: { readonly view: ViewOf<'files'> }) {
  const [q, setQ] = useState(() => typedHere() ?? m.q);
  const phone = useMediaQuery('(max-width: 640px)');
  const words = q.trim();
  useFilesLive(true, m.home.list.state === 'adding' && !m.home.list.gap);
  const type = (to: string): void => {
    setQ(to);
    history.replaceState(null, '', `${location.pathname}${location.search}#q=${encodeURIComponent(to)}`);
  };
  return (
    <div className="libpage ff-tab">
      <div className="lib-head">
        <PageHeader tile={{ form: 'library' }} title="Library" />
        <LibraryTabs tabs={libraryTabs('files', true)} />
      </div>
      <form role="search" className="ff-find" onSubmit={(e) => e.preventDefault()}>
        <input type="search" aria-label="Find a file by its name or its words" placeholder={phone ? 'Find a file' : 'Find a file by its name or its words'} value={q} maxLength={200} autoComplete="off" spellCheck={false} onChange={(e) => type(e.target.value)} />
      </form>
      <div className="lib-main">{words && !m.home.hidden ? <Results q={words} /> : <Home m={m.home} />}</div>
    </div>
  );
}
