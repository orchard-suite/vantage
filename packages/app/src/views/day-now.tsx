/**
 * The two lines over Your day's ribbon, on today alone. Now and next: what
 * the calendar holds now (a meeting with its Join, or what the person is,
 * such as out of office), the next meeting with how soon it starts, and the
 * meeting that just ended with its transcript. Since you looked: what came
 * while the person was away, each a link that opens its mark on the ribbon.
 */
import { saidRuns } from '../../../hub/src/day/fold.ts';
import type { ReactNode } from 'react';
import type { Activity } from '../../../hub/src/day/activity.ts';
import { Icon } from '../kit/icon.tsx';
import { isTalk } from './day-plot.ts';
import { APP, JOIN_EARLY_MIN, SHOW, minutesWord, plural, talkName } from './day-bits.tsx';

/** How long after a meeting ends the line still offers it, in minutes. */
const JUST_MIN = 60;

const until = (a: Activity, clock: (at: string) => string): string => (a.allDay ? 'all day' : `until ${clock(a.end ?? a.at)}`);

function Join({ a, now }: { readonly a: Activity; readonly now: string }) {
  if (!a.join || Date.parse(a.at) - Date.parse(now) > JOIN_EARLY_MIN * 60_000) return null;
  return (
    <a className="btn primary sm" href={a.join} target="_blank" rel="noreferrer">
      <Icon name="video" size={12} />
      Join
    </a>
  );
}

export function NowNext({ cal, seen, just, now, clock, open, read }: { readonly cal: readonly Activity[]; readonly seen: boolean; readonly just: Activity | undefined; readonly now: string; readonly clock: (at: string) => string; readonly open: (id: string) => void; readonly read: (a: Activity) => void }) {
  const t = Date.parse(now);
  const on = cal.filter((a) => Date.parse(a.at) <= t && Date.parse(a.end ?? a.at) > t);
  const talk = on.find(isTalk);
  const entry = on.filter((a) => a.kind === 'entry').sort((p, q) => (p.show === 'oof' ? -1 : 0) - (q.show === 'oof' ? -1 : 0))[0];
  const next = cal.filter((a) => isTalk(a) && Date.parse(a.at) > t).sort((p, q) => Date.parse(p.at) - Date.parse(q.at))[0];
  const ended = !talk && just && t - Date.parse(just.end ?? just.at) < JUST_MIN * 60_000 ? just : undefined;
  return (
    <div className="rb-nn">
      {talk ? (
        <span className={`rb-slot dk-${talk.kind}`}>
          <small>Now</small>
          <i className="rb-sw" />
          <button type="button" className="rb-sb" onClick={() => open(talk.id)}>
            {talkName(talk)}
          </button>
          <span className="rb-mono">{until(talk, clock)}</span>
          <Join a={talk} now={now} />
        </span>
      ) : !seen ? (
        <span className="rb-slot s-unseen">
          <small>Now</small>
          <i className="rb-sw" />
          <b>Calendar not connected</b>
        </span>
      ) : (
        <span className={`rb-slot s-${entry?.show ?? 'free'}`}>
          <small>Now</small>
          <i className="rb-sw" />
          {entry ? (
            <button type="button" className="rb-sb" onClick={() => open(entry.id)}>
              {SHOW[entry.show ?? 'busy']} · {entry.title}
            </button>
          ) : (
            <b>Nothing on your calendar</b>
          )}
          {entry ? <span className="rb-mono">{until(entry, clock)}</span> : null}
        </span>
      )}
      {next ? (
        <span className={`rb-slot dk-${next.kind}`}>
          <small>Next · in {minutesWord((Date.parse(next.at) - t) / 60_000)}</small>
          <i className="rb-sw" />
          <button type="button" className="rb-sb" onClick={() => open(next.id)}>
            {talkName(next)}
          </button>
          <span className="rb-mono">
            {clock(next.at)}
            {next.joins ? ` · ${APP[next.joins]}` : ''}
          </span>
          <Join a={next} now={now} />
        </span>
      ) : null}
      {ended ? (
        <span className={`rb-slot dk-${ended.kind}`}>
          <small>Just ended</small>
          <i className="rb-sw" />
          <button type="button" className="rb-sb" onClick={() => open(ended.id)}>
            {talkName(ended)}
          </button>
          {ended.transcript === 'ready' ? (
            <button type="button" className="btn sm" onClick={() => read(ended)}>
              <Icon name="quote" size={12} />
              Read transcript
            </button>
          ) : ended.transcript === 'waiting' ? (
            <span className="rb-mono">transcript not posted yet</span>
          ) : null}
        </span>
      ) : null}
    </div>
  );
}

/** What came since the person last looked, as links into the ribbon; the line is left out on their first look. */
export function Since({ since, acts, clock, open }: { readonly since: string; readonly acts: readonly Activity[]; readonly clock: (at: string) => string; readonly open: (id: string) => void }) {
  const t = Date.parse(since);
  const after = acts.filter((a) => Date.parse(a.at) >= t || (a.kind === 'asked' && a.settled && Date.parse(a.end ?? a.at) >= t));
  const waits = after.filter((a) => a.kind === 'asked' && !a.settled);
  const mail = after.filter((a) => a.kind === 'mail-in');
  const boss = mail.filter((a) => a.manager);
  const important = mail.filter((a) => a.important && !a.manager);
  const chats = saidRuns(after.filter((a) => a.kind === 'said-in'));
  const made = after.filter((a) => a.kind === 'made' && !a.missed && !a.due);
  const stuck = after.filter((a) => a.kind === 'run' && !a.job && (a.run === 'waiting' || a.run === 'stopped'));
  const link = (first: Activity | undefined, words: ReactNode, key: string) =>
    first ? (
      <button key={key} type="button" className="rb-sl" onClick={() => open(first.id)}>
        {words}
      </button>
    ) : null;
  const parts = [
    link(waits[0], <><b>{plural(waits.length, 'ask')}</b> {waits.length === 1 ? 'waits' : 'wait'} on you</>, 'waits'),
    link(boss[0], <><b>{boss[0]?.who[0] ?? 'Your manager'}</b> (your manager) wrote</>, 'boss'),
    link(important[0], <><b>{important.length} important</b></>, 'important'),
    link(stuck[0], <><b>{plural(stuck.length, 'agent run')}</b> {stuck.length === 1 ? 'needs' : 'need'} you</>, 'stuck'),
    link(made[0], <><b>{made.length}</b> made for you</>, 'made'),
    mail.length || chats.length ? <span key="mail">{[mail.length ? plural(mail.length, 'mail') : '', chats.length ? plural(chats.length, 'chat') : ''].filter(Boolean).join(', ')} in</span> : null,
  ].filter(Boolean);
  return (
    <div className="rb-since">
      <span>
        Since you looked at <b>{clock(since)}</b>
        {parts.length ? ':' : ', nothing new.'}
      </span>
      {parts}
    </div>
  );
}
