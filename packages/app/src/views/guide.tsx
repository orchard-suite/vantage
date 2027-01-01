/**
 * A guide (VAN-5098; hub's guide-model.ts reads it): Vantage's own at
 * /guide, or a program's at its document. Its home opens with a task to do
 * on a copy of the screen, then every page in order.
 * Each page sits between the tree and what is on the page. It opens with
 * the basics, and every detail follows the line that ends them. A page is
 * read when the reader reaches that line; the hub keeps that and the path
 * they picked.
 */
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { GuidePageView, GuidePartView, GuideQuiz, GuideView as Guide } from '../../../hub/src/web/guide-model.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { MenuButton, AboutPop } from '../kit/controls.tsx';
import { GuideArt } from '../kit/guide-art.tsx';
import { Practice } from '../kit/guide-do.tsx';
import { Blocks } from '../kit/guide-media.tsx';
import { PageFirsts } from '../kit/badge-parts.tsx';
import { PageCheck, QuizLink, QuizPage } from '../kit/guide-quiz.tsx';
import { OrgBand, OrgFoot, OrgGroup, OrgHead, OrgList, OrgNote } from './guide-org.tsx';
import { Icon } from '../kit/icon.tsx';
import { BarTitle } from '../kit/marks.tsx';
import { anchored } from '../lib/anchor.ts';
import { createPortal } from 'react-dom';
import { useBar, useBarAbout, usePhone } from '../frame/page-bar.ts';
import { BarPick } from '../kit/settings.tsx';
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

/** Keeps that the reader did a practice to its end, once in a visit. */
function keepDone(guide: string, practice: string): void {
  const key = `${guide}\n\n${practice}`;
  if (said.has(key)) return;
  said.add(key);
  send('PUT', '/api/v1/help/place', { guide, done: practice }).catch(() => said.delete(key));
}

function HomePart({ part, at, quiz }: { readonly part: GuidePartView; readonly at: string | undefined; readonly quiz: GuideQuiz | undefined }) {
  const [open, setOpen] = useState(() => part.pages.some((c) => c.id === at));
  const read = part.pages.filter((c) => c.read).length;
  const id = useId();
  return (
    <section className={`gh-part${open ? ' here' : ''}`}>
      <div className="gh-art">
        <GuideArt art={part.art} />
      </div>
      <div className="gh-w">
        <h2>{part.name}</h2>
        {part.line ? <p>{part.line}</p> : null}
        <button type="button" className="gh-more" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          {part.pages.length === 1 ? '1 page' : `${part.pages.length} pages`}
          <Icon name="right" size={16} />
        </button>
        <ol id={id}>
          {part.pages.map((c) => (
            <li key={c.id}>
              <a href={c.href} className={c.read ? 'dn' : c.id === at ? 'at' : undefined}>
                <i>{c.read ? <Icon name="check" size={14} /> : c.no}</i>
                <span>
                  {c.title}
                  {c.read ? <span className="sr-only"> (read)</span> : null}
                </span>
              </a>
            </li>
          ))}
        </ol>
        {open && quiz ? <QuizLink quiz={quiz} /> : null}
      </div>
      {read ? (
        <span className="gh-got">
          {read === part.pages.length ? (
            <>
              <Icon name="check" size={14} />
              All read
            </>
          ) : (
            `${read} of ${part.pages.length} read`
          )}
        </span>
      ) : null}
    </section>
  );
}

/** The practices the home opens with, one at a time. */
function Tries({ m }: { readonly m: Guide }) {
  const [at, setAt] = useState(0);
  const p = m.tries[at];
  if (!p) return null;
  return (
    <section className="gh-try" aria-label="Try it">
      <div className="gh-tasks" role="group" aria-label="Things to try">
        {m.tries.map((t, i) => (
          <button key={t.name} type="button" className={i === at ? 'on' : undefined} aria-pressed={i === at} onClick={() => setAt(i)}>
            <b>{t.title}</b>
            <small>{t.steps.length === 1 ? '1 press' : `${t.steps.length} presses`}</small>
          </button>
        ))}
        <p>This is a practice copy. Nothing you press here changes your work.</p>
      </div>
      <Practice key={p.name} practice={p} onDone={() => keepDone(m.address, p.name)} />
    </section>
  );
}

/** How far the reader is, and the page to go on with. */
function Next({ m }: { readonly m: Guide }) {
  const all = m.parts.flatMap((p) => p.pages);
  const next = all.find((p) => p.id === m.at);
  const read = all.filter((p) => p.read).length;
  if (!next) return null;
  return (
    <a className="gh-next" href={next.href}>
      <span className="gh-ring" style={{ '--p': read / all.length } as CSSProperties}>
        <b>{read}</b>
      </span>
      <span>
        <small>{read ? `You have read ${read} of ${all.length} pages. Carry on with` : `${all.length} pages, in order. Start with`}</small>
        <b>{next.title}</b>
      </span>
      <Icon name="right" size={16} />
    </a>
  );
}

/** The quizzes that end no part: the words of the guide, and a program's one quiz of its whole guide. */
const LOOSE: ReadonlySet<string> = new Set(['words', 'all']);

function Home({ m }: { readonly m: Guide }) {
  const setPath = usePath(m);
  const about = / guide$/i.test(m.name) ? `Learn ${m.name.replace(/ guide$/i, '')}` : m.name;
  const line = m.line && !m.tries.length ? m.line : undefined;
  useBarAbout(line);
  return (
    <div className="gh-page">
      <header className="gh-top">
        <div className="ptitle">
          <BarTitle title={m.tries.length ? `${about} by using it` : about} />
          {line ? <AboutPop>{line}</AboutPop> : null}
        </div>
        {m.paths.length > 1 ? (
          <div className="gh-paths pline" role="group" aria-label="Your path through the guide">
            {m.paths.map((p) => (
              <button key={p.id} type="button" className={p.id === m.path ? 'on' : undefined} aria-pressed={p.id === m.path} onClick={() => setPath(p.id)}>
                {p.name}
              </button>
            ))}
          </div>
        ) : null}
      </header>
      <Tries m={m} />
      <Next m={m} />
      {m.org ? <OrgBand org={m.org} /> : null}
      <div className="gh-parts">
        {m.parts.map((p) => (
          <HomePart key={p.name} part={p} at={m.at} quiz={m.quizzes.find((q) => q.title === p.name)} />
        ))}
      </div>
      {m.quizzes.some((q) => LOOSE.has(q.id)) ? (
        <div className="gh-words">
          {m.quizzes.filter((q) => LOOSE.has(q.id)).map((q) => (
            <QuizLink key={q.id} quiz={q} />
          ))}
        </div>
      ) : null}
      {m.reference.length ? (
        <div className="gh-ref">
          {m.reference.map((x) => (
            <p key={x.href}>
              <a href={x.href}>
                <b>{x.name}</b>
                <span>{x.line}</span>
                <Icon name="right" size={16} />
              </a>
            </p>
          ))}
        </div>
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
  const hits = words ? [...(m.org?.tree ?? []), ...m.all].filter((p) => p.title.toLowerCase().includes(words)) : [];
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
          {m.org ? <OrgGroup org={m.org} page={page.id} /> : null}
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

/** The foot of a page: the one before, and the next with what it is about. */
function Foot({ m, p }: { readonly m: Guide; readonly p: GuidePageView }) {
  const at = useReadAt<HTMLElement>(m.address, p.id, !p.blocks.some((b) => b.kind === 'basics'));
  return (
    <nav className="gp-nx" ref={at} aria-label="The pages beside this one">
      {p.prev ? (
        <a href={p.prev.href}>
          <small>Before this</small>
          <b>{p.prev.title}</b>
        </a>
      ) : null}
      {p.next ? (
        <a href={p.next.href} className="n" onClick={() => keepRead(m.address, p.id)}>
          <span className="gp-na">
            <GuideArt art={p.next.art} />
          </span>
          <span>
            <small>Next</small>
            <b>{p.next.title}</b>
            <i>{p.next.line}</i>
          </span>
        </a>
      ) : null}
    </nav>
  );
}

/** An old link to a part that moved to another page goes on to it. */
function useMoved(moved: GuidePageView['moved']): void {
  useEffect(() => {
    if (!moved) return;
    const follow = (): void => {
      const to = moved[decodeURIComponent(location.hash.slice(1))];
      if (to) location.replace(to);
    };
    follow();
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, [moved]);
}

/** A page of the guide itself: its words between its head and the page after it. */
function Words({ m, p }: { readonly m: Guide; readonly p: GuidePageView }) {
  useMoved(p.moved);
  return (
    <article className="g-art gp">
      <header className={p.art ? 'gp-top' : undefined}>
        {p.art ? (
          <div className="gp-art">
            <GuideArt art={p.art} />
          </div>
        ) : null}
        <div>
          {p.kicker ? <p className="g-kick">{p.kicker}</p> : null}
          <BarTitle title={p.title} />
          {p.line ? <p className="lede">{p.line}</p> : null}
        </div>
      </header>
      <Blocks blocks={p.blocks} basics={<BasicsEnd m={m} p={p} />} note={(html) => (m.org ? <OrgNote org={m.org} html={html} /> : null)} onDone={(name) => keepDone(m.address, name)} />
      {p.check ? <PageCheck guide={m.address} page={p.id} check={p.check} /> : null}
      {p.quiz ? <QuizLink quiz={p.quiz} /> : null}
      {p.firsts ? <PageFirsts list={p.firsts} /> : null}
      <Foot m={m} p={p} />
    </article>
  );
}

/** A page of the reader's organization. */
function OwnPage({ org, p, on }: { readonly org: NonNullable<Guide['org']>; readonly p: GuidePageView; readonly on: NonNullable<GuidePageView['org']> }) {
  return (
    <article className="g-art gp go">
      <OrgHead org={org} p={p} />
      {on.list ? <OrgList org={org} /> : <Blocks blocks={p.blocks} basics={null} note={() => null} onDone={(name) => keepDone('help/at', name)} />}
      <OrgFoot on={on} />
    </article>
  );
}

function Page({ m, p }: { readonly m: Guide; readonly p: GuidePageView }) {
  const [open, setOpen] = useState(false);
  const phone = usePhone();
  const tail = useBar('tail');
  useEffect(() => setOpen(false), [p.id]);
  const all = m.parts.reduce((n, x) => n + x.pages.length, 0);
  return (
    <div className="g-doc">
      {phone && tail ? createPortal(
        <BarPick {...(p.no ? { count: `${p.no} of ${all}` } : {})}>
          <button type="button" aria-label="Every page of the guide" aria-expanded={open} aria-controls="g-tree" onClick={() => setOpen(!open)} />
        </BarPick>,
        tail,
      ) : null}
      <button type="button" className="g-here" aria-expanded={open} aria-controls="g-tree" onClick={() => setOpen(!open)}>
        <span>{p.no ? `${p.no} of ${all}: ${p.title}` : p.org ? p.title : m.name}</span>
        <Icon name="chevron" size={14} />
      </button>
      <Tree m={m} page={p} open={open} />
      {p.org && m.org ? <OwnPage org={m.org} p={p} on={p.org} /> : <Words m={m} p={p} />}
      <Beside p={p} />
    </div>
  );
}

export function GuideView({ view: m }: { readonly view: ViewOf<'guide'> }) {
  return <div className="g-guide">{m.page ? <Page key={m.page.id} m={m} p={m.page} /> : m.quiz ? <QuizPage key={m.quiz.id} guide={m.address} home={m.href} quiz={m.quiz} /> : <Home m={m} />}</div>;
}
