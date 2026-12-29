/**
 * A guide (VAN-5098; hub's guide-model.ts reads it): Vantage's own at
 * /guide, or a program's at its document. Its home is the book in order
 * beside the features to look up. Each of its pages sits between the tree
 * and what is on the page. A chapter is read when the reader reaches its
 * end; the hub keeps that and the path they picked.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { GuidePageView, GuidePartView, GuideView as Guide } from '../../../hub/src/web/guide-model.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { MenuButton } from '../kit/controls.tsx';
import { Blocks } from '../kit/guide-media.tsx';
import { Icon } from '../kit/icon.tsx';
import { BarTitle } from '../kit/marks.tsx';
import { anchored } from '../lib/anchor.ts';
import { useActs } from '../lib/acts.tsx';
import { send } from '../lib/api.ts';

/** How long the end of a chapter must be on screen before it counts as read. */
const READ_MS = 3000;

function usePath(m: Guide): (path: string) => void {
  const acts = useActs();
  return (path) =>
    void send('PUT', '/api/v1/help/place', { guide: m.address, path })
      .then(() => acts.refresh())
      .catch((e: unknown) => acts.say(e instanceof Error ? e.message : 'That path did not stick.'));
}

const said = new Set<string>();
/** Keeps that the reader read a chapter, once in a visit. */
function keepRead(guide: string, chapter: string): void {
  const key = `${guide}\n${chapter}`;
  if (said.has(key)) return;
  said.add(key);
  send('PUT', '/api/v1/help/place', { guide, read: chapter }).catch(() => said.delete(key));
}

function HomePart({ part, at }: { readonly part: GuidePartView; readonly at: string | undefined }) {
  return (
    <section className="g-part">
      <h2>
        {part.name}
        {part.line ? <small>{part.line}</small> : null}
      </h2>
      <ol>
        {part.chapters.map((c) => (
          <li key={c.id}>
            <a href={c.href} className={c.read ? 'dn' : c.id === at ? 'at' : undefined}>
              <i>{c.read ? <Icon name="check" size={13} /> : c.no}</i>
              {c.title}
              {c.read ? <span className="sr-only"> (read)</span> : null}
              {c.id === at ? <span className="g-on">{c.no === 1 ? 'Start here' : 'Carry on here'}</span> : null}
            </a>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Home({ m }: { readonly m: Guide }) {
  const setPath = usePath(m);
  return (
    <div className="g-home">
      <BarTitle title={/ guide$/i.test(m.name) ? `Learn ${m.name.replace(/ guide$/i, '')}` : m.name} />
      {m.line ? <p className="lede">{m.line}</p> : null}
      {m.paths.length > 1 ? (
        <div className="g-who" role="group" aria-label="Your path through the guide">
          {m.paths.map((p) => (
            <button key={p.id} type="button" className={p.id === m.path ? 'on' : undefined} aria-pressed={p.id === m.path} onClick={() => setPath(p.id)}>
              {p.name}
            </button>
          ))}
        </div>
      ) : null}
      <div className="g-cols">
        <div>
          {m.parts.map((p) => (
            <HomePart key={p.name} part={p} at={m.at} />
          ))}
        </div>
        {m.shelf.length ? (
          <nav className="g-side" aria-labelledby="g-shelf">
            <h2 id="g-shelf">Look something up</h2>
            <p>One page for every feature. Come here when you know what you want.</p>
            {m.shelf.map((s) => (
              <a key={s.name} href={s.pages[0]!.href}>
                {s.name}
                <Icon name="right" size={12} />
              </a>
            ))}
          </nav>
        ) : null}
      </div>
    </div>
  );
}

/** The book in order: the reader's path, its parts, and its numbered chapters. */
function LearnTree({ m, page }: { readonly m: Guide; readonly page: string }) {
  const setPath = usePath(m);
  const path = m.paths.find((p) => p.id === m.path);
  return (
    <>
      {m.paths.length > 1 && path ? (
        <div className="g-path">
          <MenuButton label={path.name} ariaLabel="Your path through the guide" align="left" items={m.paths.map((p) => ({ label: p.name, value: p.id, checked: p.id === m.path }))} onPick={setPath} />
        </div>
      ) : null}
      {m.parts.map((part) => (
        <section key={part.name}>
          <h2>{part.name}</h2>
          {part.chapters.map((c) => (
            <a key={c.id} href={c.href} {...(c.id === page ? { 'aria-current': 'page' as const } : c.read ? { className: 'dn' } : {})}>
              <span className="no">{c.read && c.id !== page ? <Icon name="check" size={12} /> : c.no}</span>
              {c.title}
            </a>
          ))}
        </section>
      ))}
    </>
  );
}

/** Every feature by its group; words typed in the field leave only the pages whose names hold them. */
function LookTree({ m, page }: { readonly m: Guide; readonly page: string }) {
  const [find, setFind] = useState('');
  const words = find.trim().toLowerCase();
  const home = m.shelf.find((s) => s.pages.some((p) => p.id === page))?.name;
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(home ? [home] : []));
  useEffect(() => {
    if (home) setOpen((was) => new Set([...was, home]));
  }, [home]);
  const toggle = (name: string): void => setOpen((was) => new Set(was.has(name) ? [...was].filter((x) => x !== name) : [...was, name]));
  const hits = words ? m.shelf.flatMap((s) => s.pages).filter((p) => p.title.toLowerCase().includes(words)) : [];
  const leaf = (p: { readonly id: string; readonly title: string; readonly href: string }) => (
    <a key={p.id} href={p.href} className="k" {...(p.id === page ? { 'aria-current': 'page' as const } : {})}>
      {p.title}
    </a>
  );
  return (
    <>
      <label className="g-find">
        <Icon name="search" size={14} />
        <input type="search" value={find} placeholder="Find a feature" aria-label="Find a feature" onChange={(e) => setFind(e.target.value)} />
      </label>
      {words ? (
        hits.length ? hits.map(leaf) : <p className="g-no">No feature has that name.</p>
      ) : (
        m.shelf.map((s) => (
          <section key={s.name}>
            <button type="button" aria-expanded={open.has(s.name)} onClick={() => toggle(s.name)}>
              <Icon name={open.has(s.name) ? 'chevron' : 'right'} size={12} />
              {s.name}
            </button>
            {open.has(s.name) ? s.pages.map(leaf) : null}
          </section>
        ))
      )}
    </>
  );
}

function Tree({ m, page, open }: { readonly m: Guide; readonly page: GuidePageView; readonly open: boolean }) {
  const [side, setSide] = useState(page.kind);
  useEffect(() => setSide(page.kind), [page.kind, page.id]);
  const tab = (k: GuidePageView['kind'], text: string) => (
    <button type="button" className={side === k ? 'on' : undefined} aria-pressed={side === k} onClick={() => setSide(k)}>
      {text}
    </button>
  );
  return (
    <nav className={`g-tree${open ? ' open' : ''}`} id="g-tree" aria-label={m.name}>
      <a className="t" href={m.href}>
        {m.name}
      </a>
      {m.shelf.length && m.parts.length ? (
        <div className="sw">
          {tab('chapter', 'Learn')}
          {tab('lookup', 'Look up')}
        </div>
      ) : null}
      {side === 'chapter' ? <LearnTree m={m} page={page.id} /> : <LookTree m={m} page={page.id} />}
    </nav>
  );
}

/** The part of the page the reader is at: the last one whose heading passed the top of the window. */
function useAt(ids: readonly string[]): string | undefined {
  const [at, setAt] = useState(ids[0]);
  useEffect(() => {
    setAt(ids[0]);
    const see = (): void => {
      const line = window.innerHeight / 4;
      const past = ids.filter((id) => (anchored(id)?.getBoundingClientRect().top ?? Infinity) < line);
      setAt(past[past.length - 1] ?? ids[0]);
    };
    // The page scrolls inside the frame, and a box's scroll reaches the document only on the way down.
    document.addEventListener('scroll', see, { capture: true, passive: true });
    return () => document.removeEventListener('scroll', see, { capture: true });
  }, [ids]);
  return at;
}

function Beside({ p }: { readonly p: GuidePageView }) {
  const ids = useMemo(() => p.toc.map((t) => t.id), [p.toc]);
  const at = useAt(ids);
  return (
    <aside className="g-toc">
      {p.toc.length ? (
        <nav aria-label="On this page">
          <h2>On this page</h2>
          {p.toc.map((t) => (
            <a key={t.id} href={`#${t.id}`} className={t.id === at ? 'on' : undefined}>
              {t.title}
            </a>
          ))}
        </nav>
      ) : null}
      {p.beside.length ? (
        <nav aria-label={p.kind === 'chapter' ? 'Look up' : 'Taught in'}>
          <h2>{p.kind === 'chapter' ? 'Look up' : 'Taught in'}</h2>
          {p.beside.map((l) => (
            <a key={l.id} href={l.href}>
              {l.title}
            </a>
          ))}
        </nav>
      ) : null}
      {p.state === 'right' ? (
        <div className="f">
          <span>
            <Icon name="check" size={14} />
            Up to date
          </span>
        </div>
      ) : p.state === 'maybe' ? (
        <div className="f">
          <span className="maybe">May be out of date</span>
          {p.says}
        </div>
      ) : null}
    </aside>
  );
}

/** The foot of a chapter: the one before and the next. Seeing it for a moment is having read the chapter. */
function Foot({ m, p }: { readonly m: Guide; readonly p: GuidePageView }) {
  const at = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = at.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const seen = new IntersectionObserver(([e]) => {
      clearTimeout(timer);
      if (e?.isIntersecting) timer = setTimeout(() => keepRead(m.address, p.id), READ_MS);
    });
    seen.observe(el);
    return () => {
      clearTimeout(timer);
      seen.disconnect();
    };
  }, [m.address, p.id]);
  return (
    <nav className="g-nx" ref={at} aria-label="The chapters beside this one">
      {p.prev ? <a href={p.prev.href}>{`‹ ${p.prev.title}`}</a> : <span />}
      {p.next ? (
        <a href={p.next.href} onClick={() => keepRead(m.address, p.id)}>
          {`Next: ${p.next.title} ›`}
        </a>
      ) : null}
    </nav>
  );
}

function Page({ m, p }: { readonly m: Guide; readonly p: GuidePageView }) {
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [p.id]);
  const all = m.parts.reduce((n, x) => n + x.chapters.length, 0);
  return (
    <div className="g-doc">
      <button type="button" className="g-here" aria-expanded={open} aria-controls="g-tree" onClick={() => setOpen(!open)}>
        <span>{p.no ? `Chapter ${p.no} of ${all}` : p.kicker || m.name}</span>
        <Icon name="chevron" size={14} />
      </button>
      <Tree m={m} page={p} open={open} />
      <article className="g-art">
        {p.kicker ? <p className="g-kick">{p.kicker}</p> : null}
        <BarTitle title={p.title} />
        {p.line ? <p className="lede">{p.line}</p> : null}
        {p.know ? (
          <div className="g-know">
            <div>
              <small>Before this</small>
              {p.know.before}
            </div>
            <div>
              <small>After this you can</small>
              {p.know.after}
            </div>
          </div>
        ) : null}
        {p.teach ? (
          <div className="g-taught">
            <Icon name="book" size={16} />
            <span>New to this? A chapter teaches it step by step.</span>
            <a href={p.teach.href}>{p.teach.text}</a>
          </div>
        ) : null}
        <Blocks blocks={p.blocks} />
        {p.kind === 'chapter' ? <Foot m={m} p={p} /> : null}
      </article>
      <Beside p={p} />
    </div>
  );
}

export function GuideView({ view: m }: { readonly view: ViewOf<'guide'> }) {
  return <div className="g-guide">{m.page ? <Page key={m.page.id} m={m} p={m.page} /> : <Home m={m} />}</div>;
}
