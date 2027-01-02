/**
 * A desk's team (VAN-5108): each person, whether they are there, and what
 * they have, with the calls and the mail the catalog holds read after the
 * page. A row opens to what its person has. There the manager gives it to
 * someone else, takes it back to the desk, or says who covers.
 */
import { useState, type FormEvent, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toWho } from '../../../hub/src/auth/address.ts';
import { dialHref } from '../../../hub/src/day/phone.ts';
import { byOwed, type DeskRow } from '../../../hub/src/service-desk/rows.ts';
import { personHref } from '../../../hub/src/service-desk/numbers/shape.ts';
import { capital, countWord, hourText, isOn, statusOf, type CallHours, type LivePerson, type Need, type TeamLive, type TeamPerson } from '../../../hub/src/service-desk/team-shape.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { MenuButton, WriteError } from '../kit/controls.tsx';
import { NobodyFace, PageHeader, PersonFace, PersonName } from '../kit/marks.tsx';
import { useActs } from '../lib/acts.tsx';
import { get } from '../lib/api.ts';
import { nameOf } from '../lib/people.ts';
import { useWrite } from '../lib/write.ts';
import { DeskTabs } from './desk-tabs.tsx';
import { Due, useMinute } from './service-desk.tsx';

const MINUTE = 60_000;
const DAY_MS = 86_400_000;
/** The row of what nobody has. */
const NOBODY = '';

type Team = ViewOf<'desk-team'>;

/** A row of the list: a person, what someone else's hands hold, or nobody. */
interface Row {
  readonly id: string;
  readonly person?: TeamPerson;
  /** Who has it, when it is no person of the desk: a team. */
  readonly other?: string;
  readonly has: readonly DeskRow[];
}

/** Everything the desk owes, by who has it: its people, anyone else who holds some of it, and nobody. */
function rowsOf(m: Team, live: TeamLive | undefined, now: number): Row[] {
  const all = [...m.rows, ...(live?.rows ?? [])].sort(byOwed(now));
  const known = new Set(m.people.map((p) => p.id));
  const others = [...new Set(all.flatMap((r) => (r.owner && !(r.of && known.has(r.of)) ? [r.owner] : [])))];
  const nobody = all.filter((r) => !r.owner);
  return [...m.people.map((person) => ({ id: person.id, person, has: all.filter((r) => r.of === person.id) })), ...others.map((other) => ({ id: `other:${other}`, other, has: all.filter((r) => r.owner === other && !(r.of && known.has(r.of))) })), ...(nobody.length ? [{ id: NOBODY, has: nobody }] : [])];
}

/** A mail is brought to the desk before anyone is given it. */
const canGive = (r: DeskRow): boolean => r.kind !== 'mail';

const KIND = { ticket: ['ticket', 'tickets'], call: ['call to return', 'calls to return'], mail: ['mail to answer', 'mails to answer'] } as const;
const some = (n: number, kind: DeskRow['kind']): string => `${n} ${KIND[kind][n === 1 ? 0 : 1]}`;

/** What nobody has, in a few words. */
function nobodyHas(has: readonly DeskRow[]): string {
  const kinds = (['ticket', 'call', 'mail'] as const).map((k) => [k, has.filter((r) => r.kind === k).length] as const).filter(([, n]) => n > 0);
  const [one] = kinds;
  if (!one) return '';
  if (kinds.length > 1) return kinds.map(([k, n]) => some(n, k)).join(', ');
  return one[1] === 1 ? `It is a ${KIND[one[0]][0]}` : `${one[1] === 2 ? 'Both' : 'All'} are ${KIND[one[0]][1]}`;
}

function underName(p: TeamPerson, live: LivePerson | undefined, has: number): string | undefined {
  if (live?.call) return live.call.with;
  if (p.off?.cover) return `${nameOf(p.off.cover)} covers`;
  if (p.off) return has ? 'Nobody covers' : undefined;
  return p.open ? `Has "${p.open.title}" open` : undefined;
}

/** One thing someone has: what it is, and how long it has. */
function Has({ r, now, dayHours, children }: { readonly r: DeskRow; readonly now: number; readonly dayHours: number; readonly children?: ReactNode }) {
  return (
    <li>
      {r.href ? <a href={r.href}>{r.title}</a> : r.number ? <a href={dialHref(r.number)} target="_blank" rel="noreferrer">{r.title}</a> : <span>{r.title}</span>}
      {r.waits ? <span className="qd-due plain">Waiting</span> : null}
      <Due r={r} dayHours={dayHours} now={now} />
      {children}
    </li>
  );
}

const KEEP = 'keep';
const DESK = 'desk';

/** What a person, or nobody, has; for the manager each with who has it from now on. */
function Give({ m, row, rows, live, now, onClose }: { readonly m: Team; readonly row: Row; readonly rows: readonly Row[]; readonly live: TeamLive | undefined; readonly now: number; readonly onClose: () => void }) {
  const w = useWrite();
  const client = useQueryClient();
  const { say, refresh } = useActs();
  const todo = (id: string): number => rows.find((x) => x.id === id)?.has.filter((r) => !r.waits).length ?? 0;
  const hands = m.people.filter((p) => p.email && p.id !== row.id);
  const [picked, setPicked] = useState<Readonly<Record<string, string>>>(() => {
    // What nobody has goes to whoever is there and has the least, until the manager says otherwise.
    const on = hands.filter((p) => isOn(p, live?.people[p.id])).map((p) => ({ email: p.email!, n: todo(p.id) }));
    if (row.id !== NOBODY || !on.length) return {};
    return Object.fromEntries(
      row.has.filter(canGive).map((r) => {
        const least = on.reduce((a, b) => (b.n < a.n ? b : a));
        least.n++;
        return [r.id, least.email];
      }),
    );
  });
  const give = row.has.filter((r) => canGive(r) && (picked[r.id] ?? KEEP) !== KEEP).map((r) => ({ id: r.id, to: picked[r.id] === DESK ? null : picked[r.id]! }));
  const name = row.person ? nameOf(row.person.who) : row.other;
  const send = (e: FormEvent): void => {
    e.preventDefault();
    void w.run('POST', '/api/v1/service-desk/give', { desk: m.space.slug, give }, async () => {
      say(give.length === 1 ? 'It changed hands.' : `${capital(countWord(give.length))} changed hands.`);
      await Promise.all([refresh(), client.invalidateQueries({ queryKey: ['desk-team', m.space.slug] })]);
      onClose();
    });
  };
  if (!row.has.length) return <p className="dt-none">{name} has nothing open.</p>;
  return (
    <form onSubmit={send}>
      <ul className="dt-has">
        {row.has.map((r) => (
          <Has key={r.id} r={r} now={now} dayHours={m.dayHours}>
            {m.runs && canGive(r) ? (
              <select className="field" aria-label={`Who has ${r.title}`} value={picked[r.id] ?? KEEP} onChange={(e) => setPicked({ ...picked, [r.id]: e.currentTarget.value })}>
                <option value={KEEP}>{name ? `Stays with ${name}` : 'Nobody yet'}</option>
                {hands.map((p) => (
                  <option key={p.id} value={p.email}>
                    {nameOf(p.who)}, {p.off ? 'off' : `${todo(p.id)} to do`}
                  </option>
                ))}
                {name ? <option value={DESK}>Back to the desk</option> : null}
              </select>
            ) : null}
          </Has>
        ))}
      </ul>
      {m.runs && row.has.some(canGive) ? (
        <div className="dt-acts">
          <button className="btn sm primary" disabled={!give.length || w.busy}>
            {give.length ? `Give out ${give.length}` : 'Give out'}
          </button>
        </div>
      ) : null}
      <WriteError text={w.error} />
    </form>
  );
}

/** Says that a person is away, until when, and who covers, or that they are here again. */
function AwayForm({ m, person, back }: { readonly m: Team; readonly person: TeamPerson; readonly back: string | undefined }) {
  const w = useWrite();
  const { say } = useActs();
  const tomorrow = new Date(Date.parse(m.today) + DAY_MS).toISOString().slice(0, 10);
  const hands = m.people.filter((p) => p.email && p.id !== person.id);
  const name = person.me ? 'You' : nameOf(person.who);
  const put = (body: Readonly<Record<string, unknown>>, done: string): void => void w.run('PUT', '/api/v1/service-desk/away', { desk: m.space.slug, ...(person.me ? {} : { who: person.email }), ...body }).then((ok) => ok && say(done));
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const cover = String(f.get('cover'));
    put({ back: String(f.get('back')), cover: cover || null }, cover ? `${nameOf(hands.find((h) => h.email === cover)!.who)} covers.` : `${name} ${person.me ? 'are' : 'is'} off.`);
  };
  return (
    <form className="dt-acts" key={`${person.off?.back}:${person.off?.cover}`} onSubmit={submit}>
      <label>
        {name} {person.me ? 'work' : 'works'} again on
        <input className="field" type="date" name="back" required min={tomorrow} defaultValue={person.off?.back ?? (back && back >= tomorrow ? back : tomorrow)} />
      </label>
      <label>
        Who covers
        <select className="field" name="cover" defaultValue={hands.find((h) => h.who === person.off?.cover)?.email ?? ''}>
          <option value="">Nobody</option>
          {hands.map((h) => (
            <option key={h.id} value={h.email}>
              {nameOf(h.who)}
            </option>
          ))}
        </select>
      </label>
      <button className="btn sm" disabled={w.busy}>
        {person.off ? 'Save' : person.me ? 'I am off until then' : `${name} is off until then`}
      </button>
      {person.off ? (
        <button type="button" className="btn sm" disabled={w.busy} onClick={() => put({ back: null }, `${name} ${person.me ? 'are' : 'is'} back.`)}>
          {person.me ? 'I am back' : `${name} is back`}
        </button>
      ) : null}
      <WriteError text={w.error} />
    </form>
  );
}

const WHEN = ['To do', 'Waiting', 'Calls today', 'Messages today', 'Solved today'] as const;

function People({ m, rows, live, now, open, onOpen }: { readonly m: Team; readonly rows: readonly Row[]; readonly live: TeamLive | undefined; readonly now: number; readonly open: string | undefined; readonly onOpen: (id: string | undefined) => void }) {
  return (
    <section className="dt-card" aria-label="The team right now">
      <table className="dt-list">
        <thead>
          <tr>
            <th scope="col">Right now</th>
            <th scope="col">
              <span className="sr-only">Status</span>
            </th>
            {WHEN.filter((h) => h !== 'Calls today' || live?.calls).map((h) => (
              <th key={h} scope="col" className="n">
                {h}
              </th>
            ))}
            <th scope="col">
              <span className="sr-only">Open</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const p = row.person;
            const l = p ? live?.people[p.id] : undefined;
            const is = p ? statusOf(p, l, m.opens, now) : undefined;
            const under = p ? underName(p, l, row.has.length) : row.other ? undefined : nobodyHas(row.has);
            const waits = row.has.filter((r) => r.waits).length;
            const on = open === row.id;
            const away = p?.off !== undefined || l?.is === 'off';
            const act = !m.runs ? 'Open' : row.id === NOBODY ? 'Give out' : away && row.has.length ? 'Give away' : 'Open';
            return [
              <tr key={row.id} id={`team-${row.id || 'nobody'}`}>
                <td>
                  <div className="dt-who">
                    {p || row.other ? <PersonFace who={p ? { id: p.id, name: p.who } : toWho(row.other!)} /> : <NobodyFace />}
                    <span>
                      <b>{p && p.email && (m.runs || p.me) ? <a href={personHref(m.space.slug, p.id)}>{nameOf(p.who)}</a> : p ? <PersonName who={{ id: p.id, name: p.who }} /> : row.other ? nameOf(row.other) : 'Nobody'}</b>
                      {under ? <small>{under}</small> : null}
                    </span>
                  </div>
                </td>
                <td>{is ? <span className={`dt-is ${is.tone}`}>{is.text}</span> : null}</td>
                <td className="n" data-of="to do">
                  {row.has.length - waits}
                </td>
                <td className="n" data-of="waiting">
                  {waits}
                </td>
                {live?.calls ? (
                  <td className="n" data-of={l?.calls === 1 ? 'call' : 'calls'}>
                    {p ? (l?.calls ?? 0) : null}
                  </td>
                ) : null}
                <td className="n" data-of={p?.messages === 1 ? 'message' : 'messages'}>
                  {p?.messages}
                </td>
                <td className="n" data-of="solved">
                  {p?.solved}
                </td>
                <td className="act">
                  <button type="button" className="btn sm" aria-expanded={on} aria-label={`${on ? 'Close' : act} ${p ? nameOf(p.who) : row.other ? nameOf(row.other) : 'what nobody has'}`} onClick={() => onOpen(on ? undefined : row.id)}>
                    {on ? 'Close' : act}
                  </button>
                </td>
              </tr>,
              on ? (
                <tr key={`${row.id}:open`} className="dt-open">
                  <td colSpan={live?.calls ? 8 : 7}>
                    <div className="dt-panel">
                      <Give key={row.has.map((r) => r.id).join()} m={m} row={row} rows={rows} live={live} now={now} onClose={() => onOpen(undefined)} />
                      {p?.email && (m.runs || p.me) ? <AwayForm m={m} person={p} back={l?.back} /> : null}
                    </div>
                  </td>
                </tr>
              ) : null,
            ];
          })}
        </tbody>
      </table>
    </section>
  );
}

const PARTS = [
  { k: 'nobody', cls: 'dt-gone', word: 'rang nobody' },
  { k: 'missed', cls: 'dt-rang', word: 'missed' },
  { k: 'answered', cls: 'dt-took', word: 'answered' },
] as const;

/** The calls of the latest working days by the hour they came in. */
function Calls({ calls: c }: { readonly calls: CallHours }) {
  const most = Math.max(1, ...c.hours.map((h) => h.answered + h.missed + h.nobody));
  const parts = PARTS.filter((p) => p.k !== 'missed' || c.hours.some((h) => h.missed));
  return (
    <section className="dt-card" aria-labelledby="dt-calls">
      <div className="dt-top">
        <h2 id="dt-calls">Calls by hour, last {c.days === 1 ? 'working day' : `${c.days} working days`}</h2>
        <span className="dt-key">
          {[...parts].reverse().map((p) => (
            <span key={p.k} className={p.cls}>
              {p.word}
            </span>
          ))}
        </span>
      </div>
      <ul className="dt-bars">
        {c.hours.map((h) => {
          const says = `${hourText(h.hour)} to ${hourText(h.hour + 1)}: ${[...parts].reverse().map((p) => `${h[p.k]} ${p.word}`).join(', ')}`;
          return (
            <li key={h.hour} title={says}>
              {parts.map((p) => (h[p.k] ? <i key={p.k} className={p.cls} style={{ height: `${(h[p.k] / most) * 78}%` }} /> : null))}
              <span aria-hidden="true">{hourText(h.hour)}</span>
              <span className="sr-only">{says}</span>
            </li>
          );
        })}
      </ul>
      <p className="dt-says">
        <b>{c.lead}</b>
        {c.rest}
      </p>
    </section>
  );
}

/** What needs the manager today, each with the one act that settles it. */
function Look({ m, needs, all, now, onOpen }: { readonly m: Team; readonly needs: readonly Need[]; readonly all: readonly DeskRow[]; readonly now: number; readonly onOpen: (id: string) => void }) {
  const [shown, setShown] = useState<string>();
  return (
    <section className="dt-card" aria-labelledby="dt-look">
      <div className="dt-top">
        <h2 id="dt-look">Look at these today</h2>
      </div>
      {needs.length ? (
        <ul className="dt-look">
          {needs.map((n) => {
            const act = n.act;
            const ids = 'rows' in act ? act.rows : undefined;
            const open = shown === n.id;
            return (
              <li key={n.id}>
                <div>
                  <b>{n.title}</b>
                  <small>{n.line}</small>
                </div>
                {'href' in act ? (
                  <a className="btn sm" href={act.href} aria-label={`${act.label}: ${n.title}`} {...(act.href.startsWith('/') ? {} : { target: '_blank', rel: 'noreferrer' })}>
                    {act.label}
                  </a>
                ) : (
                  <button type="button" className="btn sm" aria-label={`${open ? 'Close' : act.label}: ${n.title}`} {...(ids ? { 'aria-expanded': open } : {})} onClick={() => ('cover' in act ? onOpen(act.cover) : setShown(open ? undefined : n.id))}>
                    {open ? 'Close' : act.label}
                  </button>
                )}
                {open && ids ? (
                  <div className="dt-panel">
                    <ul className="dt-has">
                      {all
                        .filter((r) => ids.includes(r.id))
                        .map((r) => (
                          <Has key={r.id} r={r} now={now} dayHours={m.dayHours} />
                        ))}
                    </ul>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="dt-says">Nothing needs you now.</p>
      )}
    </section>
  );
}

export function DeskTeamView({ view: m }: { readonly view: Team }) {
  const now = useMinute(m.at);
  const [open, setOpen] = useState<string>();
  const q = useQuery({ queryKey: ['desk-team', m.space.slug], queryFn: ({ signal }) => get<TeamLive>(`/api/v1/service-desk/team/${encodeURIComponent(m.space.slug)}`, signal), enabled: m.live === true, refetchInterval: MINUTE, retry: false });
  const live = q.data;
  const rows = rowsOf(m, live, now);
  const free = rows.find((r) => r.id === NOBODY)?.has.filter(canGive) ?? [];
  const tickets = free.every((r) => r.kind === 'ticket');
  const needs = [...m.needs, ...(live?.needs ?? [])];
  const show = (id: string): void => {
    setOpen(id);
    requestAnimationFrame(() => document.getElementById(`team-${id || 'nobody'}`)?.scrollIntoView({ block: 'center' }));
  };
  return (
    <div className="dteam">
      <PageHeader
        title="Desk"
        mode={m.others.length ? <MenuButton label={m.space.name} ariaLabel="Which desk" align="left" items={m.others.map((o) => ({ label: o.name, href: o.href }))} /> : <span className="qd-of">{m.space.name}</span>}
        actions={
          m.runs && free.length ? (
            <button type="button" className="btn primary" onClick={() => show(NOBODY)}>
              Give out {free.length}
              {tickets ? (free.length === 1 ? ' ticket' : ' tickets') : ''}
            </button>
          ) : undefined
        }
      />
      <DeskTabs tabs={m.tabs} />
      <People m={m} rows={rows} live={live} now={now} open={open} onOpen={setOpen} />
      <div className="dt-two">
        {live?.calls ? <Calls calls={live.calls} /> : null}
        {m.runs ? <Look m={m} needs={needs} all={[...m.rows, ...(live?.rows ?? [])]} now={now} onOpen={show} /> : null}
      </div>
      {m.live && q.isPending ? <p className="dt-none">Reading the calls.</p> : q.isError ? <p className="dt-none">The calls could not be read. The page asks again by itself.</p> : null}
      {m.name ? (
        <p className="dt-none">
          To see calls here, <a href={m.name}>name the phone queue this desk answers</a>.
        </p>
      ) : null}
    </div>
  );
}
