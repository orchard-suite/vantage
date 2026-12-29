/**
 * A guide (VAN-5098; hub's guide-model.ts reads it): Vantage's own at
 * /guide, or a program's at its document. Its home is every page in order.
 * Each page sits between the tree and what is on the page. It opens with
 * the basics, and every detail follows the line that ends them. A page is
 * read when the reader reaches that line; the hub keeps that and the path
 * they picked.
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

/** How long the end of a page's basics must be on screen before it counts as read. */
const READ_MS = 3000;

function usePath(m: Guide): (path: string) => void {
  const acts = useActs();
  return (path) =>
    void send('PUT', '/api/v1/help/place', { guide: m.address, path })
      .then(() => acts.refresh())
      .catch((e: unknown) => acts.say(e instanceof Error ? e.message : 'That path did not stick.'));
}

const said = new Set<string>();
/** Keeps that the reader read a page, once in a visit. */
function keepRead(guide: string, page: string): void {
  const key = `${guide}\n${page}`;
  if (said.has(key)) return;
  said.add(key);
  send('PUT', '/api/v1/help/place', { guide, read: page }).catch(() => said.delete(key));
}

function HomePart({ part, at }: { readonly part: GuidePartView; readonly at: string | undefined }) {
  return (
    <section className="g-part">
      <h2>
        {part.name}
        {part.line ? <small>{part.line}</small> : null}
      </h2>
      <ol>
        {part.pages.map((c) => (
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
      {m.parts.map((p) => (
        <HomePart key={p.name} part={p} at={m.at} />
      ))}
      {m.reference.length ? (
        <section className="g-part g-ref">
          <h2>
            Reference
            <small>Pages to look things up on.</small>
          </h2>
          <ul>
            {m.reference.map((x) => (
              <li key={x.href}>
                <a href={x.href}>
                  {x.name}
                  {x.line ? <small>{x.line}</small> : null}
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

/** Every page in order, each part opening and closing; words typed in the field leave only the pages whose names hold them. */
function Tree({ m, page, open }: { readonly m: Guide; readonly page: GuidePageView; readonly open: boolean }) {
  const setPath = usePath(m);
  const path = m.paths.find((p) => p.id === m.path);
  const [find, setFind] = useState('');
  const words = find.trim().toLowerCase();
  const home = m.parts.find((p) => p.pages.some((x) => x.id === page.id))?.name;
  const [shown, setShown] = useState<ReadonlySet<string>>(() => new Set(home ? [home] : []));
  useEffect(() => {
    if (home) setShown((was) => new Set([...was, home]));
  }, [home]);
  const toggle = (name: string): void => setShown((was) => new Set(was.has(name) ? [...was].filter((x) => x !== name) : [...was, name]));
  const hits = words ? m.all.filter((p) => p.title.toLowerCase().includes(words)) : [];
  return (
    <nav className={`g-tree${open ? ' open' : ''}`} id="g-tree" aria-label={m.name}>
      <a className="t" href={m.href}>
        {m.name}
      </a>
      <label className="g-find">
        <Icon name="search" size={14} />
        <input type="search" value={find} placeholder="Find a page" aria-label="Find a page" onChange={(e) => setFind(e.target.value)} />
      </label>
      {words ? (
        hits.length ? (
          hits.map((p) => (
            <a key={p.id} href={p.href} {...(p.id === page.id ? { 'aria-current': 'page' as const } : {})}>
              {p.title}
            </a>
          ))
        ) : (
          <p className="g-no">No page has that name.</p>
        )
      ) : (
        <>
          {m.paths.length > 1 && path ? (
            <div className="g-path">
              <MenuButton label={path.name} ariaLabel="Your path through the guide" align="left" items={m.paths.map((p) => ({ label: p.name, value: p.id, checked: p.id === m.path }))} onPick={setPath} />
            </div>
          ) : null}
          {m.parts.map((part) => (
            <section key={part.name}>
              <button type="button" aria-expanded={shown.has(part.name)} onClick={() => toggle(part.name)}>
                <Icon name={shown.has(part.name) ? 'chevron' : 'right'} size={12} />
                {part.name}
              </button>
              {shown.has(part.name)
                ? part.pages.map((p) => (
                    <a key={p.id} href={p.href} {...(p.id === page.id ? { 'aria-current': 'page' as const } : p.read ? { className: 'dn' } : {})}>
                      <span className="no">{p.read && p.id !== page.id ? <Icon name="check" size={12} /> : p.no}</span>
                      {p.title}
                    </a>
                  ))
                : null}
            </section>
          ))}
        </>
      )}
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
  const basics = p.toc.filter((t) => !t.deep);
  const deep = p.toc.filter((t) => t.deep);
  const list = (name: string, of: GuidePageView['toc']) =>
    of.length ? (
      <nav aria-label={name}>
        <h2>{name}</h2>
        {of.map((t) => (
          <a key={t.id} href={`#${t.id}`} className={t.id === at ? 'on' : undefined}>
            {t.title}
          </a>
        ))}
      </nav>
    ) : null;
  return (
    <aside className="g-toc">
      {list(deep.length ? 'The basics' : 'On this page', basics)}
      {list('In detail', deep)}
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

/** Counts the page as read once this has been on screen for a moment. */
function useReadAt<T extends HTMLElement>(guide: string, page: string, on: boolean) {
  const at = useRef<T>(null);
  useEffect(() => {
    const el = at.current;
    if (!el || !on) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const seen = new IntersectionObserver(([e]) => {
      clearTimeout(timer);
      if (e?.isIntersecting) timer = setTimeout(() => keepRead(guide, page), READ_MS);
    });
    seen.observe(el);
    return () => {
      clearTimeout(timer);
      seen.disconnect();
    };
  }, [guide, page, on]);
  return at;
}

/** Where the basics end: a reader goes on to the next page, or reads every detail of this one. */
function BasicsEnd({ m, p }: { readonly m: Guide; readonly p: GuidePageView }) {
  const at = useReadAt<HTMLElement>(m.address, p.id, true);
  return (
    <section className="g-half" ref={at} aria-label="The end of the basics">
      <Icon name="check" size={18} />
      <p>
        <b>You know the basics.</b>{' '}
        {p.next ? (
          <>
            Go on to{' '}
            <a href={p.next.href} onClick={() => keepRead(m.address, p.id)}>
              {p.next.title}
            </a>
            , or keep reading for every detail.
          </>
        ) : (
          'Keep reading for every detail.'
        )}
      </p>
    </section>
  );
}

/** The foot of a page: the one before and the next. */
function Foot({ m, p }: { readonly m: Guide; readonly p: GuidePageView }) {
  const at = useReadAt<HTMLElement>(m.address, p.id, !p.blocks.some((b) => b.kind === 'basics'));
  return (
    <nav className="g-nx" ref={at} aria-label="The pages beside this one">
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
  const all = m.parts.reduce((n, x) => n + x.pages.length, 0);
  return (
    <div className="g-doc">
      <button type="button" className="g-here" aria-expanded={open} aria-controls="g-tree" onClick={() => setOpen(!open)}>
        <span>{p.no ? `${p.no} of ${all}: ${p.title}` : m.name}</span>
        <Icon name="chevron" size={14} />
      </button>
      <Tree m={m} page={p} open={open} />
      <article className="g-art">
        {p.kicker ? <p className="g-kick">{p.kicker}</p> : null}
        <BarTitle title={p.title} />
        {p.line ? <p className="lede">{p.line}</p> : null}
        <Blocks blocks={p.blocks} basics={<BasicsEnd m={m} p={p} />} />
        <Foot m={m} p={p} />
      </article>
      <Beside p={p} />
    </div>
  );
}

export function GuideView({ view: m }: { readonly view: ViewOf<'guide'> }) {
  return <div className="g-guide">{m.page ? <Page key={m.page.id} m={m} p={m.page} /> : <Home m={m} />}</div>;
}
