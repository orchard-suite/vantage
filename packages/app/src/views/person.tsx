/**
 * A person's page (VAN-5102): who they are, what they look after, what they
 * did lately, and their badges. Everyone reads the same page, each with the
 * lines they may open; its owner sees one more part under it, for them
 * alone (person-own.tsx), and changes what the page says right on it.
 */
import { useState, type ReactNode } from 'react';
import type { ShownBadge, ToldBadge } from '../../../hub/src/badges/shown.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { BadgeButton, BadgeWords, Chips, useLooked } from '../kit/badge-parts.tsx';
import { Icon, type IconName } from '../kit/icon.tsx';
import { PageTitle, PersonFace } from '../kit/marks.tsx';
import { ViewTabs } from '../kit/view-tabs.tsx';
import { AboutForm, ChooseBadges, Fresh, OwnPartView } from './person-own.tsx';

type PersonPage = ViewOf<'person'>;
type Badges = NonNullable<PersonPage['profile']['badges']>;

/** The badges set apart at the top, and how many of the rest a page shows before a press. */
const SHOWCASE = 6;
const FIRST_ROWS = 8;
const FIRST_PINS = 9;
const WORKS: Readonly<Record<PersonPage['profile']['worksOn'][number]['kind'], IconName>> = { space: 'spaces', scopes: 'layers' };
const LATELY: Readonly<Record<PersonPage['profile']['lately'][number]['kind'], IconName>> = { item: 'check', record: 'record', page: 'page', diagram: 'diagram', deck: 'deck' };

export const Head = ({ children, aside }: { readonly children: ReactNode; readonly aside?: ReactNode }) => (
  <div className="pf-h">
    <h2>{children}</h2>
    {aside}
  </div>
);

function Showcase({ list, mine }: { readonly list: readonly ShownBadge[]; readonly mine: boolean }) {
  if (!list.length) return mine ? <p className="pf-none">Your badges show here as you earn them.</p> : null;
  return (
    <ul className="pf-big">
      {list.map((b) => (
        <li key={b.id}>
          <BadgeButton art={b} size={104} mark={b.mark} rare={b.rare} />
          <BadgeWords b={b} />
        </li>
      ))}
    </ul>
  );
}

type Order = 'out' | 'new' | 'part';
const ORDERS = [
  ['out', 'Stands out'],
  ['new', 'Newest'],
  ['part', 'By part'],
] as const;

const Row = ({ b }: { readonly b: ShownBadge }) => (
  <li>
    <BadgeButton art={b} size={40} mark={b.mark} rare={b.rare} />
    <div>
      <BadgeWords b={b} />
    </div>
  </li>
);

/** Every badge past the showcase, in the order the reader picks. */
function BadgeList({ badges }: { readonly badges: Badges }) {
  const [order, setOrder] = useState<Order>('out');
  const [open, setOpen] = useState(false);
  // By what stands out, the showcase holds the first of them already; any other order starts from all.
  const list = order === 'out' ? badges.badges.slice(SHOWCASE) : order === 'new' ? [...badges.badges].sort((a, b) => (b.at ?? '').localeCompare(a.at ?? '')) : badges.badges;
  if (badges.badges.length <= SHOWCASE) return null;
  const chips = <Chips label="Order the badges by" options={ORDERS} on={order} pick={setOrder} />;
  if (order === 'part') {
    const parts = [...new Set(list.map((b) => b.part))];
    return (
      <section className="pf-list">
        {chips}
        {parts.map((p) => (
          <div key={p}>
            <h3>{p}</h3>
            <ul className="pf-rows">
              {list.filter((b) => b.part === p).map((b) => (
                <Row key={b.id} b={b} />
              ))}
            </ul>
          </div>
        ))}
      </section>
    );
  }
  const shown = open ? list : list.slice(0, FIRST_ROWS);
  return (
    <section className="pf-list">
      {chips}
      <ul className="pf-rows">
        {shown.map((b) => (
          <Row key={b.id} b={b} />
        ))}
      </ul>
      {shown.length < list.length ? (
        <button type="button" className="pf-more" onClick={() => setOpen(true)}>
          And {list.length - shown.length} more
        </button>
      ) : null}
    </section>
  );
}

/** The firsts they have done, each with what it was for. */
function Firsts({ list }: { readonly list: readonly ToldBadge[] }) {
  const [open, setOpen] = useState(false);
  const shown = open ? list : list.slice(0, FIRST_PINS);
  return (
    <section className="pf-list">
      <Head aside={<span className="pf-n">{list.length}</span>}>Firsts</Head>
      <ul className="pf-rows three">
        {shown.map((f) => (
          <li key={f.id}>
            <BadgeButton art={f} size={30} />
            <div>
              <BadgeWords b={f} />
            </div>
          </li>
        ))}
      </ul>
      {shown.length < list.length ? (
        <button type="button" className="pf-more" onClick={() => setOpen(true)}>
          And {list.length - shown.length} more
        </button>
      ) : null}
    </section>
  );
}

/** Rows of what someone works on, or did lately. */
function Lines({ title, rows, none }: { readonly title: string; readonly rows: readonly { readonly key: string; readonly icon: IconName; readonly title: string; readonly href?: string; readonly line: string; readonly day?: string }[]; readonly none: string }) {
  return (
    <section>
      <Head>{title}</Head>
      {rows.length ? (
        <ul className="pf-lines">
          {rows.map((r) => (
            <li key={r.key}>
              <Icon name={r.icon} size={14} />
              <div>
                {r.href ? <a href={r.href}>{r.title}</a> : <b>{r.title}</b>}
                <span>{r.line}</span>
              </div>
              {r.day ? <time>{r.day}</time> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="pf-none">{none}</p>
      )}
    </section>
  );
}

export function PersonView({ view: m }: { readonly view: PersonPage }) {
  const p = m.profile;
  const [edit, setEdit] = useState<'about' | 'badges' | null>(null);
  useLooked(m.mine && p.badges ? m.readAt : undefined);
  const badges = p.badges;
  const done = (): void => setEdit(null);
  const top = badges?.badges.slice(0, SHOWCASE) ?? [];
  const showcase = badges && (top.length > 0 || m.mine);
  return (
    <div className="prof" data-badges={m.back ? `of=${encodeURIComponent(p.id)}&as=others` : `of=${encodeURIComponent(p.id)}`}>
      {m.tabs.length ? <ViewTabs label={p.name} tabs={m.tabs} /> : null}
      {m.back ? (
        <p className="pf-as">
          <Icon name="eye" size={14} />
          This is your page as others see it. Each of them sees only the spaces and work they may open.
          <a href={m.back}>Back to yours</a>
        </p>
      ) : null}
      {m.fresh ? <Fresh fresh={m.fresh} picked={badges?.badges.slice(0, SHOWCASE).map((b) => b.id) ?? []} /> : null}
      <div className={showcase ? 'pf-top' : 'pf-top one'}>
        <div className="pf-who">
          <PersonFace who={m.who} size="lg" />
          <PageTitle>{p.name}</PageTitle>
          {p.role || p.team ? <p className="pf-role">{[p.role, p.team].filter(Boolean).join(', ')}</p> : null}
          {p.left ? <p className="pf-left">No longer here</p> : null}
          {p.manager ? (
            <p className="pf-boss">
              Reports to <a href={`/people/${encodeURIComponent(p.manager.id)}`}>{p.manager.name}</a>
            </p>
          ) : null}
          {edit === 'about' ? (
            <AboutForm about={p.about} ask={p.ask} done={done} />
          ) : (
            <>
              {p.about ? <p className="pf-about">{p.about}</p> : m.mine ? <p className="pf-about none">Say what you do, and what people can ask you.</p> : null}
              {p.ask.length ? (
                <ul className="pf-ask" aria-label="Ask about">
                  {p.ask.map((a) => (
                    <li key={a}>{a}</li>
                  ))}
                </ul>
              ) : null}
              {m.mine ? (
                <button type="button" className="pf-link" onClick={() => setEdit('about')}>
                  {p.about || p.ask.length ? 'Change this' : 'Write it'}
                </button>
              ) : null}
            </>
          )}
          {m.manage ? (
            <a className="pf-manage" href={m.manage}>
              Manage access
            </a>
          ) : null}
        </div>
        {showcase ? (
          <section>
            <Head
              aside={
                m.mine && badges.total && edit !== 'badges' ? (
                  <button type="button" className="pf-link" onClick={() => setEdit('badges')}>
                    Choose badges
                  </button>
                ) : null
              }
            >
              Showcase
            </Head>
            {edit === 'badges' ? <ChooseBadges badges={badges} hide={m.hide ?? { all: false, ids: [] }} done={done} /> : <Showcase list={top} mine={m.mine} />}
            {m.mine && m.hide?.all ? <p className="pf-none">Only you see your badges now.</p> : null}
          </section>
        ) : null}
      </div>
      <div className="pf-cols">
        <Lines title="Works on" none={m.mine ? 'No space or program names you yet.' : 'Nothing here that you may open.'} rows={p.worksOn.map((w) => ({ key: w.title, icon: WORKS[w.kind], title: w.title, line: w.line, ...(w.href ? { href: w.href } : {}) }))} />
        <Lines title="Lately" none={m.mine ? 'Nothing in the last 90 days.' : 'Nothing in the last 90 days that you may open.'} rows={p.lately.map((l) => ({ key: l.href, icon: LATELY[l.kind], title: l.title, href: l.href, line: l.line, day: l.day }))} />
      </div>
      {badges ? <BadgeList badges={badges} /> : null}
      {badges?.firsts.length ? <Firsts list={badges.firsts} /> : null}
      {m.own ? <OwnPartView own={m.own} /> : null}
    </div>
  );
}

