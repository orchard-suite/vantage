/**
 * Today's "Your day" (VAN-5056): first on Today by default, a strip short
 * enough to sit above the asks. Its heading names the day and its counts;
 * the meeting that just ended sits under it with its transcript to read or
 * download, the job a person most often comes for. Then the ribbon, and the
 * full day a press away. The hub's own rows draw first; the whole day
 * follows once the person's tools answer, and it is read again each minute
 * while the page is open, so a transcript shows soon after Teams posts it.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Activity } from '../../../hub/src/day/activity.ts';
import type { DayModel } from '../../../hub/src/day/model.ts';
import type { DayGap } from '../../../hub/src/day/read.ts';
import { SECTION_WORD } from '../../../hub/src/prefs/today.ts';
import { get } from '../lib/api.ts';
import { Icon } from '../kit/icon.tsx';
import { activityOf } from './day-plot.ts';
import { FullDay } from './day-full.tsx';
import { Ribbon } from './day-ribbon.tsx';
import { KIND, Reader, TalkActs, TalkState, plural, spanOf, talkName } from './day-bits.tsx';

/** How often today is read again while the page is open: a transcript posts within minutes of a meeting's end. */
const AGAIN_MS = 60_000;

const dayUrl = (day: string | undefined, own: boolean): string => `/api/v1/day?${new URLSearchParams({ ...(day ? { day } : {}), sources: own ? 'own' : 'all' })}`;

const GAP_SAYS: Readonly<Record<DayGap['gap'], string>> = {
  'sign-in': 'Sign in for your tools to see your mail, meetings, and calls here.',
  off: 'Your mail, meetings, and calls show here once an admin switches on a personal template with Microsoft 365 tools in Sprout’s tools.',
  unreached: 'Your mail, meetings, and calls show here once a tool switched on for you reads Microsoft 365. None does yet.',
  failed: 'Your mail, meetings, and calls could not be read just now. Today tries again each minute.',
};

/** The kinds a live source fills: while the tools are read, the page says so only when the day draws one of them. */
const LIVE: readonly Activity['kind'][] = ['mail-in', 'mail-out', 'meeting', 'call'];

function Gaps({ gaps, own, sees }: { readonly gaps: readonly DayGap[]; readonly own: boolean; readonly sees: DayModel['sees'] }) {
  if (own) return sees.some((k) => LIVE.includes(k)) ? <p className="td-note">Reading your mail, meetings, and calls…</p> : null;
  return (
    <>
      {gaps.map((g) => (
        <p key={g.source} className="td-note">
          {GAP_SAYS[g.gap]}
          {g.signIn ? (
            <>
              {' '}
              <a href={g.signIn}>Sign in</a>
            </>
          ) : null}
        </p>
      ))}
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
      <TalkActs a={a} read={read} small />
    </div>
  );
}

/** The section: its heading with the day, the full day, and the arrows to the days beside it; the meeting just ended; the ribbon; and what it cannot see. */
export function YourDay() {
  const [day, setDay] = useState<string | undefined>();
  const [reading, setReading] = useState<Activity | undefined>();
  const [full, setFull] = useState(false);
  const own = useQuery({ queryKey: ['day', day ?? 'today', 'own'], queryFn: ({ signal }) => get<DayModel>(dayUrl(day, true), signal), staleTime: 30_000, retry: false });
  const all = useQuery({ queryKey: ['day', day ?? 'today', 'all'], queryFn: ({ signal }) => get<DayModel>(dayUrl(day, false), signal), staleTime: 30_000, retry: false, refetchInterval: (q) => (q.state.data?.today ? AGAIN_MS : false), refetchOnWindowFocus: true });
  const m = all.data ?? own.data;
  const now = m?.today ? new Date().toISOString() : undefined;
  const c = m?.fold.counts;
  const hint = c ? [c.talks ? plural(c.talks, 'conversation') : '', c.in ? `${c.in}\u00a0in` : '', c.out ? `${c.out}\u00a0sent` : '', c.closed ? `${c.closed}\u00a0closed` : ''].filter(Boolean).join(', ') : '';
  const just = m?.today && m.fold.justEnded ? activityOf(m.fold.chapters).find((a) => a.id === m.fold.justEnded) : undefined;
  return (
    <section className="td-sec td-day" id="day" aria-label={SECTION_WORD.day}>
      <h2 className="td-sh">
        <span className="td-sn">{SECTION_WORD.day}</span>
        {m && !m.today ? <span className="td-ss">{m.label}</span> : null}
        {hint ? <span className="td-ss">{hint}</span> : null}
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
      </h2>
      {m ? (
        <>
          {just ? <JustEnded a={just} m={m} read={setReading} /> : null}
          <Ribbon m={m} now={now} read={setReading} />
          {m.fold.chapters.length ? null : <p className="td-note">{m.today ? 'Nothing yet today.' : 'Nothing that day.'}</p>}
          <Gaps gaps={m.gaps} own={!all.data && !all.isError} sees={m.sees} />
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
