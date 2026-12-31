/**
 * What Your day's ribbon and full day share (VAN-5056): each kind's word,
 * icon, and color, clocks in the hub's zone, a conversation's state and its
 * transcript's acts, the rows a mark opens, and the transcript reader.
 */
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Activity } from '../../../hub/src/day/activity.ts';
import type { Transcript } from '../../../hub/src/day/transcript.ts';
import { get } from '../lib/api.ts';
import { hubFetch } from '../lib/door.ts';
import { Icon, type IconName } from '../kit/icon.tsx';
import { KeyChip, PersonFace } from '../kit/marks.tsx';
import { toWho } from '../../../hub/src/auth/address.ts';
import { reachedText, type PhoneCall } from '../../../hub/src/day/phone.ts';

export type Kind = Activity['kind'];

/** Each kind: its word, the word for many, and its icon. Its color is `dk-<kind>` (look-day.ts). */
export const KIND: Readonly<Record<Kind, { readonly word: string; readonly many: string; readonly icon: IconName }>> = {
  meeting: { word: 'Meeting', many: 'meetings', icon: 'video' },
  call: { word: 'Teams call', many: 'calls', icon: 'phone' },
  entry: { word: 'Calendar entry', many: 'entries', icon: 'calendar' },
  made: { word: 'Made for you', many: 'made', icon: 'bulb' },
  'mail-in': { word: 'Mail in', many: 'came in', icon: 'inbox' },
  'mail-out': { word: 'Sent', many: 'sent', icon: 'send' },
  'said-in': { word: 'Teams message', many: 'chats', icon: 'chat' },
  'said-out': { word: 'You wrote', many: 'written', icon: 'send' },
  closed: { word: 'Closed', many: 'closed', icon: 'check' },
  asked: { word: 'Asked of you', many: 'asks', icon: 'inbox' },
  run: { word: 'Agent run', many: 'runs', icon: 'bee' },
  phone: { word: 'Queue call', many: 'calls', icon: 'phone' },
};

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** A clock in the hub's zone: 9:05, with AM or PM when `ampm`. */
export function clockOf(zone: string, ampm = false): (at: string) => string {
  const f = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: zone });
  return (at) => (ampm ? f.format(new Date(at)).replace(/\s/g, ' ') : f.format(new Date(at)).replace(/\s?[AP]M$/, ''));
}

/** A stretch of time in the hub's zone, its half of the day said once at the end, or at both ends when it crosses noon: 9:00 to 9:30 AM, 11:30 AM to 12:10 PM. */
export function spanOf(zone: string): (from: string, to: string) => string {
  const f = clockOf(zone, true);
  return (from, to) => {
    const [a, b] = [f(from), f(to)];
    if (a === b) return a;
    return a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)} to ${b}` : `${a} to ${b}`;
  };
}

/** A count of minutes as a length: 45 min, 1 h, 2 h 5 min. */
export function minutesWord(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
}

/** A wait of minutes: as a length up to two days, then in whole days. */
export const waitWord = (minutes: number): string => (minutes < 48 * 60 ? minutesWord(minutes) : `${Math.floor(minutes / 1440)} days`);

/** The length between two instants: 45 min, 1 h, 2 h 5 min. */
export const lengthOf = (from: string, to: string): string => minutesWord((Date.parse(to) - Date.parse(from)) / 60_000);

/** Who was there, as words: 5 people, or with the one other person. */
export function peopleOf(a: Activity): string {
  const n = a.people ?? a.who.length;
  return n > 2 ? `${n} people` : a.who[0] ? `with ${a.who[0]}` : '';
}

/** The app a meeting is joined on, as a person says it. */
export const APP: Readonly<Record<NonNullable<Activity['joins']>, string>> = { teams: 'Teams', zoom: 'Zoom', meet: 'Google Meet', webex: 'Webex', link: 'Online' };
/** How a calendar entry shows the person's time, as Outlook says it. */
export const SHOW: Readonly<Record<NonNullable<Activity['show']>, string>> = { free: 'Free', tentative: 'Tentative', busy: 'Busy', oof: 'Out of office', elsewhere: 'Working elsewhere' };
/** What was made for the person: its word, the word for many, and its icon. */
export const MADE: Readonly<Record<NonNullable<Activity['made']>, { readonly word: string; readonly many: string; readonly icon: IconName }>> = {
  journal: { word: 'Journal', many: 'journal entries', icon: 'book' },
  delivery: { word: 'Delivered', many: 'deliveries', icon: 'page' },
  showcase: { word: 'Showcase', many: 'showcases', icon: 'star' },
};

/** How many things a run of what was made holds: each time the journal was written counts. */
export const madeCount = (items: readonly Activity[]): number => items.reduce((n, a) => n + (a.times ?? 1), 0);

/** What a calendar mark is: a Teams meeting, a Zoom meeting, an in-person meeting, or a plain entry. */
export function calWord(a: Activity): string {
  if (a.kind === 'entry') return a.allDay ? 'All-day entry' : 'Calendar entry';
  if (a.kind === 'call') return KIND.call.word;
  return a.joins && a.joins !== 'link' ? `${APP[a.joins]} meeting` : a.joins === 'link' ? 'Online meeting' : 'Meeting';
}

/** How soon before its start a meeting offers Join, in minutes. */
export const JOIN_EARLY_MIN = 15;

/** A conversation's name: a meeting's title, or who a call was with. */
export const talkName = (a: Activity): string => (a.kind === 'call' ? `Call ${a.dir === 'out' ? 'to' : 'from'} ${a.title}` : a.title);

/** One line that says what a mark is, for its tooltip and its label. */
export function sayOne(a: Activity): string {
  if (a.kind === 'mail-in') return `${a.who[0] ?? 'Someone'}: ${a.title}`;
  if (a.kind === 'mail-out') return `To ${a.who.join(', ') || 'nobody named'}: ${a.title}`;
  if (a.kind === 'closed') return `${a.key ? `${a.key} ` : ''}${a.title}`;
  if (a.kind === 'said-in') return `${a.who[0] ?? 'Someone'} ${a.channel ? `in # ${a.title}` : 'in Teams'}`;
  if (a.kind === 'said-out') return a.channel ? `You in # ${a.title}` : `You to ${a.who.join(', ') || a.title}`;
  return talkName(a);
}

/** Fetches a transcript as its file and hands it to the browser to keep. */
export async function downloadTranscript(a: Activity): Promise<void> {
  const r = await hubFetch(`/api/v1/day/transcript/download?${new URLSearchParams({ ref: a.transcriptRef ?? '', name: a.title })}`);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}) as { error?: string })).error ?? 'The transcript did not download.');
  const name = /filename\*=UTF-8''([^;]+)/.exec(r.headers.get('content-disposition') ?? '')?.[1];
  const url = URL.createObjectURL(await r.blob());
  const link = Object.assign(document.createElement('a'), { href: url, download: name ? decodeURIComponent(name) : 'transcript.txt' });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Where a conversation stands against now: on now, still to come, or ended. */
export function whenOf(a: Activity, now: string | undefined): 'on' | 'later' | 'done' {
  if (!now) return 'done';
  if (Date.parse(a.at) > Date.parse(now)) return 'later';
  return Date.parse(a.end ?? a.at) > Date.parse(now) ? 'on' : 'done';
}

/** A conversation's state as chips: just ended, on now, to come, and its transcript's. */
export function TalkState({ a, just, now }: { readonly a: Activity; readonly just: boolean; readonly now: string | undefined }) {
  const when = whenOf(a, now);
  return (
    <>
      {just ? <span className="dd-chip just">Just ended</span> : null}
      {when === 'on' ? <span className="dd-chip just">On now</span> : null}
      {when === 'later' ? <span className="dd-chip">To come</span> : null}
      {when === 'done' && a.transcript === 'waiting' ? (
        <span className="dd-chip" title="Today checks each minute">
          Transcript not posted yet
        </span>
      ) : null}
      {when === 'done' && a.transcript === 'none' ? <span className="dd-chip quiet">Not recorded</span> : null}
    </>
  );
}

/** Downloads a transcript as a file, and says why when it cannot. */
export function DownloadButton({ a, small = false }: { readonly a: Activity; readonly small?: boolean }) {
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(false);
  const take = (): void => {
    setBusy(true);
    setSaid('');
    downloadTranscript(a)
      .catch((e: Error) => setSaid(e.message))
      .finally(() => setBusy(false));
  };
  return (
    <>
      <button type="button" className={`btn${small ? ' sm' : ''}`} disabled={busy} onClick={take}>
        <Icon name="download" size={13} />
        Download
      </button>
      {said ? (
        <span className="dd-said" role="status">
          {said}
        </span>
      ) : null}
    </>
  );
}

/** Where a meeting lives: Join while it is on or about to start, its meeting app once it ended, and the calendar entry. */
export function MeetingLinks({ a, now, small = false }: { readonly a: Activity; readonly now: string | undefined; readonly small?: boolean }) {
  const sm = small ? ' sm' : '';
  const soon = !!now && Date.parse(a.at) - Date.parse(now) <= JOIN_EARLY_MIN * 60_000 && Date.parse(a.end ?? a.at) > Date.parse(now);
  const out = { target: '_blank', rel: 'noreferrer' } as const;
  // A call lives in its chat, which `href` names; a meeting's `href` is its calendar entry.
  if (a.kind === 'call') return a.href ? <a className={`btn${sm}`} href={a.href} {...out}><Icon name="open" size={13} />Open in Teams</a> : null;
  return (
    <>
      {a.join && soon ? <a className={`btn primary${sm}`} href={a.join} {...out}><Icon name="video" size={13} />Join {a.joins && a.joins !== 'link' ? APP[a.joins] : 'meeting'}</a> : null}
      {a.join && !soon && a.joins && a.joins !== 'link' ? <a className={`btn${sm}`} href={a.join} {...out}><Icon name="open" size={13} />Open in {APP[a.joins]}</a> : null}
      {a.href ? <a className={`btn${sm}`} href={a.href} {...out}><Icon name="calendar" size={13} />Open in Outlook</a> : null}
    </>
  );
}

/** A ready transcript's acts, and where the meeting lives. */
export function TalkActs({ a, read, now, small = false }: { readonly a: Activity; readonly read: (a: Activity) => void; readonly now: string | undefined; readonly small?: boolean }) {
  const ready = a.transcript === 'ready' && !!a.transcriptRef;
  if (!ready && !a.href && !a.join) return null;
  return (
    <span className="dd-acts">
      {ready ? (
        <>
          <button type="button" className={`btn primary${small ? ' sm' : ''}`} onClick={() => read(a)}>
            <Icon name="quote" size={13} />
            Read transcript
          </button>
          <DownloadButton a={a} small={small} />
        </>
      ) : null}
      <MeetingLinks a={a} now={now} small={small} />
    </span>
  );
}

/** Who was there: up to five faces, then their names, and how many more. */
export function People({ a }: { readonly a: Activity }) {
  const n = a.people ?? a.who.length;
  if (!a.who.length) return null;
  const named = a.who.slice(0, 3).join(', ');
  return (
    <div className="dd-ppl">
      <span className="dd-faces">
        {a.who.slice(0, 5).map((w) => (
          <PersonFace key={w} who={toWho(w)} />
        ))}
      </span>
      <span>
        {named}
        {n > 3 ? ` and ${n - Math.min(3, a.who.length)} more` : ''}
      </span>
    </div>
  );
}

/** How a call to a queue went, in a few words: who took it and for how long, or what became of a missed one. */
function callWord(p: PhoneCall): string {
  if (p.how !== 'missed') return `${p.how === 'took' ? 'You' : (p.by ?? 'A teammate')} took it${p.minutes ? `, ${p.minutes} min` : ''}`;
  return ['Missed', p.rang ? '' : 'rang no one', p.voicemail ? 'left a voicemail' : '', p.reached ? reachedText(p.reached) : p.owed ? 'still owed a call' : ''].filter(Boolean).join(', ');
}

/** One row a mark or a count opens: its time, its kind, and where it lives. */
export function ItemRow({ a, clock, open }: { readonly a: Activity; readonly clock: (at: string) => string; readonly open?: () => void }) {
  const out = a.href && !a.href.startsWith('/');
  const title = a.kind === 'closed' || a.kind === 'meeting' || a.kind === 'call' ? talkName(a) : a.title;
  return (
    <li className={`dd-row dk-${a.kind}`}>
      <span className="dd-rt">{clock(a.at)}</span>
      <Icon name={KIND[a.kind].icon} size={14} />
      <span className="dd-rl">
        {(a.kind === 'closed' || a.kind === 'asked' || (a.kind === 'run' && !a.job)) && a.key ? <KeyChip k={a.key} {...(a.href ? { href: a.href } : {})} /> : null}{' '}
        {open ? (
          <button type="button" className="dd-ro" onClick={open}>
            {title}
          </button>
        ) : a.href ? (
          <a href={a.href} {...(out ? { target: '_blank', rel: 'noreferrer' } : {})}>
            {title}
          </a>
        ) : (
          title
        )}
        {a.kind === 'mail-in' ? <small>From {a.who[0] ?? 'someone'}</small> : null}
        {a.kind === 'mail-out' ? <small>To {a.who.join(', ') || 'nobody named'}</small> : null}
        {a.kind === 'said-in' ? <small>{a.channel ? `${a.who[0] ?? 'Someone'} in # ${a.channel}` : `From ${a.who[0] ?? 'someone'}`}</small> : null}
        {a.kind === 'said-out' ? <small>{a.channel ? `You in # ${a.channel}` : `To ${a.who.join(', ') || 'the chat'}`}</small> : null}
        {a.kind === 'closed' && a.byAgent ? <small>By your agent</small> : null}
        {a.kind === 'made' && (a.missed || a.by) ? <small>{a.missed ?? `By ${a.by}`}</small> : null}
        {a.phone ? <small>{callWord(a.phone)}</small> : null}
      </span>
    </li>
  );
}

/** The transcript reader: who spoke and when, read live as the person, with Download and the meeting in Teams beside it. */
export function Reader({ a, close }: { readonly a: Activity | undefined; readonly close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const q = useQuery({ queryKey: ['day-transcript', a?.transcriptRef], queryFn: ({ signal }) => get<Transcript>(`/api/v1/day/transcript?ref=${encodeURIComponent(a!.transcriptRef!)}`, signal), enabled: !!a?.transcriptRef, staleTime: 5 * 60_000, retry: false });
  useEffect(() => {
    const d = ref.current;
    if (a && d && !d.open) d.showModal?.();
    if (!a && d?.open) d.close();
  }, [a]);
  return (
    <dialog className="td-reader" ref={ref} aria-label={a ? `Transcript of ${a.title}` : 'Transcript'} onClose={close} onClick={(e) => e.target === ref.current && close()}>
      {a ? (
        <div className="td-rd">
          <header className="td-rh">
            <div>
              <p className="td-rk">Transcript</p>
              <h3>{a.title}</h3>
            </div>
            <span className="dd-acts">
              <DownloadButton a={a} small />
              <MeetingLinks a={a} now={undefined} small />
            </span>
            <button type="button" className="td-x" aria-label="Close" onClick={close}>
              <Icon name="close" size={14} />
            </button>
          </header>
          <div className="td-rb">
            {q.isPending ? <p className="td-note">Reading the transcript…</p> : null}
            {q.isError ? <p className="td-note">{(q.error as Error).message}</p> : null}
            {q.data ? (
              <ol className="td-lines">
                {q.data.lines.map((l, i) => (
                  <li key={i}>
                    <span className="td-lt">{l.at}</span>
                    <span>
                      <b>{l.who || 'Someone'}</b>
                      {l.text}
                    </span>
                  </li>
                ))}
              </ol>
            ) : null}
            {q.data?.cut ? <p className="td-note">The transcript is longer than the hub passes on. Open it in Teams for the rest.</p> : null}
          </div>
        </div>
      ) : null}
    </dialog>
  );
}
