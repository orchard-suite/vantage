/**
 * What an organization adds to Vantage's guide, as its people see it: a
 * band on the home, a group in the tree, a box on a page it adds to, and
 * the parts of its own pages. Its own sign is on each, so nobody takes its
 * words for Vantage's.
 */
import type { GuidePageView, OrgMark, OrgOnGuide, OrgOnPage, OrgSubject } from '../../../hub/src/web/guide-model.ts';
import { LIST_AGENTS, LIST_TOOLS } from '../../../hub/src/web/guide-org-parts.ts';
import { BarTitle } from '../kit/marks.tsx';
import { usePageTheme } from '../chat/media/page-theme.ts';

/** The most agents the band names; the rest are on their own page. */
const BAND_AGENTS = 6;

/** The organization's sign, for the light or the dark the reader has on; its first letter where its style has no logo. */
export function Mark({ mark }: { readonly mark: OrgMark }) {
  const dark = usePageTheme().appearance === 'dark';
  const src = dark ? mark.dark : mark.light;
  return src ? (
    <img className={`go-mark${mark.wide ? ' wide' : ''}`} src={src} alt="" />
  ) : (
    <span className="go-mark letter" aria-hidden="true">
      {mark.letter}
    </span>
  );
}

const firstSentence = (s: string): string => /^[\s\S]*?[.!?](?=\s|$)/.exec(s)?.[0] ?? s;

function Agent({ a }: { readonly a: OrgSubject }) {
  const words = (
    <>
      <b>{a.title}</b>
      <span>{firstSentence(a.line)}</span>
    </>
  );
  return a.href ? <a href={a.href}>{words}</a> : <p>{words}</p>;
}

/** The home's band: the reader's agents, what Sprout can use, and how people work here. */
export function OrgBand({ org }: { readonly org: OrgOnGuide }) {
  if (!org.agents.length && !org.tools.length && !org.links.length) return null;
  return (
    <section className="go-band" aria-labelledby="go-band">
      <header>
        <Mark mark={org.mark} />
        <div>
          <h2 id="go-band">At {org.name}</h2>
          <p>What your organization added, and how it works here.</p>
        </div>
      </header>
      <div className="go-cols">
        {org.agents.length ? (
          <div>
            <h3>Your agents</h3>
            {org.agents.slice(0, BAND_AGENTS).map((a) => (
              <Agent key={a.title} a={a} />
            ))}
            {org.agents.length > BAND_AGENTS ? (
              <a href={org.list}>
                <b>All {org.agents.length} agents</b>
              </a>
            ) : null}
          </div>
        ) : null}
        <div>
          {org.tools.length ? (
            <>
              <h3>What Sprout can use here</h3>
              <p className="go-chips">
                {org.tools.map((t) => (
                  <a key={t.title} href={t.href ?? `${org.list}#${LIST_TOOLS}`}>
                    {t.title}
                  </a>
                ))}
              </p>
            </>
          ) : null}
          {org.links.length ? (
            <>
              <h3>How we work</h3>
              {org.links.map((l) => (
                <a key={l.id} href={l.href}>
                  <b>{l.title}</b>
                </a>
              ))}
            </>
          ) : null}
        </div>
      </div>
    </section>
  );
}

/** The organization's pages, first in the tree. */
export function OrgGroup({ org, page }: { readonly org: OrgOnGuide; readonly page: string }) {
  if (!org.tree.length) return null;
  const own = org.tree.some((x) => x.id === page && location.pathname === new URL(x.href, location.origin).pathname);
  return (
    <section className="go-tree">
      <b>
        <Mark mark={org.mark} />
        At {org.name}
      </b>
      {org.tree.map((x) => (
        <a key={x.id} href={x.href} {...(own && x.id === page ? { 'aria-current': 'page' as const } : {})}>
          {x.title}
        </a>
      ))}
    </section>
  );
}

/** What the organization adds to a page of Vantage's own. */
export function OrgNote({ org, html }: { readonly org: OrgOnGuide; readonly html: string }) {
  return (
    <aside className="go-note">
      <Mark mark={org.mark} />
      <div>
        <b>At {org.name}</b>
        <div dangerouslySetInnerHTML={{ __html: html }} />
      </div>
    </aside>
  );
}

const COUNT = ['', 'One', 'Two', 'Three', 'Four'];

/** The top of one of the organization's pages, with what its agent or tool says of itself. */
export function OrgHead({ org, p }: { readonly org: OrgOnGuide; readonly p: GuidePageView }) {
  const facts = p.org?.facts;
  return (
    <>
      <header className="go-t-top">
        <Mark mark={org.mark} />
        <div>
          <p className="g-kick">{p.kicker}</p>
          <BarTitle title={p.title} />
        </div>
      </header>
      {p.line ? <p className="lede">{p.line}</p> : null}
      {facts?.length ? (
        <>
          <dl className="go-facts">
            {facts.map((f) => (
              <div key={f.name}>
                <dt>{f.name}</dt>
                <dd>{f.says}</dd>
              </div>
            ))}
          </dl>
          <p className="go-src">
            These {(COUNT[facts.length] ?? String(facts.length)).toLowerCase()} come from the {p.org?.about} itself, so they are always right. {p.org?.run ? <a href={p.org.run}>See its last run</a> : null}
          </p>
        </>
      ) : null}
    </>
  );
}

/** Every agent the reader can use, and every tool Sprout can use for them. */
export function OrgList({ org }: { readonly org: OrgOnGuide }) {
  const card = (a: OrgSubject) => (
    <>
      <b>{a.title}</b>
      <p>{a.line}</p>
      <span className={a.may ? undefined : 'on'}>{a.may ? 'Turn it on' : 'You have it'}</span>
    </>
  );
  return (
    <>
      {org.agents.length ? (
        <section className="go-cards" id={LIST_AGENTS} aria-label="Your agents">
          {org.agents.map((a) =>
            a.href ? (
              <a key={a.title} href={a.href}>
                {card(a)}
              </a>
            ) : (
              <div key={a.title}>{card(a)}</div>
            ),
          )}
        </section>
      ) : null}
      {org.tools.length ? (
        <section className="g-words">
          <h2 id={LIST_TOOLS}>What Sprout can use here</h2>
          <div className="gx-cards">
            <table>
              <thead>
                <tr>
                  <th scope="col">Tool</th>
                  <th scope="col">What it does</th>
                  <th scope="col">What stays yours</th>
                </tr>
              </thead>
              <tbody>
                {org.tools.map((t) => (
                  <tr key={t.title}>
                    <td>{t.href ? <a href={t.href}>{t.title}</a> : t.title}</td>
                    <td>{t.line}</td>
                    <td>{t.yours}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
      {org.ask ? (
        <p className="go-more">
          {org.name} has agents and tools for other teams too. <a href={org.ask}>Ask for one</a>
        </p>
      ) : null}
    </>
  );
}

/** Who keeps the page, which version it was last right of, and where to say it is wrong. */
export function OrgFoot({ on }: { readonly on: OrgOnPage }) {
  if (on.list || !(on.keeper || on.version !== undefined || on.wrong)) return null;
  return (
    <footer className="go-by">
      {on.keeper ? (
        <span>
          Kept by {on.keeper.team ? 'the ' : ''}
          <b>{on.keeper.name}</b>
        </span>
      ) : null}
      {on.version !== undefined ? (
        <span>
          Right as of <b>version {on.version}</b> of the {on.about}
        </span>
      ) : null}
      {on.wrong ? <a href={on.wrong}>Something is wrong here</a> : null}
    </footer>
  );
}
