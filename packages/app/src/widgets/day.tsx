/**
 * The day widget (VAN-5056, VAN-5057 point 2). At its large size, on a wide
 * screen, it is the stage across the top of Today: what is on now and next,
 * what came since the person last looked, and the ribbon with Calendar,
 * Comms, Work, Made for you, and Agents on an elastic axis, each lane
 * filtered by the person's own picks; its header is the ribbon's strip,
 * one line with what is on now and what came since. At its small
 * size, and at its large size on a phone, it is an instrument: how many
 * conversations, a strip of the working hours, and the meeting just
 * ended. The full day is a press away at either size. The hub's own rows
 * draw first; the whole day follows once the person's tools answer, and
 * it is read again each minute while the page is open, so a transcript
 * shows soon after Teams posts it.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Activity } from '../../../hub/src/day/activity.ts';
import type { DayModel } from '../../../hub/src/day/model.ts';
import type { DayLanes, LaneName } from '../../../hub/src/day/lanes.ts';
import type { DayGap } from '../../../hub/src/day/read.ts';
import type { WidgetSize } from '../../../hub/src/widgets/kinds.ts';
import { get, send } from '../lib/api.ts';
import { Icon } from '../kit/icon.tsx';
import { WORK_FROM, WORK_TO, activityOf, hourWord, isTalk, minutesIn } from '../views/day-plot.ts';
import { FullDay } from '../views/day-full.tsx';
import { hearPerson } from '../lib/person-stream.ts';
import { foldPulse, type DayPulse } from '../../../hub/src/day/pulse-model.ts';
import { Ribbon } from '../views/day-ribbon.tsx';
import { KIND, Reader, TalkActs, TalkState, plural, spanOf, talkName } from '../views/day-bits.tsx';
import { Head } from './frame.tsx';
import { Alert, type AlertTone } from '../kit/alert.tsx';

/** How often today is read again while the page is open: a transcript posts within minutes of a meeting's end. */
const AGAIN_MS = 60_000;

const dayUrl = (day: string | undefined, own: boolean): string => `/api/v1/day?${new URLSearchParams({ ...(day ? { day } : {}), sources: own ? 'own' : 'all' })}`;

const GAP_SAYS: Readonly<Record<DayGap['gap'], string>> = {
  'sign-in': 'Sign in for your tools to see your mail, meetings, and calls here.',
  off: 'Your mail, meetings, and calls show here once an admin switches on a personal template with Microsoft 365 tools in Sprout’s tools.',
  unreached: 'Your mail, meetings, and calls show here once a tool switched on for you reads Microsoft 365. None does yet.',
  waiting: 'Your mail, meetings, and calls are paused: a new version of your tools waits for an admin to turn it on. They come back here once they do.',
  failed: 'Your mail, meetings, and calls could not be read just now. Today tries again each minute.',
};

/** The kinds a live source fills: while the tools are read, the page says so only when the day draws one of them. */
const LIVE: readonly Activity['kind'][] = ['mail-in', 'mail-out', 'said-in', 'said-out', 'meeting', 'call', 'entry'];

/** Teams' own sources: what they cannot read is told in the Comms filter, beside the pick it greys, never at the top of the day. */
const QUIET: readonly string[] = ['teams', 'channels'];

/** How each gap is told: a sign-in is the person's own act, so it stands out and stays until done. */
const GAP_TONE: Readonly<Record<DayGap['gap'], AlertTone>> = { 'sign-in': 'warn', off: 'info', unreached: 'info', waiting: 'info', failed: 'warn' };

/** Each source the day cannot see, as one alert at the top of the day (VAN-5067 point 3). */
function Gaps({ gaps, own, sees, empty }: { readonly gaps: readonly DayGap[]; readonly own: boolean; readonly sees: DayModel['sees']; readonly empty: boolean }) {
  if (own) return sees.some((k) => LIVE.includes(k)) ? <p className="td-note">Reading your mail, meetings, and calls…</p> : null;
  return (
    <>
      {gaps.filter((g) => !QUIET.includes(g.source)).map((g) =>
        g.gap === 'sign-in' && g.signIn ? (
          <Alert
            key={g.source}
            tone="warn"
            icon="lock"
            closable={false}
            act={
              <a className="btn primary sm" href={g.signIn}>
                Sign in
              </a>
            }
          >
            {empty ? (
              <>
                <b>Your day is empty until you sign in.</b> It fills with your mail, meetings, and calls.
              </>
            ) : (
              <b>Your mail, meetings, and calls are missing until you sign in.</b>
            )}
          </Alert>
        ) : (
          <Alert key={g.source} tone={GAP_TONE[g.gap]}>
            {GAP_SAYS[g.gap]}
          </Alert>
        ),
      )}
    </>
  );
}

/** The meeting that just ended, with its transcript: the first thing a person looks for after one. */
function JustEnded({ a, m, read }: { readonly a: Activity; readonly m: DayModel; readonly read: (a: Activity) => void }) {
  return (
    <div className={`dd-just dk-${a.kind}`}>
      <Icon name={KIND[a.kind].icon} size={16} />
      <p>
        <span className="dd-jk">Just ended</span>
        <b>{talkName(a)}</b>
        <span className="dd-jw">{spanOf(m.zone)(a.at, a.end ?? a.at)}</span>
        <TalkState a={a} just={false} now={undefined} />
      </p>
      <TalkActs a={a} read={read} now={undefined} small />
    </div>
  );
}

/** Where a minute sits on a strip from one minute to another, as a share of it. */
const pctIn = (from: number, to: number) => (m: number): string => `${(((Math.min(to, Math.max(from, m)) - from) / (to - from)) * 100).toFixed(3)}%`;

/** The working hours as one small strip: each conversation at its length, each close a tick, and now. */
function Strip({ m, now }: { readonly m: DayModel; readonly now: string | undefined }) {
  const min = minutesIn(m.day, m.zone);
  const acts = activityOf(m.fold.chapters);
  const talks = acts.filter(isTalk);
  const closes = acts.filter((a) => a.kind === 'closed');
  const at = now ? min(now) : undefined;
  // The working hours, widened to the hour of anything the day holds outside them, and of now.
  const ends = [...acts.flatMap((a) => [min(a.at), min(a.end ?? a.at)]), ...(at !== undefined ? [at] : [])];
  const from = Math.max(0, Math.min(WORK_FROM, ...ends.map((m) => Math.floor(m / 60) * 60)));
  const to = Math.min(24 * 60, Math.max(WORK_TO, ...ends.map((m) => Math.ceil(m / 60) * 60)));
  const pctOf = pctIn(from, to);
  const marks = [from, Math.round((from + to) / 120) * 60, to];
  return (
    <div className="dw-strip" role="img" aria-label={`${plural(talks.length, 'conversation')} and ${closes.length} closed between ${hourWord(from / 60)} and ${hourWord(to / 60)}`}>
      <div className="dw-track">
        {talks.map((a) => (
          <i key={a.id} className={`dw-talk dk-${a.kind}`} style={{ left: pctOf(min(a.at)), width: `calc(${pctOf(min(a.end ?? a.at))} - ${pctOf(min(a.at))})` }} />
        ))}
        {closes.map((a) => (
          <i key={a.id} className="dw-close dk-closed" style={{ left: pctOf(min(a.at)) }} />
        ))}
        {at !== undefined ? <i className="dw-now" style={{ left: pctOf(at) }} /> : null}
      </div>
      <div className="dw-hours" aria-hidden="true">
        {marks.map((h) => (
          <span key={h}>{hourWord(h / 60)}</span>
        ))}
      </div>
    </div>
  );
}

/** What the day says in the small: its numbers, the strip, and the meeting just ended. */
function Summary({ m, now, just, read }: { readonly m: DayModel; readonly now: string | undefined; readonly just: Activity | undefined; readonly read: (a: Activity) => void }) {
  const c = m.fold.counts;
  const line = [c.in ? `${c.in} mail in` : '', c.saidIn ? plural(c.saidIn, 'chat') : '', c.closed ? `${c.closed} closed` : '', c.asked ? `${plural(c.asked, 'ask')} ${c.asked === 1 ? 'waits' : 'wait'}` : ''].filter(Boolean).join(', ');
  return (
    <>
      <div className="wg-v">
        <span className="wg-n">{c.talks}</span>
        <span className="wg-sum">{`${c.talks === 1 ? 'conversation' : 'conversations'}${line ? `, ${line}` : ''}${m.today ? ' today' : ` ${m.label}`}.`}</span>
      </div>
      <Strip m={m} now={now} />
      {just ? <JustEnded a={just} m={m} read={read} /> : null}
    </>
  );
}

/** The day at a size: the stage, or the instrument; the reader and the full day open from either. */
export function DayWidget({ size }: { readonly size: WidgetSize }) {
  const [day, setDay] = useState<string | undefined>();
  const [reading, setReading] = useState<Activity | undefined>();
  const [full, setFull] = useState(false);
  const qc = useQueryClient();
  // A lane's pick shows on its button at once, is kept for the person, and the day is read again through it.
  const pick = (lanes: DayLanes): void => {
    qc.setQueriesData<DayModel>({ queryKey: ['day'] }, (d) => (d ? { ...d, lanes } : d));
    send('PUT', '/api/v1/me/prefs', { 'day.lanes': lanes }).finally(() => void qc.invalidateQueries({ queryKey: ['day'] }));
  };
  // A lane folds and opens at once, and is kept for the person; the day holds the same things, so nothing is read again.
  const fold = (slim: readonly LaneName[]): void => {
    qc.setQueriesData<DayModel>({ queryKey: ['day'] }, (d) => (d ? { ...d, slim } : d));
    send('PUT', '/api/v1/me/prefs', { 'day.slim': slim }).catch(() => void qc.invalidateQueries({ queryKey: ['day'] }));
  };
  const own = useQuery({ queryKey: ['day', day ?? 'today', 'own'], queryFn: ({ signal }) => get<DayModel>(dayUrl(day, true), signal), staleTime: 30_000, retry: false });
  const all = useQuery({ queryKey: ['day', day ?? 'today', 'all'], queryFn: ({ signal }) => get<DayModel>(dayUrl(day, false), signal), staleTime: 30_000, retry: false, refetchInterval: (q) => (q.state.data?.today ? AGAIN_MS : false), refetchOnWindowFocus: true });
  // Where the person was last away: told once per minute the page is open, so a reload never counts as a look.
  const look = useQuery({ queryKey: ['day-look'], queryFn: () => send<{ since: string | null }>('POST', '/api/v1/day/look'), staleTime: Infinity, refetchInterval: AGAIN_MS, refetchIntervalInBackground: false, retry: false });
  // Today's Agents lane grows as the agents work: each pulse on the reader's stream folds into the day read last (VANW-1378).
  const [live, setLive] = useState<DayPulse | undefined>();
  const read = all.data ?? own.data;
  const today = read?.today === true;
  useEffect(() => {
    setLive(undefined);
    if (!today) return;
    return hearPerson('pulse', (data) => setLive((was) => foldPulse(was, JSON.parse(data) as DayPulse)));
  }, [today, read?.day]);
  const m = read && live ? { ...read, pulse: foldPulse(read.pulse, live) } : read;
  const now = m?.today ? new Date().toISOString() : undefined;
  const c = m?.fold.counts;
  const hint = c ? [m && !m.today ? m.label : '', c.talks ? plural(c.talks, 'conversation') : '', c.in ? `${c.in} in` : '', c.out ? `${c.out} sent` : '', c.closed ? `${c.closed} closed` : ''].filter(Boolean).join(', ') : '';
  const just = m?.today && m.fold.justEnded ? activityOf(m.fold.chapters).find((a) => a.id === m.fold.justEnded) : undefined;
  const wide = size === 'l';
  const tools = (
    <span className="td-arrows">
      <button type="button" className="dd-open" disabled={!m} onClick={() => setFull(true)}>
        <Icon name="expand" size={13} />
        Full day
      </button>
      <button type="button" className="td-arrow" aria-label="The day before" disabled={!m} onClick={() => m && setDay(m.prev)}>
        <Icon name="left" size={14} />
      </button>
      <button type="button" className="td-arrow" aria-label="The day after" disabled={!m?.next} onClick={() => m?.next && setDay(m.next)}>
        <Icon name="right" size={14} />
      </button>
    </span>
  );
  /** The widget's header; on the stage it is the ribbon's strip, with now, since, and the key between its name and its controls. */
  const head = (between?: ReactNode, key?: ReactNode) => (
    <Head kind="day" size={size} icon="clock" hint={wide ? hint : m && !m.today ? m.label : undefined} between={between}>
      {key}
      {tools}
    </Head>
  );
  return (
    <section className={`wg wg-day wg-${size}${wide ? '' : ' wg-ins'}`} id="day" aria-label="Your day">
      {wide && m ? <div className="dw-head">{head()}</div> : head()}
      {m ? (
        <>
          <Gaps gaps={m.gaps} own={!all.data && !all.isError} sees={m.sees} empty={!m.fold.chapters.length && !m.fold.beside.length} />
          {wide ? (
            <div className="dw-wide">
              <Ribbon m={m} now={now} since={m.today ? look.data?.since ?? undefined : undefined} read={setReading} pick={pick} fold={fold} strip={head} />
            </div>
          ) : null}
          <div className={wide ? 'dw-narrow' : 'dw-small'}>
            <Summary m={m} now={now} just={just} read={setReading} />
          </div>
          {m.fold.chapters.length || m.fold.beside.length || m.gaps.some((g) => g.gap === 'sign-in') ? null : <p className="td-note">{m.today ? 'Nothing yet today.' : 'Nothing that day.'}</p>}
          <FullDay m={m} now={now} open={full} close={() => setFull(false)} read={setReading} step={setDay} />
        </>
      ) : own.isError ? (
        <p className="td-note">{(own.error as Error).message}</p>
      ) : (
        <p className="td-note">Reading your day…</p>
      )}
      <Reader a={reading} close={() => setReading(undefined)} />
    </section>
  );
}
