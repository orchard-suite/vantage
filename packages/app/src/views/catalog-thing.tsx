/**
 * One thing of the estate's catalog, a customer, a laptop, or a service
 * (VAN-3222): every item about it first, open ones before closed ones,
 * then its facts and its history, all read live as the reader. Every kind
 * of thing is drawn the same way, by the names its catalog gives.
 */
import { useState } from 'react';
import type { ThingItem } from '../../../hub/src/catalog/thing-items.ts';
import type { ThingChange, ThingFact, ThingTie } from '../../../hub/src/catalog/thing.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { createSpaces } from '../../../hub/src/web/create-model.ts';
import { atText, nearDay } from '../../../hub/src/day.ts';
import { Icon } from '../kit/icon.tsx';
import { PageHeader, PersonName, Ring } from '../kit/marks.tsx';
import { Time } from '../kit/time.tsx';
import { useActs } from '../lib/acts.tsx';
import { useFrame } from '../lib/frame.ts';
import { nameOf } from '../lib/people.ts';
import { Story, useStory } from './desk-customers.tsx';

/** How many facts and changes the page says before a press shows the rest. */
const FACTS = 12;
const PAST = 8;

const HEALTH = { green: ['ok', 'Healthy'], amber: ['warn', 'Worth a look'], red: ['bad', 'Needs attention'] } as const;

/** An item: its title, where it stands, what kind it is, and whose. */
const Item = ({ r }: { readonly r: ThingItem }) => (
  <li>
    <a className="ib-row" href={r.href}>
      <Ring cls={r.cls} />
      <span className="ib-t">
        <b>{r.title}</b>
        <span className="ib-why">
          <span className="ib-key">{r.key}</span>
          <span className="yr-state">{r.state}</span>
          <span>{`${r.kind} in ${r.space}`}</span>
          {r.owner ? (
            <span>
              <PersonName who={r.owner} />
            </span>
          ) : null}
        </span>
      </span>
      <span className="ib-side">Filed {nearDay(r.filed)}</span>
    </a>
  </li>
);

/** The items about it, open ones first; a page of the list may hold both. */
function Items({ m, told }: { readonly m: ViewOf<'catalog-thing'>; /** The tickets the page says above already, by their address. */ readonly told: ReadonlySet<string> }) {
  const { open, closed, page, pages } = m.items;
  const rows = m.items.rows.filter((r) => !told.has(r.href));
  if (!rows.length && m.items.rows.length && pages === 1) return null;
  const shut = (r: ThingItem): boolean => r.cls === 'done' || r.cls === 'parked';
  const live = rows.filter((r) => !shut(r));
  const over = rows.filter(shut);
  const at = (n: number): string => (n > 1 ? `${m.thing.href}?page=${n}` : m.thing.href);
  return (
    <section className="th-items" aria-labelledby="th-items">
      <h2 id="th-items">
        Requests and work <span className="n">{open + closed}</span>
      </h2>
      {live.length ? <ul className="ib-list-flat">{live.map((r) => <Item key={r.key} r={r} />)}</ul> : page === 1 ? <p className="th-note">{closed ? 'Nothing about it is open.' : 'Nobody has asked for anything about it yet, or not where you can read it.'}</p> : null}
      {over.length ? (
        <>
          <h3>{`Closed (${closed})`}</h3>
          <ul className="ib-list-flat">{over.map((r) => <Item key={r.key} r={r} />)}</ul>
        </>
      ) : null}
      {pages > 1 ? (
        <p className="stk-pager">
          {page > 1 ? (
            <a className="btn sm" href={at(page - 1)}>
              Back
            </a>
          ) : null}
          {page < pages ? (
            <a className="btn sm" href={at(page + 1)}>
              Show more
            </a>
          ) : null}
        </p>
      ) : null}
    </section>
  );
}

const said = (f: ThingFact) =>
  f.at ? (
    <Time at={f.at}>{atText(f.at)}</Time>
  ) : f.href ? (
    <a href={f.href} {...(/^https?:/.test(f.href) ? { target: '_blank', rel: 'noreferrer' } : {})}>
      {f.text}
    </a>
  ) : (
    f.text
  );

/** Its facts, as the catalog holds them now. */
function Facts({ m }: { readonly m: ViewOf<'catalog-thing'> }) {
  const [all, setAll] = useState(false);
  const { facts, drawnThere, page } = m.thing;
  const shown = all ? facts : facts.slice(0, FACTS);
  return (
    <section aria-labelledby="th-facts">
      <h2 id="th-facts">Facts</h2>
      {facts.length ? (
        <dl className="th-facts">
          {shown.map((f) => (
            <div key={f.id} style={{ display: 'contents' }}>
              <dt>{f.label}</dt>
              <dd>{said(f)}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="th-note">The catalog holds no facts about it that you may see.</p>
      )}
      {facts.length > shown.length ? (
        <button type="button" className="oi-link" onClick={() => setAll(true)}>
          {`Show ${facts.length - shown.length} more`}
        </button>
      ) : null}
      {drawnThere && page ? (
        <p className="th-note">
          {`${drawnThere} more ${drawnThere === 1 ? 'is' : 'are'} drawn `}
          <a className="th-out" href={page} target="_blank" rel="noreferrer">
            in Orrery
          </a>
          .
        </p>
      ) : null}
    </section>
  );
}

const Ties = ({ ties }: { readonly ties: readonly ThingTie[] }) =>
  ties.length ? (
    <section aria-labelledby="th-ties">
      <h2 id="th-ties">Tied to</h2>
      <dl className="th-facts">
        {ties.map((t) => (
          <div key={t.label} style={{ display: 'contents' }}>
            <dt>{t.label}</dt>
            <dd>
              {t.things.map((x, i) => (
                <span key={x.href}>
                  {i ? ', ' : ''}
                  <a href={x.href}>{x.title}</a>
                </span>
              ))}
              {t.more ? ` and ${t.more} more` : ''}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  ) : null;

/** What happened to it, newest first. */
function Past({ history, older, page }: { readonly history: readonly ThingChange[]; readonly older?: true | undefined; readonly page?: string | undefined }) {
  const [all, setAll] = useState(false);
  const shown = all ? history : history.slice(0, PAST);
  return (
    <section className="th-past" aria-labelledby="th-past">
      <h2 id="th-past">History</h2>
      {history.length ? (
        <ul>
          {shown.map((h, i) => (
            <li key={`${h.at}-${i}`}>
              <span>{h.what}</span>
              <Time at={h.at}>{atText(h.at)}</Time>
              {h.by || h.times ? <small>{[h.by ? `From ${nameOf(h.by)}` : '', h.times ? `${h.times} times since ${atText(h.since!)}` : ''].filter(Boolean).join('. ')}</small> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="th-note">The catalog has seen no change to it yet.</p>
      )}
      {history.length > shown.length ? (
        <button type="button" className="oi-link" onClick={() => setAll(true)}>
          {`Show ${history.length - shown.length} more`}
        </button>
      ) : older && page ? (
        <p className="th-note">
          Older changes are{' '}
          <a className="th-out" href={page} target="_blank" rel="noreferrer">
            in Orrery
          </a>
          .
        </p>
      ) : null}
    </section>
  );
}

export function CatalogThingView({ view: m }: { readonly view: ViewOf<'catalog-thing'> }) {
  const t = m.thing;
  const story = useStory(m.customer);
  const told = new Set(story.data?.past.flatMap((x) => x.href ?? []));
  const { create } = useActs();
  const frame = useFrame();
  const writes = createSpaces(frame.workspaces, frame.shell.spaces, undefined).length > 0;
  const health = t.health ? HEALTH[t.health.level] : undefined;
  return (
    <>
      <PageHeader
        tile={{ form: 'icon', icon: 'layers' }}
        title={t.title}
        sub={[
          t.kindTitle,
          health ? (
            <span className={`pill ${health[0]}`} title={t.health!.reasons.join('; ') || undefined}>
              {t.health!.reasons[0] ?? health[1]}
            </span>
          ) : null,
          t.missing ? 'The catalog no longer finds it where it came from' : null,
          t.page ? (
            <a className="th-out" href={t.page} target="_blank" rel="noreferrer">
              Open in Orrery
            </a>
          ) : null,
        ]}
        actions={
          <>
            {m.ask ? (
              <a className="btn sm primary" href={m.ask}>
                <Icon name="plus" size={14} />
                New request
              </a>
            ) : null}
            {writes ? (
              <button type="button" className="btn sm" onClick={() => create({ form: 'item', about: { target: m.about, title: t.title } })}>
                <Icon name="plus" size={14} />
                New task
              </button>
            ) : null}
          </>
        }
      />
      <div className="thingpage">
        {m.customer ? <Story r={story} /> : null}
        <Items key={m.items.page} m={m} told={told} />
        <aside className="th-side" aria-label="What the catalog says">
          <Facts key={t.href} m={m} />
          <Ties ties={t.ties} />
        </aside>
        <Past history={t.history} older={t.older} page={t.page} />
      </div>
    </>
  );
}
