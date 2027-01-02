/**
 * A desk's ticket (VAN-3094 point 9): what was said, oldest first, and the
 * box that answers it right under. A reply ends with what happens next: the
 * writer writes again at a time, waits for whoever asked, or it is solved.
 * Beside it stands what the desk does when the customer goes quiet, and
 * what else they asked. Everything else of a ticket is on its item page.
 */
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { dayOf, instantOf, minuteText, nearDay } from '../../../hub/src/day.ts';
import { timeAhead } from '../../../hub/src/service-desk/rows.ts';
import { blankSays, LOOK_TEXT } from '../../../hub/src/tracking/look-shape.ts';
import type { TicketSaid } from '../../../hub/src/web/ticket-page.ts';
import type { Words } from '../../../hub/src/desk/summary-shape.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { MenuButton, WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { AgentMark, PageHeader, PersonFace, SystemFace } from '../kit/marks.tsx';
import { DraftActs } from '../kit/draft-reply.tsx';
import { useWords, WORDS_MAX, type NotePlace } from '../kit/note-box.tsx';
import { useActs } from '../lib/acts.tsx';
import { get, send, sendBytes } from '../lib/api.ts';
import { toWho } from '../../../hub/src/auth/address.ts';
import { customerHref } from '../../../hub/src/service-desk/customers/shape.ts';
import { useLateCrumb } from '../lib/late-crumb.ts';
import { nameOf } from '../lib/people.ts';
import { navigate } from '../lib/router.ts';
import { useWrite } from '../lib/write.ts';
import { ThingLink } from './catalog-link.tsx';
import { ProseBlock } from './desk-marks.tsx';
import { CustomerCard, useTicketCustomer } from './desk-customers.tsx';
import { StepsCard } from './play-steps.tsx';
import { Due, useMinute } from './service-desk.tsx';

type Ticket = ViewOf<'ticket'>;
/** What happens once the words are sent. */
type Next = 'write' | 'wait' | 'solved';

const DESK = '/desk';
/** How much of a long talk shows at once: how it began, and its last words. */
const SHOWN = 5;
/** The most files one reply takes, as the hub holds it. */
const FILES_MAX = 10;

/** When something was said: its minute today, and its day before that. */
const saidAt = (at: string, now: number): string => (dayOf(at) === dayOf(now) ? minuteText(at) : `${nearDay(dayOf(at), dayOf(now))}, ${minuteText(at)}`);
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

function Said({ s, who, now, at: place, from }: { readonly s: TicketSaid; readonly from?: string; readonly at: NotePlace; /** Whoever asked, by first name. */ readonly who: string; readonly now: number }) {
  const w = s.writer;
  const to = s.draft ? `a draft to ${who}` : s.sentBy ? `to ${who}, sent by ${s.sentBy}` : s.to === 'team' ? 'for the team' : s.to === 'public' ? `to ${who}` : undefined;
  const at = saidAt(s.at, now);
  return (
    <li className={s.mine ? 'tk-said mine' : s.to === 'team' ? 'tk-said team' : 'tk-said'}>
      <div className="tk-by">
        {w.shown ? <AgentMark a={w.shown} size="md" /> : w.by === 'person' ? <PersonFace who={toWho(w.who)} /> : <SystemFace name={w.name} />}
        <b>{nameOf(w.name)}</b>
        <span>{to || from ? `${to || from}, ${at}` : capital(at)}</span>
      </div>
      <ProseBlock p={s} className="tk-w" />
      {s.files.length ? (
        <p className="tk-files">
          {s.files.map((f) =>
            f.href ? (
              <a key={f.id} href={f.href}>
                {f.name}
              </a>
            ) : (
              <span key={f.id}>{f.name}</span>
            ),
          )}
        </p>
      ) : null}
      {s.draft ? <DraftActs at={place} id={s.id} d={s.draft} /> : null}
    </li>
  );
}

function Talk({ at, said, who, now, from }: { readonly at: NotePlace; readonly said: readonly TicketSaid[]; readonly who: string; readonly now: number; /** Whose customer asked, and how the ticket came. */ readonly from: string }) {
  const [whole, setWhole] = useState(false);
  const hidden = whole || said.length <= SHOWN + 1 ? 0 : said.length - SHOWN;
  const [first, ...rest] = said;
  return (
    <ol className="tk-talk" aria-label="What was said">
      <Said at={at} s={first!} who={who} now={now} from={from} />
      {hidden ? (
        <li>
          <button type="button" className="btn sm ghost" onClick={() => setWhole(true)}>
            Show the {hidden} between
          </button>
        </li>
      ) : null}
      {rest.slice(hidden).map((s) => (
        <Said key={s.id} at={at} s={s} who={who} now={now} />
      ))}
    </ol>
  );
}

const OTHER = 'other';

/** The time of a next step: the ones the hub offers, and one the person sets. */
function TimePick({ at, times, now, lead, onPick }: { readonly at: string; readonly times: readonly string[]; readonly now: number; readonly lead: string; readonly onPick: (at: string) => void }) {
  const [own, setOwn] = useState(false);
  const [late, setLate] = useState(false);
  const set = (day: string, time: string): void => {
    const wall = Date.parse(`${day}T${time}Z`);
    if (Number.isNaN(wall)) return;
    const to = +instantOf(wall);
    setLate(to <= Date.now());
    if (to > Date.now()) onPick(new Date(to).toISOString());
  };
  const [day, setDay] = useState(dayOf(at));
  const [time, setTime] = useState('09:00');
  // "until today at 2:30" says the day twice over: a wait for later today names its hour alone.
  const label = `${lead} ${timeAhead(Date.parse(at), now).replace(lead.endsWith(' until') ? /^today at / : /^$/, '')}`;
  return (
    <span className="tk-time">
      <MenuButton
        label={label}
        ariaLabel={`${lead}: pick the time`}
        align="left"
        current={label}
        items={[...times.map((t) => ({ label: capital(timeAhead(Date.parse(t), now)), value: t, checked: t === at })), { label: 'Another time', value: OTHER, checked: false }]}
        onPick={(v) => (v === OTHER ? setOwn(true) : (setOwn(false), setLate(false), onPick(v)))}
      />
      {own ? (
        <>
          <input className="field" type="date" aria-label="Day" min={dayOf(now)} value={day} onChange={(e) => (setDay(e.target.value), set(e.target.value, time))} />
          <input className="field" type="time" aria-label="Time" value={time} onChange={(e) => (setTime(e.target.value), set(day, e.target.value))} />
        </>
      ) : null}
      {late ? <small>That time has passed. Pick a later one.</small> : null}
    </span>
  );
}

interface Box {
  readonly to: 'public' | 'team';
  readonly next: Next | undefined;
  readonly set: (b: Partial<Pick<Box, 'to' | 'next'>>) => void;
}

const WHEN = /\{when\}/g;

/** The reply Sprout has for this ticket, once it is written; a desk where it cannot write one goes on without. */
function useDraft(m: Ticket): string | undefined {
  const url = `/api/v1/service-desk/draft?ticket=${encodeURIComponent(m.key)}`;
  const asked = useQuery({ queryKey: ['draft', m.key, m.at], queryFn: () => send<Words<string>>('POST', '/api/v1/service-desk/draft', { ticket: m.key }), enabled: m.draft !== undefined, retry: false, staleTime: Infinity });
  const ask = asked.data?.ask;
  const wrote = useQuery({ queryKey: ['draft', m.key, ask], queryFn: ({ signal }) => get<Words<string>>(`${url}&ask=${encodeURIComponent(ask!)}`, signal), enabled: ask !== undefined, retry: false, refetchInterval: (q) => (q.state.data?.ask && !q.state.error ? 1_000 : false) });
  return asked.data?.said ?? wrote.data?.said;
}

/** The box that answers, and what happens once it is sent. */
function Reply({ m, who, now, box }: { readonly m: Ticket; readonly who: string; readonly now: number; readonly box: Box }) {
  const w = useWrite();
  const { say } = useActs();
  const id = useId();
  const at: NotePlace = { port: 'item', api: m.api, as: 'asks' };
  const words = useWords(at, `note:${m.api}`);
  const [write, setWrite] = useState(m.write.usual);
  const [chase, setChase] = useState(m.chase.usual);
  const [files, setFiles] = useState<readonly File[]>([]);
  const [sending, setSending] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  // A file that went up is not sent again when the reply itself is refused.
  const up = useRef(new Map<File, string>());
  const off = sending || w.busy;
  const { to, next, set } = box;
  // A time that passed while the page stood open is the next one the hub offers.
  const ahead = (t: string, of: Ticket['write']): string => (Date.parse(t) > now ? t : (of.times.find((x) => Date.parse(x) > now) ?? of.usual));
  const [writes, chases] = [ahead(write, m.write), ahead(chase, m.chase)];

  const draft = useDraft(m);
  const filled = draft?.replace(WHEN, timeAhead(Date.parse(writes), now));
  // Sprout's words go in once, into an empty box, and follow the time their person picks until someone changes them.
  const put = useRef<string>(undefined);
  const mine = words.text !== '' && words.text !== put.current;
  useEffect(() => {
    if (!filled || to !== 'public' || mine || (put.current !== undefined && words.text === '') || filled === put.current) return;
    put.current = filled;
    words.set(filled);
  }, [filled, to, mine, words]);
  // Words nobody touched are Sprout's still, so they never wait in the box as the person's own.
  const left = useRef(words);
  left.current = words;
  useEffect(() => () => void (left.current.text !== '' && left.current.text === put.current && left.current.set('')), []);
  const from = !draft || to !== 'public' ? undefined : m.draft?.why === 'again' ? 'Sprout wrote this to ask again' : `Sprout wrote this from step ${m.draft?.step}`;

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (!words.text.trim()) return;
    if (next === 'solved' && files.length) return w.fail('Files go with a reply. Send them first, then mark it solved.');
    setSending(true);
    try {
      for (const f of files) {
        if (up.current.has(f)) continue;
        const a = await sendBytes<{ file?: string }>(`${m.api}/files?name=${encodeURIComponent(f.name)}`, f, f.type || undefined);
        if (a.file) up.current.set(f, a.file);
      }
      const text = await words.said();
      const ids = files.flatMap((f) => up.current.get(f) ?? []);
      const then = next === 'write' ? { what: 'write', at: writes } : next === 'wait' ? { what: 'wait', at: chases } : undefined;
      const told = next === 'solved' ? 'It is solved.' : next === 'write' ? `You write again ${timeAhead(Date.parse(writes), now)}.` : next === 'wait' ? `It comes back ${timeAhead(Date.parse(chases), now)} if ${who} says nothing.` : undefined;
      const landed = async (): Promise<void> => {
        words.set('');
        setFiles([]);
        say(`${to === 'public' ? 'Sent' : 'Noted for the team'}.${told ? ` ${told}` : ''}`);
        navigate(DESK);
      };
      if (next === 'solved') await w.run('POST', `${m.api}/move`, { to: m.solve, note: text, audience: to }, landed);
      else await w.run('POST', `${m.api}/notes`, { text, audience: to, ...(ids.length ? { files: ids } : {}), ...(then ? { then } : {}) }, landed);
    } catch (x) {
      w.fail(x instanceof Error ? x.message : 'The file did not go up. Try again.');
    } finally {
      setSending(false);
    }
  };

  const chip = (n: Next, label: string): ReactNode => (
    <button type="button" className="tk-chip" aria-pressed={next === n} onClick={() => set({ next: to === 'team' && next === n ? undefined : n })}>
      {label}
    </button>
  );
  const label = to === 'public' ? `Reply to ${who}` : 'Note for the team';
  return (
    <form className="tk-box" onSubmit={(e) => void submit(e)}>
      <div className="tk-to" role="group" aria-label="Who reads it">
        <button type="button" className="tk-chip" aria-pressed={to === 'public'} onClick={() => set({ to: 'public', next: next ?? 'write' })}>
          Reply to {who}
        </button>
        <button type="button" className="tk-chip" aria-pressed={to === 'team'} onClick={() => set({ to: 'team', next: undefined })}>
          Note for the team
        </button>
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            setFiles([...files, ...(e.currentTarget.files ?? [])].slice(0, FILES_MAX));
            e.currentTarget.value = '';
          }}
        />
        {from && words.text === filled ? <small className="tk-from">{from}</small> : null}
        {from && words.text !== filled ? (
          <button type="button" className="btn sm ghost tk-from" onClick={() => ((put.current = filled), words.set(filled!))}>
            Use what Sprout wrote
          </button>
        ) : null}
        <button type="button" className="btn sm ghost" disabled={off || files.length >= FILES_MAX} onClick={() => picker.current?.click()}>
          Add files
        </button>
      </div>
      {words.field({ id, label, placeholder: to === 'public' ? `Write to ${who}` : 'Write to the team', rows: 3, max: WORDS_MAX.item })}
      {files.length ? (
        <ul className="nt-files" aria-label="Files that go with it">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`}>
              {f.name}
              <button type="button" className="ib" aria-label={`Leave out ${f.name}`} disabled={off} onClick={() => setFiles(files.filter((x) => x !== f))}>
                <Icon name="close" size={12} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="tk-then">
        <span>Then</span>
        <div className="tk-next" role="group" aria-label="What happens next">
          {next === 'write' ? <TimePick at={writes} times={m.write.times} now={now} lead="I write again" onPick={setWrite} /> : chip('write', `I write again ${timeAhead(Date.parse(writes), now)}`)}
          {next === 'wait' ? <TimePick at={chases} times={m.chase.times} now={now} lead={`Wait for ${who} until`} onPick={setChase} /> : chip('wait', `Wait for ${who}`)}
          {m.solve ? chip('solved', 'Solved') : null}
        </div>
        <button className="btn primary" disabled={off || !words.text.trim()}>
          Send
        </button>
      </div>
      <WriteError text={w.error} />
    </form>
  );
}

/** Hands the ticket to someone else on the desk, or to another desk, with why. */
function HandOn({ m, onClose }: { readonly m: Ticket; readonly onClose: () => void }) {
  const w = useWrite();
  const { say } = useActs();
  const rest = m.people.filter((x) => !x.first);
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const to = String(f.get('to'));
    const name = m.people.find((x) => x.email === to)?.name ?? m.desks.find((d) => d.slug === to)?.name ?? to;
    void w.run('POST', '/api/v1/service-desk/hand', { ticket: m.key, to, why: String(f.get('why')).trim() }, () => {
      say(`${name} has it now.`);
      navigate(DESK);
    });
  };
  return (
    <form className="tk-hand" onSubmit={submit}>
      <label>
        Who takes it
        <select className="field" name="to" required defaultValue="" autoFocus>
          <option value="" disabled>
            Pick a person or a desk
          </option>
          {m.people.some((x) => x.first) ? (
            <optgroup label="When you are stuck">
              {m.people
                .filter((x) => x.first)
                .map((x) => (
                  <option key={x.email} value={x.email}>
                    {x.name}
                  </option>
                ))}
            </optgroup>
          ) : null}
          {rest.length ? (
            <optgroup label="On this desk">
              {rest.map((x) => (
                <option key={x.email} value={x.email}>
                  {x.name}
                </option>
              ))}
            </optgroup>
          ) : null}
          {m.desks.length ? (
            <optgroup label="Another desk">
              {m.desks.map((d) => (
                <option key={d.slug} value={d.slug}>
                  {d.name}
                </option>
              ))}
            </optgroup>
          ) : null}
        </select>
      </label>
      <label>
        Why
        <input className="field" name="why" required maxLength={2000} placeholder="What they need to know, in a line" />
      </label>
      <div className="tk-acts">
        <button className="btn sm primary" disabled={w.busy}>
          Hand it on
        </button>
        <button type="button" className="btn sm ghost" onClick={onClose}>
          Cancel
        </button>
      </div>
      <WriteError text={w.error} />
    </form>
  );
}

/** They answered nothing in writing, so someone calls. A call nobody answers is the desk's last try. */
function Called({ m, who }: { readonly m: Ticket; readonly who: string }) {
  const w = useWrite();
  const { say } = useActs();
  return (
    <p className="tk-acts">
      <button
        type="button"
        className="btn sm"
        disabled={w.busy}
        onClick={() =>
          void w.run('POST', '/api/v1/service-desk/called', { ticket: m.key }, () => {
            say(`Noted. It closes by itself if ${who} says nothing.`);
            navigate(DESK);
          })
        }
      >
        I called, no answer
      </button>
      <WriteError text={w.error} />
    </p>
  );
}

/** Marks the ticket High with the desk's own list of what makes one so beside it. */
function MakeHigh({ m, high, onClose }: { readonly m: Ticket; readonly high: NonNullable<Ticket['high']>; readonly onClose: () => void }) {
  const w = useWrite();
  const { say, refresh } = useActs();
  return (
    <div className="tk-hand" role="group" aria-label="Make it High">
      <div className="tk-high">
        <b>{high.on ? 'It is High now. Is it still one of these?' : 'A ticket is High on this desk when'}</b>
        <ul>
          {high.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </div>
      <div className="tk-acts">
        <button
          type="button"
          className="btn sm primary"
          disabled={w.busy}
          onClick={() =>
            void w.run('PUT', '/api/v1/items', { item: m.key, labels: { priority: high.to } }, async () => {
              say(high.on ? 'It is no longer High.' : 'It is High now.');
              onClose();
              await refresh();
            })
          }
        >
          {high.on ? 'No, take High off' : 'Yes, make it High'}
        </button>
        <button type="button" className="btn sm ghost" onClick={onClose}>
          Cancel
        </button>
      </div>
      <WriteError text={w.error} />
    </div>
  );
}

export function TicketView({ view: m }: { readonly view: Ticket }) {
  const now = useMinute(m.at);
  const [to, setTo] = useState<Box['to']>('public');
  const [next, setNext] = useState<Next | undefined>('write');
  const [panel, setPanel] = useState<'hand' | 'high'>();
  const handing = panel === 'hand';
  const box = useRef<HTMLDivElement>(null);
  const who = m.row.who ? nameOf(m.row.who).split(' ')[0]! : 'the one who asked';
  const customer = useTicketCustomer(m.key);
  // The customer has a card of their own, so the thing they are is not named twice.
  const about = m.about.filter((t) => !customer || t.href !== customerHref(customer.key));
  useLateCrumb(customer?.name, customer ? customerHref(customer.key) : undefined);
  const set = (b: Partial<Pick<Box, 'to' | 'next'>>): void => {
    if (b.to) setTo(b.to);
    if ('next' in b) setNext(b.next);
  };
  const solved = (): void => {
    set({ to: 'public', next: 'solved' });
    box.current?.querySelector('textarea')?.focus();
  };
  return (
    <div className="ticket">
      <PageHeader
        title={m.title}
        mode={
          <span className="tk-pills">
            {m.row.priority ? <span className="qd-due bad">{m.row.priority}</span> : null}
            <Due r={m.row} dayHours={m.dayHours} now={now} />
            {m.row.mine ? null : <span className="qd-due plain">{m.row.owner ? `${nameOf(m.row.owner)} has it` : 'Nobody has it'}</span>}
          </span>
        }
        actions={
          <>
            {m.people.length || m.desks.length ? (
              <button type="button" className="btn" aria-expanded={handing} onClick={() => setPanel(handing ? undefined : 'hand')}>
                Hand it on
              </button>
            ) : null}
            {m.solve ? (
              <button type="button" className="btn" onClick={solved}>
                Solved
              </button>
            ) : null}
            <MenuButton label="More" ariaLabel="More about this ticket" align="right" className="btn tk-more" current={<Icon name="more" size={16} />} items={[...(m.high ? [{ label: m.high.on ? 'Take High off' : 'Make it High', value: 'high' }] : []), { label: 'Everything about this ticket', href: m.all }]} onPick={() => setPanel('high')} />
          </>
        }
      />
      {handing ? <HandOn m={m} onClose={() => setPanel(undefined)} /> : null}
      {panel === 'high' && m.high ? <MakeHigh m={m} high={m.high} onClose={() => setPanel(undefined)} /> : null}
      <div className="tk-cols">
        <div className="tk-main">
          <Talk at={{ port: 'item', api: m.api, as: 'asks' }} said={m.said} who={who} now={now} from={[customer?.name, m.byMail ? 'by mail' : ''].filter(Boolean).join(', ')} />
          <div ref={box}>
            <Reply m={m} who={who} now={now} box={{ to, next, set }} />
          </div>
        </div>
        <aside className="tk-side">
          {m.asks.length ? (
            <section className="tk-card">
              <h2>This asks you</h2>
              {m.asks.map((q) => (
                <p key={q}>
                  <a href={m.all}>{q}</a>
                </p>
              ))}
            </section>
          ) : null}
          {about.length ? (
            <section className="tk-card">
              <h2>This is about</h2>
              {about.map((t) => (
                <p key={t.href}>
                  <ThingLink href={t.href} text={t.key} />
                </p>
              ))}
            </section>
          ) : null}
          {m.play ? <StepsCard m={m.play} ticket={m.key} now={now} /> : null}
          {m.row.look ? (
            <section className="tk-card">
              <h2>{LOOK_TEXT}</h2>
              <p>
                <span>{blankSays(m.row.look)}: the request did not say.</span>
                <a href={m.all}>Fill it in</a>
              </p>
            </section>
          ) : null}
          <section className="tk-card">
            <h2>If {who} goes quiet</h2>
            <p>{m.chase.says}</p>
            {m.chase.call ? <Called m={m} who={who} /> : null}
          </section>
          {customer ? (
            <CustomerCard c={customer} who={who} answers={to === 'public'} />
          ) : m.others.length ? (
            <section className="tk-card">
              <h2>{who} also asked</h2>
              {m.others.map((o) => (
                <p key={o.id}>
                  <a href={o.href}>{o.title}</a>
                  <span>{o.says}</span>
                </p>
              ))}
            </section>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
