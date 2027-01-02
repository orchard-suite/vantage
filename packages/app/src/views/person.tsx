/**
 * A person's page (VAN-5102): who they are, what they look after, what they
 * did lately, and their badges. Everyone reads the same page, each with the
 * lines they may open; its owner sees one more part under it, for them
 * alone (person-own.tsx), and changes what the page says right on it.
 */
import { Fragment, useState, type ReactNode } from 'react';
import type { ShownBadge, ToldBadge } from '../../../hub/src/badges/shown.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { BadgeButton, BadgeWords, Chips, useLooked } from '../kit/badge-parts.tsx';
import { Icon, type IconName } from '../kit/icon.tsx';
import { NamedIn } from '../kit/named-in.tsx';
import { ViewTabs } from '../kit/view-tabs.tsx';
import { Cover } from './person-cover.tsx';
import { AboutForm, ChooseBadges, Fresh, OwnPartView } from './person-own.tsx';

type PersonPage = ViewOf<'person'>;
type Badges = NonNullable<PersonPage['profile']['badges']>;

/** The badges set apart at the top, and how many of the rest a page shows before a press. */
const SHOWCASE = 6;
const FIRST_ROWS = 8;
const FIRST_PINS = 9;
/** The spaces drawn in full, and how many of the rest are named before a press. */
const ROWS = 4;
const NAMES = 6;
const LATELY: Readonly<Record<PersonPage['profile']['lately'][number]['kind'], IconName>> = { item: 'check', record: 'record', page: 'page', diagram: 'diagram', deck: 'deck' };

export const Head = ({ children, aside }: { readonly children: ReactNode; readonly aside?: ReactNode }) => (
  <div className="pf-h">
    <h2>{children}</h2>
    {aside}
  </div>
);

/** The badges that stand first, on their shelf, or the choice of them. */
function Shelf({ badges, view: m, choosing, choose, done }: { readonly badges: Badges; readonly view: PersonPage; readonly choosing: boolean; readonly choose: () => void; readonly done: () => void }) {
  const top = badges.badges.slice(0, SHOWCASE);
  if (!top.length) return null;
  const below = badges.badges.length > SHOWCASE || badges.firsts.length > 0;
  return (
    <section className="pf-shelf">
      <header>
        <h2>Showcase</h2>
        {m.mine && !choosing ? (
          <button type="button" className="pf-link" onClick={choose}>
            Choose badges
          </button>
        ) : null}
        {below ? <a href="#badges">{badges.total} in all</a> : null}
      </header>
      {choosing ? (
        <ChooseBadges badges={badges} hide={m.hide ?? { all: false, ids: [] }} done={done} />
      ) : (
        <ul className={top.length === 4 ? 'four' : undefined}>
          {top.map((b) => (
            <li key={b.id}>
              <BadgeButton art={b} size={92} mark={b.mark} rare={b.rare} />
              <BadgeWords b={b} />
            </li>
          ))}
        </ul>
      )}
      {m.mine && m.hide?.all ? <p className="pf-none">Your badges are not on the page others see.</p> : null}
    </section>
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

/** Names in a sentence, the first few, and the rest on a press: "Also runs Beacon, Comet, and 3 more". */
function Named({ lead, list }: { readonly lead: string; readonly list: readonly { readonly title: string; readonly href?: string }[] }) {
  const [open, setOpen] = useState(false);
  if (!list.length) return null;
  const shown = open || list.length <= NAMES + 1 ? list : list.slice(0, NAMES);
  const rest = list.length - shown.length;
  return (
    <p className="pf-also">
      {lead}{' '}
      {shown.map((x, i) => (
        <Fragment key={x.href ?? x.title}>
          {i === 0 ? null : i < shown.length - 1 || rest ? ', ' : shown.length > 2 ? ', and ' : ' and '}
          {x.href ? <a href={x.href}>{x.title}</a> : x.title}
        </Fragment>
      ))}
      {rest ? (
        <>
          , and{' '}
          <button type="button" onClick={() => setOpen(true)}>
            {rest} more
          </button>
        </>
      ) : null}
    </p>
  );
}

/** What they run, else what they build in: the ones with something under way now in full, the rest by name. */
function Runs({ profile: p, mine }: { readonly profile: PersonPage['profile']; readonly mine: boolean }) {
  const first = p.runs.length ? p.runs : p.builds;
  // They come with what is under way first, so the rest starts where that ends.
  const full = Math.min(ROWS, first.filter((w) => w.now).length || first.length);
  return (
    <section>
      <h2 className="pf-title">{p.runs.length || !p.builds.length ? 'Runs' : 'Builds in'}</h2>
      {first.length ? (
        <ul className="pf-lines">
          {first.slice(0, full).map((w) => (
            <li key={w.slug}>
              <i aria-hidden="true">{w.title.replace(/[^\p{L}\p{N}]/gu, '').charAt(0).toUpperCase() || '?'}</i>
              <div>
                <a href={w.href}>{w.title}</a>
                {w.now ? (
                  <span>
                    <b>Now</b> {w.now}
                  </span>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      <Named lead={p.runs.length ? 'Also runs' : 'Also builds in'} list={first.slice(full)} />
      {p.runs.length ? <Named lead="Builds in" list={p.builds} /> : null}
      <Named lead="Looks after" list={p.after.map((title) => ({ title }))} />
      {first.length || p.after.length ? null : <p className="pf-also">{mine ? 'No space or program names you yet.' : 'Nothing here that you may open.'}</p>}
    </section>
  );
}

/** What they finished, decided, and wrote in the last 90 days. */
function Lately({ rows, mine }: { readonly rows: PersonPage['profile']['lately']; readonly mine: boolean }) {
  return (
    <section>
      <h2 className="pf-title">Lately</h2>
      {rows.length ? (
        <ul className="pf-lines">
          {rows.map((l) => (
            <li key={l.href}>
              <Icon name={LATELY[l.kind]} size={14} />
              <div>
                <a href={l.href}>{l.title}</a>
                <span>{l.line}</span>
              </div>
              <time>{l.day}</time>
            </li>
          ))}
        </ul>
      ) : (
        <p className="pf-also">{mine ? 'Nothing in the last 90 days.' : 'Nothing in the last 90 days that you may open.'}</p>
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
  return (
    <div className="prof pf-page" data-badges={m.back ? `of=${encodeURIComponent(p.id)}&as=others` : `of=${encodeURIComponent(p.id)}`}>
      {m.tabs.length ? <ViewTabs label={p.name} tabs={m.tabs} /> : null}
      {m.back ? (
        <p className="pf-as">
          <Icon name="eye" size={14} />
          This is your page as others see it. Each of them sees only the spaces and work they may open.
          <a href={m.back}>Back to yours</a>
        </p>
      ) : null}
      {m.fresh ? <Fresh fresh={m.fresh} picked={badges?.badges.slice(0, SHOWCASE).map((b) => b.id) ?? []} /> : null}
      <Cover view={m} editing={edit === 'about'} edit={() => setEdit('about')} />
      {edit === 'about' ? <AboutForm about={p.about} ask={p.ask} done={done} /> : null}
      {badges ? <Shelf badges={badges} view={m} choosing={edit === 'badges'} choose={() => setEdit('badges')} done={done} /> : null}
      <div className="pf-cols">
        <Runs profile={p} mine={m.mine} />
        <Lately rows={p.lately} mine={m.mine} />
      </div>
      {m.named.in.length ? (
        <section>
          <h2 className="pf-title">Named in</h2>
          <NamedIn list={m.named} />
        </section>
      ) : null}
      {badges && (badges.badges.length > SHOWCASE || badges.firsts.length) ? (
        <div id="badges" className="pf-rest">
          <BadgeList badges={badges} />
          {badges.firsts.length ? <Firsts list={badges.firsts} /> : null}
        </div>
      ) : null}
      {m.own ? <OwnPartView own={m.own} /> : null}
    </div>
  );
}
