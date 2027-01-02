/**
 * The Desk (VAN-5108): what the people of a service desk work from. One
 * list for every desk they stand on, its tickets, its missed calls, and the
 * customer mail nobody answered, the one longest past its time first. The
 * tickets come with the page; the rest is read after it, so a slow catalog
 * never holds them back. On a phone the first thing stands alone, with the rest under it.
 */
import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { dayOf, rowTime } from '../../../hub/src/day.ts';
import { dialHref } from '../../../hub/src/day/phone.ts';
import { byOwed, CUTS, inCut, lengthText, timeOf, type Cut, type DeskRow } from '../../../hub/src/service-desk/rows.ts';
import type { Customer } from '../../../hub/src/service-desk/customers/shape.ts';
import { countWord, type OnPhones } from '../../../hub/src/service-desk/team-shape.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { MenuButton } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { InBar, PageHeader } from '../kit/marks.tsx';
import { useActs } from '../lib/acts.tsx';
import { get, send } from '../lib/api.ts';
import { reloadPage } from '../lib/page-reload.ts';
import { nameOf } from '../lib/people.ts';
import { bringToDesk, canBring, MailActs, OwnMail, useDeskMail } from './desk-mail.tsx';
import { DeskTabs } from './desk-tabs.tsx';
import { HeldMail } from './held-mail.tsx';
import { DeskNews } from './playbook-tell.tsx';
import { navigate } from '../lib/router.ts';
import { usePhone } from '../lib/window-width.ts';

const MINUTE = 60_000;

type Desks = ViewOf<'service-desk'>['desks'];

const CUT_WORD: Readonly<Record<Cut, string>> = { mine: "Mine and nobody's", everyone: 'Everyone', waiting: 'Waiting on others' };
const NONE: Readonly<Record<Cut, string>> = { mine: 'Nothing needs you now.', everyone: 'Nothing needs the desk now.', waiting: 'Nothing waits on anyone else.' };

/** The hub's time now, as a page of the desk counts from it, and the page read again each minute while someone looks. */
export function useMinute(at: string): number {
  const client = useQueryClient();
  const read = useMemo(() => ({ hub: Date.parse(at), here: performance.now() }), [at]);
  const [here, setHere] = useState(read.here);
  useEffect(() => {
    const t = setInterval(() => {
      setHere(performance.now());
      if (document.visibilityState === 'visible') void reloadPage(client);
    }, MINUTE);
    return () => clearInterval(t);
  }, [client]);
  return read.hub + Math.max(0, here - read.here);
}

/** Who a call or a mail came from, and when: Acme, 9:58 AM, 40 seconds. */
const cameText = (r: DeskRow, now: number): string => [r.from, rowTime(r.since, dayOf(now)), r.seconds ? (r.seconds < 60 ? `${r.seconds} seconds` : lengthText(r.seconds * 1000, 24)) : undefined].filter(Boolean).join(', ');

/** What a row says of itself under its title, each part a sentence. */
function saysOf(r: DeskRow, now: number): string {
  const who = r.kind === 'ticket' && r.customer ? r.customer.name : r.who ? nameOf(r.who) : undefined;
  const parts = r.kind !== 'ticket' ? [cameText(r, now)] : r.waits ? [`Waits on ${who ?? 'the one who asked'}`] : [who];
  // A name the sentence after it starts with is said once.
  const once = !r.waits && !r.customer && who && r.says?.startsWith(`${who.split(' ')[0]!} `) ? [] : parts;
  return [...once, r.desk, r.priority].filter(Boolean).map((s) => `${s}.`).concat(r.says ?? []).join(' ');
}

const ownerOf = (r: DeskRow): string => (r.covered && r.owner ? `For ${nameOf(r.owner).split(' ')[0]!}` : r.mine ? 'You' : r.owner ? nameOf(r.owner) : 'Nobody');

/** Who answers the phones now, as a list in a sentence. */
const phonesSay = (on: readonly OnPhones[]): string => (on.length ? new Intl.ListFormat('en-US').format(on.map((x) => (x.me ? 'you' : nameOf(x.who).split(' ')[0]!))) : 'nobody');

/** A row's time, as a pill. */
export function Due({ r, dayHours, now }: { readonly r: DeskRow; readonly dayHours: number; readonly now: number }) {
  const t = timeOf(r, dayHours, now);
  return <span className={`qd-due ${t.tone}`}>{t.text}</span>;
}

/** What a row's press does: a ticket opens, a call is returned, a mail comes to the desk. */
function RowAct({ r, desks, primary = false }: { readonly r: DeskRow; readonly desks: Desks; readonly primary?: boolean }) {
  if (r.kind === 'mail') return <MailActs r={r} desks={desks} primary={primary} />;
  const look = `btn sm${primary ? ' primary' : ''}`;
  if (r.kind === 'call')
    return r.number ? (
      <a className={look} href={dialHref(r.number)} target="_blank" rel="noreferrer">
        Call back
      </a>
    ) : null;
  return (
    <a className={look} href={r.href} aria-label={`Open ${r.title}`}>
      Open
    </a>
  );
}

const ICON = { call: 'phone', mail: 'mail', ticket: 'chat' } as const;
const RowIcon = ({ r }: { readonly r: DeskRow }) => (
  <span className="qd-ic">
    <Icon name={ICON[r.kind]} size={16} />
  </span>
);

export function Rows({ rows, desks, dayHours, now }: { readonly rows: readonly DeskRow[]; readonly desks: Desks; readonly dayHours: number; readonly now: number }) {
  const call = rows.find((r) => r.kind === 'call');
  return (
    <ul className="qd-list">
      {rows.map((r) => (
        <li key={r.id}>
          <RowIcon r={r} />
          <span className="qd-t">
            {r.href ? <a href={r.href}>{r.title}</a> : <b>{r.title}</b>}
            <span>{saysOf(r, now)}</span>
          </span>
          <span className="qd-who">{ownerOf(r)}</span>
          <Due r={r} dayHours={dayHours} now={now} />
          <RowAct r={r} desks={desks} primary={r === call && timeOf(r, dayHours, now).tone !== 'plain'} />
        </li>
      ))}
    </ul>
  );
}

/** The phone's queue: the first thing alone, and what comes after it. */
function PhoneRows({ rows, desks, dayHours, now }: { readonly rows: readonly DeskRow[]; readonly desks: Desks; readonly dayHours: number; readonly now: number }) {
  const [past, setPast] = useState<readonly string[]>([]);
  const left = rows.filter((r) => !past.includes(r.id));
  const first = left[0] ?? rows[0];
  if (!first) return null;
  const then = [...left.filter((r) => r !== first), ...rows.filter((r) => r !== first && past.includes(r.id))];
  const who = [first.kind !== 'ticket' ? cameText(first, now) : first.customer ? first.customer.name : first.who ? nameOf(first.who) : undefined, first.priority, first.desk].filter(Boolean).join(', ');
  return (
    <>
      <section className="qd-first" aria-label="First">
        <div className="top">
          <Due r={first} dayHours={dayHours} now={now} />
          <span>{who}</span>
        </div>
        <h2>{first.title}</h2>
        {first.says ? <p>{first.says}</p> : null}
        <div className="acts">
          <RowAct r={first} desks={desks} primary />
          {left.length > 1 ? (
            <button type="button" className="btn sm" onClick={() => setPast([...past, first.id])}>
              Not now
            </button>
          ) : null}
        </div>
      </section>
      {then.length ? (
        <>
          <h2 className="qd-h">Then</h2>
          <ul className="qd-list">
            {then.map((r) => (
              <li key={r.id}>
                <RowIcon r={r} />
                <span className="qd-t">
                  {r.kind === 'mail' ? <b>{r.title}</b> : <a {...(r.href ? { href: r.href } : r.number ? { href: dialHref(r.number), target: '_blank', rel: 'noreferrer' } : {})}>{r.title}</a>}
                  <span>
                    {r.from ? `${r.from}. ` : ''}
                    {timeOf(r, dayHours, now).text}
                  </span>
                </span>
                {r.kind === 'mail' ? <RowAct r={r} desks={desks} /> : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </>
  );
}

function NewTicket({ desks }: { readonly desks: ViewOf<'service-desk'>['desks'] }) {
  const only = desks.length === 1 ? desks[0] : undefined;
  return only ? (
    <a className="btn" href={only.ask}>
      New ticket
    </a>
  ) : (
    <MenuButton label="New ticket" ariaLabel="New ticket" align="right" items={desks.map((d) => ({ label: d.name, href: d.ask }))} />
  );
}

/** The longest name a row says a second time, in letters. */
const SHORT = 14;

/** The rows with whose customer each ticket is, and on each call what else its customer has open. */
function withCustomers(rows: readonly DeskRow[], named: Readonly<Record<string, Customer>>): DeskRow[] {
  const open = new Map<string, number>();
  for (const r of rows) if (r.kind === 'ticket' && named[r.id]) open.set(named[r.id]!.key, (open.get(named[r.id]!.key) ?? 0) + 1);
  return rows.map((r) => {
    if (r.kind === 'ticket') return named[r.id] ? { ...r, customer: named[r.id]! } : r;
    const n = r.kind === 'call' && r.customer ? open.get(r.customer.key) : undefined;
    return n ? { ...r, says: `${r.says ?? ''} ${r.customer!.name.length > SHORT ? 'They have' : `${r.customer!.name} has`} ${countWord(n)} open ${n === 1 ? 'ticket' : 'tickets'}.`.trim() } : r;
  });
}

export function ServiceDeskView({ view: m }: { readonly view: ViewOf<'service-desk'> }) {
  const now = useMinute(m.at);
  const phone = usePhone();
  const { say, refresh } = useActs();
  const [cut, setCut] = useState<Cut>('mine');
  const [busy, setBusy] = useState(false);
  const calls = useQuery({ queryKey: ['desk-calls'], queryFn: ({ signal }) => get<{ calls: readonly DeskRow[]; phones?: readonly OnPhones[] }>('/api/v1/service-desk/calls', signal), enabled: m.calls === true, refetchInterval: MINUTE, retry: false });
  const mail = useDeskMail(m.mail === true);
  const named = useQuery({ queryKey: ['desk-tickets-named'], queryFn: ({ signal }) => get<{ tickets: Readonly<Record<string, Customer>> }>('/api/v1/service-desk/customers/tickets', signal), enabled: m.calls === true || m.mail === true, refetchInterval: 5 * MINUTE, retry: false });
  const rows = withCustomers([...m.tickets, ...(calls.data?.calls ?? []), ...(mail.data?.mail ?? [])], named.data?.tickets ?? {}).sort(byOwed(now));
  const count = (c: Cut): number => rows.filter((r) => inCut(r, c)).length;
  const shown = rows.filter((r) => inCut(r, cut));
  const next = rows.find((r) => inCut(r, 'mine'));
  const reading = [...(m.calls && calls.isPending ? ['missed calls'] : []), ...(m.mail && mail.isPending ? ['customer mail'] : [])];
  const missing = [...(calls.isError ? ['missed calls'] : []), ...(mail.isError ? ['customer mail'] : [])];

  const take = async (): Promise<void> => {
    if (!next) return;
    if (next.kind === 'call' && next.number) return void window.open(dialHref(next.number), '_blank', 'noreferrer');
    if (next.mine && next.href) return navigate(next.href);
    setBusy(true);
    try {
      if (canBring(next)) return await bringToDesk(next);
      const got = await send<{ href: string | null }>('POST', '/api/v1/service-desk/take', { ticket: next.id });
      if (got.href) return navigate(got.href);
      say('Somebody took the last one.');
      await refresh();
    } catch (err) {
      say(err instanceof Error ? err.message : 'That did not work. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const names = m.desks.map((d) => d.name).join(', ');
  return (
    <div className="sdesk">
      <PageHeader
        title="Desk"
        {...(phone ? {} : { mode: <span className="qd-of">{names}</span> })}
        actions={
          phone ? undefined : (
            <>
              <NewTicket desks={m.desks} />
              <button type="button" className="btn primary" disabled={!next || busy} onClick={() => void take()}>
                Take the next one
              </button>
            </>
          )
        }
      />
      <DeskTabs tabs={m.tabs} />
      {phone ? (
        <InBar>
          <span className="qd-need">{count('everyone') === 1 ? '1 needs us' : `${count('everyone')} need us`}</span>
        </InBar>
      ) : (
        <div className="qd-cuts" role="group" aria-label="What the list shows">
          {CUTS.map((c) => (
            <button key={c} type="button" aria-pressed={c === cut} onClick={() => setCut(c)}>
              {CUT_WORD[c]} {count(c)}
            </button>
          ))}
          {calls.data?.phones ? <span className="qd-phones">On the phones: {phonesSay(calls.data.phones)}</span> : null}
        </div>
      )}
      {missing.length ? <p className="qd-miss">The {missing.join(' and the ')} could not be read. The page asks again by itself.</p> : null}
      {!shown.length ? <p className="qd-none">{reading.length ? `Reading the ${reading.join(' and the ')}.` : NONE[cut]}</p> : phone ? <PhoneRows rows={shown} desks={m.desks} dayHours={m.dayHours} now={now} /> : <Rows rows={shown} desks={m.desks} dayHours={m.dayHours} now={now} />}
      {m.held ? <HeldMail /> : null}
      {mail.data ? <OwnMail own={mail.data.own} desks={m.desks} /> : null}
      <DeskNews news={m.news} />
      {phone ? (
        <p className="qd-more">
          {CUTS.filter((c) => c !== cut).map((c) => (
            <button key={c} type="button" onClick={() => setCut(c)}>
              {CUT_WORD[c]} {count(c)}
            </button>
          ))}
          <NewTicket desks={m.desks} />
          {m.tabs.filter((t) => !t.on).map((t) => (
            <a key={t.href} href={t.href}>
              {t.label}
            </a>
          ))}
        </p>
      ) : null}
    </div>
  );
}
