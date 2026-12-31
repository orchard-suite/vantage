/**
 * Everything the reader asked for, in every space (VAN-3155 point 14): open
 * requests first, a question on one answered under its row, then the drafts
 * they have not sent, what is closed, and what each sent draft became. The
 * Inbox draws it as a tab, and it is the whole home of a reader who writes
 * in no space. asked.ts in the hub reads it; every row says only what the
 * request's public view says.
 */
import type { ReactNode } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { Asked, AskedRow, SentRow } from '../../../hub/src/tracking/asked.ts';
import type { AskPlace } from '../../../hub/src/tracking/request-door.ts';
import type { RequestDraft } from '../../../hub/src/tracking/request-drafts.ts';
import { toWho } from '../../../hub/src/auth/address.ts';
import { dayOf, nearDay } from '../../../hub/src/day.ts';
import { MenuButton, WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { PageHeader, PersonFace, Ring } from '../kit/marks.tsx';
import { useActs } from '../lib/acts.tsx';
import { nameOf } from '../lib/people.ts';
import { useWrite } from '../lib/write.ts';
import { Ago } from './desk-marks.tsx';
import { ItemQuestion } from './item-question.tsx';

/** One draft, through the hub's API. */
export const draftApi = (id: string): string => `/api/v1/me/request-drafts/${encodeURIComponent(id)}`;

/** The form a draft was written on, filled with it. */
const draftForm = (d: RequestDraft): string => `/request/${encodeURIComponent(d.kind.replace('/', ':'))}?draft=${encodeURIComponent(d.id)}`;

/** Where the reader may ask for something new: the one space, or a choice of them. */
export function AskFor({ places }: { readonly places: readonly AskPlace[] }) {
  if (!places.length) return null;
  if (places.length === 1)
    return (
      <a className="btn sm primary" href={places[0]!.href}>
        <Icon name="plus" size={14} />
        New request
      </a>
    );
  return <MenuButton label="New request" ariaLabel="New request, to which space or person" align="right" items={places.map((s) => ({ label: s.name, href: s.href, ...(s.person ? { lead: <PersonFace who={toWho(s.person)} size="sm" /> } : {}) }))} />;
}

function Section({ id, title, n, act, children }: { readonly id: string; readonly title: string; readonly n: number; /** What the heading's line offers, at its end. */ readonly act?: ReactNode; readonly children: ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <div className="yr-h">
        <h2 id={id}>
          {title} <span className="n">{n}</span>
        </h2>
        {act}
      </div>
      {children}
    </section>
  );
}

/** A request: its title, where it stands, its latest public note, and the question that waits on the reader, answered here. */
function Request({ r }: { readonly r: AskedRow }) {
  const { refresh, say } = useActs();
  return (
    <li className={r.card ? 'yr-asks' : undefined} data-key={r.key}>
      <a className="ib-row" href={r.href}>
        <Ring cls={r.cls} />
        <span className="ib-t">
          <b>{r.title}</b>
          <span className="ib-why">
            <span className="ib-key">{r.key}</span>
            <span className="yr-state">{r.state}</span>
            <span>{r.space}</span>
            {r.joined ? <span>You joined it</span> : null}
            {r.asked ? <span>{r.asked} people asked for it</span> : null}
            {r.waits ? <span>A question waits for someone else</span> : null}
          </span>
          {r.note ? (
            <span className="yr-note">
              <span className="yr-by">
                {nameOf(r.note.by)}, <Ago at={r.note.at} />:
              </span>{' '}
              {r.note.text}
            </span>
          ) : null}
        </span>
        <span className="ib-side">Filed {nearDay(r.filed)}</span>
      </a>
      {r.card ? (
        <div className="yr-q">
          <ItemQuestion
            card={r.card}
            onDone={(text) => {
              say(`${r.key}: ${text}`);
              void refresh();
            }}
          />
        </div>
      ) : null}
    </li>
  );
}

/** A draft: sent in one press, opened on its form, or taken away. A refusal says what it still needs, and the draft stays. */
function Draft({ d }: { readonly d: RequestDraft }) {
  const { refresh, say } = useActs();
  const w = useWrite();
  const send = (): void =>
    void w.run<{ readonly key: string }>('POST', `${draftApi(d.id)}/send`, {}, async (a) => {
      say(`Sent to ${d.space} as ${a.key}.`);
      await refresh();
    });
  const remove = (): void => {
    if (window.confirm(`Remove the draft "${d.title}"? This cannot be undone.`)) void w.run('DELETE', draftApi(d.id), undefined);
  };
  return (
    <li className="ib-row yr-draft" data-draft={d.id}>
      <Icon name="pencil" size={16} />
      <span className="ib-t">
        <b>{d.title}</b>
        <span className="ib-why">
          <span>For {d.space}</span>
          <span>
            Written <Ago at={d.edited} />
          </span>
        </span>
        <WriteError text={w.error} />
      </span>
      <span className="yr-acts" role="group" aria-label={`Draft: ${d.title}`}>
        <button type="button" className="btn sm primary" disabled={w.busy} onClick={send}>
          Send
        </button>
        <a className="btn sm" href={draftForm(d)}>
          Edit
        </a>
        <button type="button" className="btn sm ghost" disabled={w.busy} onClick={remove}>
          Remove
        </button>
      </span>
    </li>
  );
}

/** A draft that was sent, as the request it became. */
const Sent = ({ s }: { readonly s: SentRow }) => (
  <li>
    <a className="ib-row" href={s.href}>
      <Ring cls={s.cls} />
      <span className="ib-t">
        <b>{s.title}</b>
        <span className="ib-why">
          <span>Became</span>
          <span className="ib-key">{s.key}</span>
          <span className="yr-state">{s.state}</span>
          <span>{s.space}</span>
        </span>
      </span>
      <span className="ib-side">Sent {nearDay(dayOf(s.sent))}</span>
    </a>
  </li>
);

/** The whole list; `at` is the address of one of its pages, and `act` sits on the first heading's line. */
export function YourRequests({ list: a, at, act }: { readonly list: Asked; readonly at: (page: number) => string; readonly act?: ReactNode }) {
  const closed = (r: AskedRow): boolean => r.cls === 'done' || r.cls === 'parked';
  const open = a.rows.filter((r) => !closed(r));
  const shut = a.rows.filter(closed);
  const first = a.page === 1;
  return (
    <div className="yourreqs">
      {open.length || first ? (
        <Section id="yr-open" title="Open" n={a.open} act={act}>
          {open.length ? <ul className="ib-list-flat">{open.map((r) => <Request key={r.key} r={r} />)}</ul> : <p className="none-here">{a.closed ? 'Nothing you asked for is open.' : a.places.length ? 'You have asked for nothing yet. What you ask for shows here, with where it stands.' : 'You have asked for nothing yet.'}</p>}
        </Section>
      ) : null}
      {first && a.drafts.length ? (
        <Section id="yr-drafts" title="Drafts" n={a.drafts.length}>
          <ul className="ib-list-flat">{a.drafts.map((d) => <Draft key={d.id} d={d} />)}</ul>
        </Section>
      ) : null}
      {first && a.sent.length ? (
        <Section id="yr-sent" title="Drafts you sent" n={a.sent.length}>
          <ul className="ib-list-flat">{a.sent.map((s) => <Sent key={s.id} s={s} />)}</ul>
        </Section>
      ) : null}
      {shut.length ? (
        <Section id="yr-closed" title="Closed" n={a.closed}>
          <ul className="ib-list-flat">{shut.map((r) => <Request key={r.key} r={r} />)}</ul>
        </Section>
      ) : null}
      {a.pages > 1 ? (
        <p className="stk-pager">
          {a.page > 1 ? (
            <a className="btn sm" href={at(a.page - 1)}>
              Back
            </a>
          ) : null}
          {a.page < a.pages ? (
            <a className="btn sm" href={at(a.page + 1)}>
              Show more
            </a>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}

/** The home of a reader who asks other spaces for things and writes in none. */
export function YourRequestsView({ view }: { readonly view: ViewOf<'your-requests'> }) {
  return (
    <>
      <PageHeader
        tile={{ form: 'icon', icon: 'send' }}
        title="Your requests"
        actions={
          <>
            <a className="btn sm ghost" href="/?show=today">
              Open Today
            </a>
            <AskFor places={view.places} />
          </>
        }
      />
      <YourRequests list={view} at={(n) => (n > 1 ? `/?page=${n}` : '/')} />
    </>
  );
}
