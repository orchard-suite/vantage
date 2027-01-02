/**
 * The customers of a desk (VAN-5108): the list of them with what each waits
 * for, and one customer's calls, mail, and tickets in the order they came.
 * That time is the same part on the catalog's page of a customer, on the
 * desk's own page of someone the catalog does not know, and, in short, on
 * the card beside a ticket.
 */
import { Fragment, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { dayOf, minuteText, nearDay, rowTime } from '../../../hub/src/day.ts';
import { dialHref } from '../../../hub/src/day/phone.ts';
import { customerHref, keyOf, openText, type CustomerRow, type CustomerStory, type How, type Moment, type TicketCustomer } from '../../../hub/src/service-desk/customers/shape.ts';
import { lengthText, whenSaid, type DeskRow } from '../../../hub/src/service-desk/rows.ts';
import { capital, countWord } from '../../../hub/src/service-desk/team-shape.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { Icon } from '../kit/icon.tsx';
import { PageHeader } from '../kit/marks.tsx';
import { Time } from '../kit/time.tsx';
import { get } from '../lib/api.ts';
import { nameOf } from '../lib/people.ts';
import { DeskTabs } from './desk-tabs.tsx';
import { Rows } from './service-desk.tsx';

const MINUTE = 60_000;
/** A list longer than this has a box to find one of it, and shows this many at first. */
const LONG = 12;
const AT_ONCE = 50;
/** How much of a customer's time shows before a press shows the rest. */
const PAST = 12;

const HOW: Readonly<Record<How, string>> = { call: 'by phone', mail: 'by mail', ticket: 'on a ticket' };
const firstOf = (who: string): string => nameOf(who).split(' ')[0]!;

/** Who last reached a customer: Gus, by phone, yesterday. */
const lastText = (l: CustomerRow['last'], now: number): string => (l ? `${l.me ? 'You' : firstOf(l.who)}, ${HOW[l.how]}, ${whenSaid(Date.parse(l.at), now)}` : 'Nobody lately');

const againText = (n: number): string => `Called ${n === 2 ? 'twice' : `${countWord(n)} times`}, no answer`;

/** A number nobody knows has no page worth opening first: whoever reads the list calls it. */
function number(key: string) {
  const k = keyOf(key);
  return k?.is === 'number' ? (
    <a className="dcu-call" href={dialHref(k.id)} target="_blank" rel="noreferrer">
      Call back
    </a>
  ) : null;
}

function Customers({ list, now }: { readonly list: { readonly customers: readonly CustomerRow[]; readonly dayHours: number }; readonly now: number }) {
  const [find, setFind] = useState('');
  const [shown, setShown] = useState(AT_ONCE);
  const words = find.trim().toLowerCase();
  const all = list.customers;
  const found = words ? all.filter((c) => c.name.toLowerCase().includes(words)) : all;
  if (!all.length) return <p className="dcu-none">No customer has anything open, and nobody was in touch lately.</p>;
  return (
    <>
      {all.length > LONG ? <input className="field dcu-find" type="search" placeholder="Find a customer" aria-label="Find a customer" value={find} onChange={(e) => setFind(e.target.value)} /> : null}
      {found.length ? (
        <div className="dcu-card">
          <table className="dcu-list">
            <thead>
              <tr>
                <th scope="col">Customer</th>
                <th scope="col">Open</th>
                <th scope="col">Waited longest</th>
                <th scope="col">Last in touch</th>
              </tr>
            </thead>
            <tbody>
              {found.slice(0, shown).map((c) => (
                <tr key={c.key}>
                  <th scope="row">
                    <a href={customerHref(c.key)}>{c.name}</a>
                    {c.again ? <span className="dcu-again">{againText(c.again)}</span> : null}
                  </th>
                  <td data-of="Open:">
                    {openText(c)}
                    {number(c.key)}
                  </td>
                  <td data-of="Waited:" className={c.late ? 'late' : undefined}>
                    {c.wait === undefined ? (c.tickets ? 'Waits on them' : '') : c.closed ? 'After hours' : lengthText(c.wait, list.dayHours)}
                  </td>
                  <td data-of="In touch:">{lastText(c.last, now)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="dcu-none">No customer by that name has anything open or was in touch lately.</p>
      )}
      {found.length > shown ? (
        <button type="button" className="oi-link" onClick={() => setShown(shown + AT_ONCE)}>
          {`Show ${Math.min(AT_ONCE, found.length - shown)} more`}
        </button>
      ) : null}
    </>
  );
}

export function DeskCustomersView({ view: m }: { readonly view: ViewOf<'desk-customers'> }) {
  const r = useQuery({ queryKey: ['desk-customers'], queryFn: ({ signal }) => get<NonNullable<typeof m.list>>('/api/v1/service-desk/customers', signal), enabled: !m.list, refetchInterval: MINUTE, retry: false });
  const list = m.list ?? r.data;
  return (
    <div className="dcust">
      <PageHeader title="Customers" mode={<span className="qd-of">{m.desks.join(', ')}</span>} />
      <DeskTabs tabs={m.tabs} />
      {list ? <Customers list={list} now={Date.now()} /> : <p className="dcu-none">{r.isError ? 'The calls and the mail could not be read. The page asks again by itself.' : 'Reading the calls and the mail.'}</p>}
    </div>
  );
}

const ICON = { call: 'phone', mail: 'mail', ticket: 'chat' } as const;

const MomentRow = ({ x }: { readonly x: Moment }) => (
  <li className={x.bad ? 'bad' : undefined}>
    <span className="qd-ic">
      <Icon name={ICON[x.kind]} size={16} />
    </span>
    <span className="t">
      {x.href ? <a href={x.href}>{x.title}</a> : <b>{x.title}</b>}
      {x.says ? <span>{x.says}</span> : null}
    </span>
    <Time at={x.at}>{minuteText(x.at)}</Time>
  </li>
);

/** A customer's own row says who asked, for the page says whose it is. */
const own = ({ customer: _, ...r }: DeskRow): DeskRow => {
  if (r.kind !== 'call') return r;
  const { from: __, ...call } = r;
  return call;
};

/** What a desk reads of one customer: what is open now, then everything in the order it came. */
export const useStory = (key: string | undefined) => useQuery({ queryKey: ['desk-customer', key], queryFn: ({ signal }) => get<CustomerStory>(`/api/v1/service-desk/customers/${encodeURIComponent(key!)}`, signal), enabled: key !== undefined, refetchInterval: MINUTE, retry: false });

export function Story({ r }: { readonly r: ReturnType<typeof useStory> }) {
  const [all, setAll] = useState(false);
  const s = r.data;
  if (!s) return <p className="dcu-none">{r.isError ? 'Their calls, mail, and tickets could not be read. Open the page again in a minute.' : 'Reading their calls, mail, and tickets.'}</p>;
  const now = Date.now();
  const shown = all ? s.past : s.past.slice(0, PAST);
  const days = [...new Set(shown.map((x) => dayOf(x.at)))];
  return (
    <section className="dcu-story" aria-label="Their calls, mail, and tickets">
      {s.last || s.again ? (
        <p className="dcu-lead">
          {s.again ? <b>{`They called ${s.again === 2 ? 'twice' : `${countWord(s.again)} times`}${s.last ? ' since' : ''}, and nobody answered. `}</b> : null}
          {s.last ? `Last in touch: ${lastText(s.last, now).replace(/^You/, 'you')}.` : null}
        </p>
      ) : null}
      {s.open.length ? (
        <>
          <h2>Open now</h2>
          <div className="qd-box">
            <Rows rows={s.open.map(own)} desks={[]} dayHours={s.dayHours} now={now} />
          </div>
        </>
      ) : null}
      <h2>Calls, mail, and tickets</h2>
      {days.length ? (
        days.map((d) => (
          <Fragment key={d}>
            <h3>{capital(nearDay(d, dayOf(now)))}</h3>
            <ul className="dcu-past">
              {shown.filter((x) => dayOf(x.at) === d).map((x) => (
                <MomentRow key={x.id} x={x} />
              ))}
            </ul>
          </Fragment>
        ))
      ) : (
        <p className="dcu-none">{`Nothing in the last ${s.days} days.`}</p>
      )}
      {s.past.length > shown.length ? (
        <button type="button" className="oi-link" onClick={() => setAll(true)}>
          {`Show ${s.past.length - shown.length} more`}
        </button>
      ) : days.length ? (
        <p className="dcu-none">{`Calls and mail go back ${s.days} days.`}</p>
      ) : null}
    </section>
  );
}

export function DeskCustomerView({ view: m }: { readonly view: ViewOf<'desk-customer'> }) {
  const r = useStory(m.key);
  return (
    <div className="dcust">
      <PageHeader title={m.name} />
      <Story r={r} />
    </div>
  );
}

/** Whose customer a ticket is, as the catalog knows them; nothing until it answers, or when it does not. */
export const useTicketCustomer = (ticket: string): TicketCustomer | undefined =>
  useQuery({ queryKey: ['desk-ticket-customer', ticket], queryFn: ({ signal }) => get<{ customer: TicketCustomer | null }>(`/api/v1/service-desk/customers/ticket/${encodeURIComponent(ticket)}`, signal), refetchInterval: MINUTE, retry: false }).data?.customer ?? undefined;

/** The customer beside the talk: whether they called, and what else they wait for. */
export function CustomerCard({ c, who, answers }: { readonly c: TicketCustomer; /** Whoever asked, by first name. */ readonly who: string; /** The reply under the talk reaches them. */ readonly answers: boolean }) {
  const now = Date.now();
  const says = (r: DeskRow): string => (r.kind === 'call' ? `${rowTime(r.since, dayOf(now))}. ${r.says ?? ''}` : r.kind === 'mail' ? `${r.from}, ${rowTime(r.since, dayOf(now))}` : (r.says ?? ''));
  return (
    <section className="tk-card">
      <h2>
        <a href={customerHref(c.key)}>{c.name}</a>
      </h2>
      {c.called ? (
        <p>
          {`${who} called ${whenSaid(Date.parse(c.called.at), now)} and nobody picked up.${answers ? ' Your reply answers that too.' : ''} `}
          <a href={dialHref(c.called.number)} target="_blank" rel="noreferrer">
            Call back
          </a>
        </p>
      ) : null}
      {c.open.map((r) => (
        <p key={r.id}>
          {r.href ? <a href={r.href}>{r.title}</a> : <span className="t">{r.title}</span>}
          <span>{says(r)}</span>
        </p>
      ))}
      {c.called || c.open.length ? null : <p>Nothing else of theirs is open.</p>}
    </section>
  );
}
