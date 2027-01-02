/**
 * How a desk is doing over thirty days (VAN-5108 point 3): the numbers its
 * Playbook picked, where a ticket's time goes, how much mail reaches the
 * desk's own address, and its customers. Every number opens the cases it
 * counts. The calls, the mail, and the customers are read after the page.
 */
import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ask, isFew, ofText, percent, shareText, WHAT_WORDS, type CustomerLine, type DeskLine, type LiveNumbers, type MailShare, type Says, type SpentShare, type Tile, type What } from '../../../hub/src/service-desk/numbers/shape.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { MenuButton, WriteError } from '../kit/controls.tsx';
import { PageHeader } from '../kit/marks.tsx';
import { useActs } from '../lib/acts.tsx';
import { get } from '../lib/api.ts';
import { useWrite } from '../lib/write.ts';
import { CasesDialog, type Ask } from './desk-cases.tsx';
import { DeskTabs } from './desk-tabs.tsx';

type Numbers = ViewOf<'desk-numbers'>;
type Open = (ask: Omit<Ask, 'slug' | 'before' | 'all'> & { readonly slug?: string }) => void;

/** A number in the text or in a table that opens what it counts. */
function Opens({ children, label, onOpen }: { readonly children: ReactNode; readonly label: string; readonly onOpen: () => void }) {
  return (
    <button type="button" className="dn-opens" aria-haspopup="dialog" aria-label={label} onClick={onOpen}>
      {children}
    </button>
  );
}

function Tiles({ m, live, waits, open }: { readonly m: Numbers; readonly live: LiveNumbers | undefined; readonly waits: boolean; readonly open: Open }) {
  const tiles = m.picks.flatMap((what): { readonly what: What; readonly tile?: Tile }[] => {
    const tile = what === 'calls' ? live?.calls : m.tiles.find((t) => t.what === what);
    // The calls keep their place while they are read, so nothing moves when they come.
    return tile ? [{ what, tile }] : what === 'calls' && waits ? [{ what }] : [];
  });
  return (
    <ul className="dn-tiles">
      {tiles.map(({ what, tile }) => (
        <li key={what}>
          <button type="button" className="dn-tile" aria-haspopup="dialog" disabled={!tile} onClick={() => open({ what })}>
            <span className="dn-big">{tile?.big ?? <span className="sr-only">Reading</span>}</span>
            <b>{WHAT_WORDS[what]}</b>
            <small>{tile?.line ?? 'Reading the calls'}</small>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Each desk by itself, by name, with the rule it counts by. */
function Desks({ desks, live, open }: { readonly desks: readonly DeskLine[]; readonly live: LiveNumbers | undefined; readonly open: Open }) {
  const all = desks[0]!.cells.map((c) => c.what).filter((w) => w !== 'calls' || (live && Object.values(live.desks).some((t) => t !== 'None')));
  return (
    <section className="dn-card dn-wide" aria-label="Each desk">
      <table className="dn-table">
        <thead>
          <tr>
            <th scope="col">Desk</th>
            {all.map((w) => (
              <th key={w} scope="col">
                {WHAT_WORDS[w]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {desks.map((d) => (
            <tr key={d.slug}>
              <th scope="row">
                <a href={d.href}>{d.name}</a>
              </th>
              {all.map((w) => {
                const cell = d.cells.find((c) => c.what === w);
                const text = w === 'calls' ? (live?.desks[d.slug] ?? '') : (cell?.text ?? '');
                return (
                  <td key={w} data-of={WHAT_WORDS[w]}>
                    {text && text !== 'None' ? (
                      <Opens label={`${WHAT_WORDS[w]}, ${d.name}: ${text}`} onOpen={() => open({ what: w, slug: d.slug })}>
                        {text}
                      </Opens>
                    ) : (
                      text
                    )}
                    {cell?.rule ? <small>{cell.rule}</small> : null}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Sentences({ says, open }: { readonly says: readonly Says[]; readonly open: Open }) {
  return says.map((s) => (
    <p key={s.what} className="dn-says">
      {s.parts[0]}
      <Opens label={`${s.parts.join('')} See them`} onOpen={() => open({ what: s.what })}>
        {s.parts[1]}
      </Opens>
      {s.parts[2]}
    </p>
  ));
}

const boldFirst = (text: string): ReactNode => {
  const at = text.lastIndexOf(' with ');
  return (
    <>
      <b>{text.slice(0, at)}</b>
      {text.slice(at)}
    </>
  );
};

function Spent({ spent, says, open }: { readonly spent: SpentShare | undefined; readonly says: readonly Says[]; readonly open: Open }) {
  return (
    <section className="dn-card" aria-labelledby="dn-spent">
      <h2 id="dn-spent">Where a ticket spends its time</h2>
      {spent ? (
        <>
          <p className="dn-sub">
            Half are solved in{' '}
            <Opens label={`Half are solved in ${spent.half}. See the ${spent.of} solved tickets`} onOpen={() => open({ what: 'time' })}>
              {spent.half}
            </Opens>
          </p>
          <div className="dn-bar" aria-hidden="true">
            {spent.parts.map((x) => (x.size ? <i key={x.who} className={`dn-${x.who}`} style={{ flexGrow: x.size }} /> : null))}
          </div>
          <ul className="dn-key">
            {spent.parts.map((x) => (x.size ? <li key={x.who}>{boldFirst(x.text)}</li> : null))}
          </ul>
        </>
      ) : (
        <p className="dn-sub">No ticket was solved in this time.</p>
      )}
      <Sentences says={says} open={open} />
    </section>
  );
}

const WEEKS = ['', 'one week', 'two weeks', 'three weeks', 'four weeks', 'five weeks', 'six weeks', 'seven weeks', 'eight weeks'];

/** The customers the mail names before the rest are asked for. */
const FIRST = 5;

/** The share of customer mail that reaches the desk's own address, each point four weeks in a row. */
function Mail({ mail, past, open }: { readonly mail: MailShare; readonly past: boolean; readonly open: Open }) {
  const [all, setAll] = useState(false);
  const now = mail.points.at(-1)!;
  const then = mail.points[0]!;
  const weeks = `the last four weeks${past ? ' of that time' : ''}`;
  const drawn = mail.points.every((p) => !isFew(p));
  const top = Math.max(mail.goal, ...mail.points.map(percent));
  const y = (p: number): number => 100 - (88 * p) / top;
  const x = (i: number): number => (100 * i) / (mail.points.length - 1);
  return (
    <section className="dn-card" aria-labelledby="dn-mail">
      <div className="dn-top">
        <h2 id="dn-mail">Mail that reaches the shared address</h2>
        <Opens label={`${shareText(now)}. See the mail`} onOpen={() => open({ what: 'mail' })}>
          {shareText(now)}
        </Opens>
      </div>
      <p className="dn-sub">
        {drawn ? `${percent(then)}% ${WEEKS[mail.points.length - 1]} earlier. ` : isFew(now) ? `In ${weeks}. ` : `${ofText(now)} in ${weeks}. `}The goal is {mail.goal}%.
      </p>
      {drawn ? (
        <div className="dn-chart" role="img" aria-label={`The share by four weeks: ${mail.points.map((p) => `${percent(p)}%`).join(', ')}`}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <line className="goal" x1="0" x2="100" y1={y(mail.goal)} y2={y(mail.goal)} />
            <line className="base" x1="0" x2="100" y1="100" y2="100" />
            <polyline points={mail.points.map((p, i) => `${x(i)},${y(percent(p))}`).join(' ')} />
          </svg>
          <i style={{ top: `${y(percent(now))}%` }} />
        </div>
      ) : null}
      {mail.customers.length ? (
        <p className="dn-sub">
          {(all ? mail.customers : mail.customers.slice(0, FIRST)).map((c, i) => (
            <span key={c.key}>
              {i ? ', ' : ''}
              {c.name}{' '}
              <Opens label={`${c.name}, ${shareText(c.now)}. See the mail`} onOpen={() => open({ what: 'mail', customer: c.key })}>
                {shareText(c.now)}
              </Opens>
            </span>
          ))}
          {!all && mail.customers.length > FIRST ? (
            <>
              ,{' '}
              <button type="button" className="dn-see" onClick={() => setAll(true)}>
                {mail.customers.length - FIRST} more
              </button>
            </>
          ) : null}
        </p>
      ) : null}
    </section>
  );
}

/** Who asked for how much, how it went, and what they ask most. */
function Customers({ m, live, open }: { readonly m: Numbers; readonly live: LiveNumbers; readonly open: Open }) {
  const [all, setAll] = useState(false);
  const calls = live.customers.some((c) => c.calls !== undefined);
  const asks = live.customers.some((c) => c.asks);
  const rows = all ? live.customers : live.customers.slice(0, 10);
  const num = (c: CustomerLine, what: What, n: number | undefined, of: string): ReactNode => (n ? <Opens label={`${c.name}: ${n} ${of}`} onOpen={() => open({ what, customer: c.key })}>{n.toLocaleString('en-US')}</Opens> : (n ?? ''));
  return (
    <section className="dn-card dn-wide" aria-label="Customers">
      <table className="dn-table">
        <thead>
          <tr>
            <th scope="col">Customer</th>
            <th scope="col" className="n">
              Tickets
            </th>
            {calls ? (
              <>
                <th scope="col" className="n">
                  Calls
                </th>
                <th scope="col" className="n">
                  Called again in 2 days
                </th>
              </>
            ) : null}
            <th scope="col" className="n">
              Solved in time
            </th>
            {asks ? <th scope="col">What they ask most</th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => {
            return (
              <tr key={c.key}>
                <th scope="row">{c.name}</th>
                <td className="n" data-of="Tickets">
                  {num(c, 'came', c.tickets, 'tickets')}
                </td>
                {calls ? (
                  <>
                    <td className="n" data-of="Calls">
                      {num(c, 'again', c.calls, 'calls')}
                    </td>
                    <td className="n" data-of="Called again in 2 days">
                      {c.again ?? ''}
                    </td>
                  </>
                ) : null}
                <td className="n" data-of="Solved in time">
                  {c.solve.of ? (
                    <Opens label={`${c.name}: solved in time, ${shareText(c.solve)}`} onOpen={() => open({ what: 'solve', customer: c.key })}>
                      {shareText(c.solve)}
                    </Opens>
                  ) : null}
                </td>
                {asks ? <td className="dn-asks" data-of="What they ask most">{c.asks}</td> : null}
              </tr>
            );
          })}
        </tbody>
      </table>
      {live.customers.length > rows.length ? (
        <button type="button" className="btn sm" onClick={() => setAll(true)}>
          Show all {live.customers.length}
        </button>
      ) : live.more ? (
        <p className="dn-sub">{live.more.toLocaleString('en-US')} more asked for less.</p>
      ) : null}
      {m.cut ? <p className="dn-sub">There were more tickets than this page counts, so the oldest are left out.</p> : null}
    </section>
  );
}

function Monthly({ on }: { readonly on: boolean }) {
  const w = useWrite();
  const { say } = useActs();
  return (
    <>
      <button type="button" className="btn" aria-pressed={on} disabled={w.busy} onClick={() => void w.run('PUT', '/api/v1/service-desk/monthly', { on: !on }).then((ok) => ok && say(on ? 'They are not sent any more.' : 'These numbers come to you by email on the first of each month.'))}>
        {on ? 'Sent monthly' : 'Send monthly'}
      </button>
      <WriteError text={w.error} />
    </>
  );
}

export function DeskNumbersView({ view: m }: { readonly view: Numbers }) {
  const [asked, setAsked] = useState<Ask>();
  const open: Open = (a) => setAsked({ slug: m.space.slug, before: m.before, ...(m.all && !a.slug ? { all: true } : {}), ...a });
  const q = ask({ ...(m.all ? { all: '1' } : {}), ...(m.before ? { before: String(m.before) } : {}) });
  const r = useQuery({ queryKey: ['desk-numbers', m.space.slug, q], queryFn: ({ signal }) => get<LiveNumbers>(`/api/v1/service-desk/numbers/${encodeURIComponent(m.space.slug)}${q}`, signal), retry: false });
  const live = r.data;
  const when = m.when.find((w) => w.on)!;
  return (
    <div className="dnum">
      <PageHeader
        title="Desk"
        mode={
          m.of.length ? (
            <nav className="dn-of" aria-label="Numbers for">
              <span>Numbers for</span>
              {m.of.map((d) => (
                <a key={d.href} href={d.href} {...(d.on ? { 'aria-current': 'page' as const } : {})}>
                  {d.label}
                </a>
              ))}
            </nav>
          ) : (
            <span className="qd-of">{m.space.name}</span>
          )
        }
        actions={
          <>
            <MenuButton label={when.label} ariaLabel="Which days" items={m.when.map((x) => ({ label: x.label, href: x.href }))} />
            {m.monthly === undefined ? null : <Monthly on={m.monthly} />}
          </>
        }
      />
      <DeskTabs tabs={m.tabs} />
      <Tiles m={m} live={live} waits={r.isPending && m.live === true} open={open} />
      {m.desks ? <Desks desks={m.desks} live={live} open={open} /> : null}
      <div className="dn-two">
        <Spent spent={m.spent} says={[...(live?.says ?? []), ...m.says]} open={open} />
        {live?.mail ? <Mail mail={live.mail} past={m.before > 0} open={open} /> : null}
      </div>
      {live?.customers.length ? <Customers m={m} live={live} open={open} /> : null}
      {r.isError ? <p className="dn-sub">The calls, the mail, and the customers could not be read. Load the page again in a minute.</p> : null}
      {asked ? <CasesDialog of={asked} onClose={() => setAsked(undefined)} /> : null}
    </div>
  );
}
