/**
 * What the cards on Your day say, one for each kind (`day-pop.tsx` places
 * them): what a person needs to act on the thing first, then its facts as
 * rows, each led by its time or its icon, then where it opens. A call to a
 * queue has a file of its own (`day-call-card.tsx`).
 */
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { workedStretches } from '@vantage/layout/run-lane';
import type { SaidLine } from '../../../hub/src/day/said.ts';
import type { LastSitting } from '../../../hub/src/day/last-sitting.ts';
import type { Activity } from '../../../hub/src/day/activity.ts';
import type { DayModel } from '../../../hub/src/day/model.ts';
import { busyBySource } from '../../../hub/src/day/pulse-model.ts';
import { get } from '../lib/api.ts';
import { Icon, type IconName } from '../kit/icon.tsx';
import { KeyChip } from '../kit/marks.tsx';
import { initials } from '../lib/people.ts';
import { photoOf } from './day-photos.ts';
import { activityOf, isTalk } from './day-plot.ts';
import { busyOf } from './day-agents.tsx';
import { KIND, MADE, People, SHOW, TalkActs, TalkState, calWord, clockOf, lengthOf, madeCount, minutesWord, plural, spanOf, talkName, waitWord } from './day-bits.tsx';

const LANE_WORD: Readonly<Record<NonNullable<Activity['lane']>, string>> = { approve: 'Approval', answer: 'Question', decide: 'Decision', do: 'To do' };
const SETTLED_WORD: Readonly<Record<NonNullable<Activity['settled']>, string>> = { approved: 'Approved', declined: 'Declined', answered: 'Answered' };
const MOVED_WORD: Readonly<Record<NonNullable<Activity['moved']>, string>> = { deleted: 'Deleted', archived: 'Archived', filed: 'Filed' };
const MOVED_ICON: Readonly<Record<NonNullable<Activity['moved']>, IconName>> = { deleted: 'trash', archived: 'bookmark', filed: 'bookmark' };
/** The most versions of a page, and moments of a run, a card lists before the rest are a count. */
const VERSIONS = 3;
const MOMENTS = 6;
/** A stretch a run was open and nothing worked on it, long enough to say. */
const QUIET_MIN = 30;

const out = { target: '_blank', rel: 'noreferrer' } as const;
const outside = (href: string): boolean => !href.startsWith('/');
type Clock = (at: string) => string;

/** A day as a person says it from another: a clock on that day, Mon within the week, else Dec 18. */
export function whenOn(m: Pick<DayModel, 'zone' | 'day'>): Clock {
  const clock = clockOf(m.zone, true);
  const dayIn = new Intl.DateTimeFormat('en-CA', { timeZone: m.zone });
  const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: m.zone });
  const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: m.zone });
  return (at) => {
    const d = new Date(at);
    const on = dayIn.format(d);
    if (on === m.day) return clock(at);
    const back = (Date.parse(m.day) - Date.parse(on)) / 86_400_000;
    return back > 0 && back < 7 ? weekday.format(d) : date.format(d);
  };
}

/** A colleague's face beside their name: their photo, or their initials. */
const Face = ({ name, photo }: { readonly name: string; readonly photo: string | undefined }) => <i className="rb-face" aria-hidden="true">{photo ? <img src={photo} alt="" /> : initials(name)}</i>;

function Chip({ cls = '', icon, children }: { readonly cls?: string; readonly icon?: IconName; readonly children: ReactNode }) {
  return (
    <span className={`dd-chip${cls ? ` ${cls}` : ''}`}>
      {icon ? <Icon name={icon} size={11} /> : null}
      {children}
    </span>
  );
}

export function Head({ k, icon, word, at }: { readonly k: string; readonly icon: IconName; readonly word: string; readonly at?: string }) {
  return (
    <p className={`rb-pk dk-${k}`}>
      <Icon name={icon} size={13} />
      {word}
      {at ? <span className="rb-pkt">{at}</span> : null}
    </p>
  );
}

/** One fact of a card: its icon, or its time where it has none, what it says, and when. */
export function Fact({ icon, lead, bad, at, children }: { readonly icon?: IconName; readonly lead?: string; readonly bad?: boolean; readonly at?: string; readonly children: ReactNode }) {
  return (
    <li className={`rb-fact${icon ? ' i' : ''}${bad ? ' bad' : ''}`}>
      {icon ? <Icon name={icon} size={12} /> : <span className="rb-mono">{lead}</span>}
      <span>{children}</span>
      {at ? <span className="rb-mono">{at}</span> : null}
    </li>
  );
}

function Open({ href, icon, primary, children }: { readonly href: string; readonly icon?: IconName; readonly primary?: boolean; readonly children: ReactNode }) {
  return (
    <a className={`btn${primary ? ' primary' : ''}`} href={href} {...(outside(href) ? out : {})}>
      {icon ? <Icon name={icon} size={13} /> : null}
      {children}
    </a>
  );
}

/** What a repeating meeting's last sitting left: its transcript, read when the card opens. */
function LastTime({ a, m, all, read }: { readonly a: Activity; readonly m: DayModel; readonly all: ReadonlyMap<string, Activity>; readonly read: (a: Activity) => void }) {
  const q = useQuery({ queryKey: ['day-last', a.series, a.at], queryFn: ({ signal }) => get<{ last?: LastSitting }>(`/api/v1/day/last?${new URLSearchParams({ series: a.series ?? '', before: a.at })}`, signal), enabled: !!a.series, staleTime: 5 * 60_000, retry: false });
  const last = q.data?.last;
  const owed = new Map<string, Activity[]>();
  for (const o of all.values()) if (o.kind === 'asked' && !o.settled && o.who[0] && a.who.includes(o.who[0])) owed.set(o.who[0], [...(owed.get(o.who[0]) ?? []), o]);
  if (!last && !owed.size) return null;
  return (
    <div className="rb-last">
      {last ? <p className="rb-lt">Last time, {whenOn(m)(last.at)}</p> : null}
      <ul className="rb-facts">
        {last?.transcriptRef ? (
          <Fact icon="quote">
            <button type="button" className="rb-sl" onClick={() => read({ ...a, id: `last:${a.id}`, at: last.at, end: last.at, title: last.title, transcript: 'ready', transcriptRef: last.transcriptRef!, ...(last.href ? { href: last.href } : {}) })}>
              Read that transcript
            </button>
          </Fact>
        ) : last?.href ? (
          <Fact icon="calendar">
            <a href={last.href} {...out}>Open it in Outlook</a>
          </Fact>
        ) : null}
        {[...owed].map(([who, asks]) => (
          <Fact key={who} icon="inbox">
            <a href={asks[0]!.href}>
              {plural(asks.length, 'ask')} from {who} still {asks.length === 1 ? 'waits' : 'wait'} on you
            </a>
          </Fact>
        ))}
      </ul>
    </div>
  );
}

export function Talk({ a, m, now, all, read }: { readonly a: Activity; readonly m: DayModel; readonly now: string | undefined; readonly all: ReadonlyMap<string, Activity>; readonly read: (a: Activity) => void }) {
  const span = spanOf(m.zone);
  const during = isTalk(a) ? activityOf(m.fold.chapters).filter((o) => !isTalk(o)).filter((o) => Date.parse(o.at) >= Date.parse(a.at) && Date.parse(o.at) < Date.parse(a.end ?? a.at)) : [];
  const n = (k: Activity['kind']) => during.filter((o) => o.kind === k).length;
  const said = [n('mail-in') ? `${plural(n('mail-in'), 'mail')} came in` : '', n('mail-out') ? `you sent ${n('mail-out')}` : '', n('closed') ? `you closed ${n('closed')}` : ''].filter(Boolean).join(', ');
  const entry = a.kind === 'entry';
  const guests = a.guests;
  return (
    <>
      <Head k={a.kind} icon={KIND[a.kind].icon} word={calWord(a)} />
      <h3 className="rb-pt">{talkName(a)}</h3>
      <p className="rb-pm">
        <span className="rb-mono">{a.allDay ? 'All day' : span(a.at, a.end ?? a.at)}</span>
        {a.allDay ? null : <span>{lengthOf(a.at, a.end ?? a.at)}</span>}
        {a.show && (entry || a.show !== 'busy') ? <Chip cls={a.show === 'oof' ? 'c-warn' : ''}>{SHOW[a.show]}</Chip> : null}
        {a.unanswered ? <Chip cls="c-acc">You have not answered the invite</Chip> : null}
        {entry ? null : <TalkState a={a} just={a.id === m.fold.justEnded} now={now} />}
      </p>
      {entry ? <p className="rb-pm">{a.who[0] ? `Sent by ${a.who[0]}. ` : ''}No meeting link and no one else in it.</p> : <People a={a} />}
      {guests?.n ? (
        <p className="rb-pm">
          {guests.n === 1 ? '1 person' : `${guests.n} people`} from outside: {guests.names.join(', ')}
          {guests.n > guests.names.length ? ` and ${guests.n - guests.names.length} more` : ''}
        </p>
      ) : null}
      <div className="rb-pa">
        <TalkActs a={a} read={read} now={now} />
      </div>
      {isTalk(a) ? <LastTime a={a} m={m} all={all} read={read} /> : null}
      {said ? <p className="rb-while">While it ran, {said}.</p> : null}
    </>
  );
}

export function MailIn({ a, all, clock, now }: { readonly a: Activity; readonly all: ReadonlyMap<string, Activity>; readonly clock: Clock; readonly now: string | undefined }) {
  const answer = a.answer ? all.get(a.answer) : undefined;
  return (
    <>
      {a.owed ? <Head k="mail-in" icon="mail" word={`No reply yet${now ? `, ${lengthOf(a.at, now)}` : ''}`} /> : <Head k="mail-in" icon="inbox" word="Mail in" at={clock(a.at)} />}
      <h3 className="rb-pt">{a.title}</h3>
      <p className="rb-pm rb-from">
        {a.photo ? <Face name={a.who[0] ?? '?'} photo={photoOf(a.photo)} /> : null}
        {a.owed ? <span className="rb-mono">{clock(a.at)}</span> : null}
        From {a.who[0] ?? 'someone'}
      </p>
      <p className="rb-pm">
        {a.manager ? <Chip cls="c-mgr" icon="user">Your manager</Chip> : null}
        {a.alert ? <Chip cls="c-bell" icon="bell">An alert from a mailbox, not a person</Chip> : null}
        {a.important ? <Chip cls="c-imp" icon="flag">Important</Chip> : null}
        {a.outside ? <Chip cls="c-ext" icon="globe">Outside your organization</Chip> : null}
        {a.other ? <Chip>In Other</Chip> : null}
        {a.answered ? <Chip cls="c-ok" icon="undo">{a.answered === 'forwarded' ? 'You forwarded it' : `You replied${answer ? ` at ${clock(answer.at)}` : ''}`}</Chip> : null}
        {a.moved ? <Chip cls="c-gone" icon={MOVED_ICON[a.moved]}>{`${MOVED_WORD[a.moved]}${a.folder ? ` to ${a.folder}` : ''}`}</Chip> : null}
      </p>
      {a.href ? (
        <div className="rb-pa">
          <Open href={a.href} icon="open" {...(a.owed ? { primary: true } : {})}>{a.owed ? 'Reply in Outlook' : 'Open in Outlook'}</Open>
        </div>
      ) : null}
    </>
  );
}

export function MailOut({ a, all, clock }: { readonly a: Activity; readonly all: ReadonlyMap<string, Activity>; readonly clock: Clock }) {
  const to = a.replyTo ? all.get(a.replyTo) : undefined;
  return (
    <>
      <Head k="mail-out" icon="send" word="Sent" at={clock(a.at)} />
      <h3 className="rb-pt">{a.title}</h3>
      <p className="rb-pm rb-from">
        {a.photo ? <Face name={a.who[0] ?? '?'} photo={photoOf(a.photo)} /> : null}
        To {a.who.join(', ') || 'nobody named'}{a.people && a.people > a.who.length ? ` and ${a.people - a.who.length} more` : ''}
      </p>
      {to || a.manager || a.outside ? (
        <p className="rb-pm">
          {a.manager ? <Chip cls="c-mgr" icon="user">To your manager</Chip> : null}
          {a.outside ? <Chip cls="c-ext" icon="globe">Went outside your organization</Chip> : null}
          {to ? <Chip cls="c-ok" icon="undo">{`Answers ${to.who[0] ?? 'a mail'}, ${clock(to.at)}`}</Chip> : null}
        </p>
      ) : null}
      {a.href ? (
        <div className="rb-pa">
          <Open href={a.href} icon="open">Open in Outlook</Open>
        </div>
      ) : null}
    </>
  );
}

/** A Teams chat or a channel's thread: a run of messages, their words read live when the card opens. */
export function Said({ items, all, m }: { readonly items: readonly Activity[]; readonly all: ReadonlyMap<string, Activity>; readonly m: DayModel }) {
  const a = items[0]!;
  const clock = clockOf(m.zone, true);
  const span = spanOf(m.zone);
  const sent = a.kind === 'said-out';
  const end = items.at(-1)!.at;
  const reply = sent ? undefined : [...all.values()].filter((o) => o.kind === 'said-out' && o.conv === a.conv && Date.parse(o.at) >= Date.parse(a.at)).sort((x, y) => Date.parse(x.at) - Date.parse(y.at))[0];
  const replied = !!reply;
  // The card reads the exchange around the run: what it answers, and the person's reply to it.
  const answers = a.replyTo ? all.get(a.replyTo) : undefined;
  const from = answers && Date.parse(answers.at) < Date.parse(a.at) ? answers.at : a.at;
  const to = reply && Date.parse(reply.at) > Date.parse(end) ? reply.at : end;
  const bots = items.some((i) => i.bot);
  const q = useQuery({
    queryKey: ['day-said', a.conv, from, to, bots],
    queryFn: ({ signal }) => get<{ lines: readonly SaidLine[] }>(`/api/v1/day/said?${new URLSearchParams({ conv: a.conv ?? '', from, to, ...(bots ? { bots: '1' } : {}) })}`, signal),
    enabled: !!a.conv,
    staleTime: 60_000,
    retry: false,
  });
  const word = a.channel ? (sent ? 'You posted' : 'Channel post') : sent ? 'You wrote in Teams' : 'Teams chat';
  return (
    <>
      <Head k={a.kind} icon={KIND[a.kind].icon} word={word} at={items.length > 1 ? span(a.at, end) : clock(a.at)} />
      <h3 className="rb-pt">{a.channel ? `# ${a.channel}` : sent ? `To ${a.who.join(', ') || a.title}` : a.title}</h3>
      <p className="rb-pm rb-from">
        {a.photo ? <Face name={a.who[0] ?? '?'} photo={photoOf(a.photo)} /> : null}
        {sent ? (a.channel ? 'You' : `With ${a.who.join(', ') || 'the chat'}`) : `From ${a.who[0] ?? 'someone'}`}
        <span>{plural(items.length, 'message')}</span>
      </p>
      {a.manager || a.mention || a.joined || replied || a.bot || a.outside ? (
        <p className="rb-pm">
          {a.manager ? <Chip cls="c-mgr" icon="user">{sent ? 'To your manager' : 'Your manager'}</Chip> : null}
          {a.mention ? <Chip cls="c-acc" icon="user">Mentions you</Chip> : null}
          {a.joined && !a.mention ? <Chip>A thread you posted in</Chip> : null}
          {replied ? <Chip cls="c-ok" icon="undo">You replied</Chip> : null}
          {a.bot ? <Chip cls="c-bell" icon="bell">A bot or an app, not a person</Chip> : null}
          {a.outside ? <Chip cls="c-ext" icon="globe">Outside your organization</Chip> : null}
        </p>
      ) : null}
      <ol className="rb-said" aria-busy={q.isPending}>
        {q.data
          ? q.data.lines.map((l) => (
              <li key={`${l.at}${l.who}`} className={l.me ? 'me' : ''}>
                <span className="rb-mono">{clockOf(m.zone)(l.at)}</span>
                <b>{l.me ? 'You' : l.who}</b>
                <span>{l.text}</span>
              </li>
            ))
          : null}
        {q.data && !q.data.lines.length ? <li className="rb-said-none">Nothing left to show: it was deleted or edited away in Teams.</li> : null}
        {q.isPending && a.conv ? <li className="rb-said-none">Reading it from Teams…</li> : null}
        {q.error ? <li className="rb-said-none">{(q.error as Error).message}</li> : null}
      </ol>
      <p className="rb-while">The words are read from Teams as you open this, and never kept.</p>
      {a.href ? (
        <div className="rb-pa">
          <Open href={a.href} icon="open">Open in Teams</Open>
        </div>
      ) : null}
    </>
  );
}

/** An ask that waits: how long, who asked, what stands still for it, and where it is answered. */
function AskWaits({ a, m, now }: { readonly a: Activity; readonly m: DayModel; readonly now: string | undefined }) {
  const waited = now ? (Date.parse(now) - Date.parse(a.at)) / 60_000 : undefined;
  const items = a.behind?.items ?? 0;
  const act = a.lane === 'approve' ? 'Review it' : a.lane === 'do' ? 'Open your step' : a.lane === 'decide' ? 'Decide' : 'Answer';
  const who = a.who[0];
  return (
    <>
      <Head k="asked" icon="inbox" word={waited === undefined ? 'Waited on you' : waited < 1 ? 'Waits on you, just came' : `Waits on you, ${waitWord(waited)}`} />
      <h3 className="rb-pt">{a.asks ?? a.title}</h3>
      <ul className="rb-facts">
        <Fact lead={whenOn(m)(a.at)}>
          {who ? `${who} asked${a.behind?.agents ? ', and stopped' : ''}` : 'It came to you'}
          {a.asks ? `, on ${a.title}` : ''}
        </Fact>
      </ul>
      {items ? <p className="rb-while">{plural(items, 'item')} {items === 1 ? 'waits' : 'wait'} for it</p> : a.behind?.agents && a.key ? <p className="rb-while">The agent on {a.key} waits until you answer</p> : null}
      <div className="rb-pa">
        {a.href ? <Open href={a.href} primary>{act}</Open> : null}
        {a.page && a.key ? <Open href={a.page}>Open {a.key}</Open> : null}
      </div>
    </>
  );
}

export function Ask({ a, m, now }: { readonly a: Activity; readonly m: DayModel; readonly now: string | undefined }) {
  if (!a.settled) return <AskWaits a={a} m={m} now={now} />;
  const when = whenOn(m);
  const waited = (Date.parse(a.end ?? a.at) - Date.parse(a.at)) / 60_000;
  return (
    <>
      <Head k="asked" icon="inbox" word={LANE_WORD[a.lane ?? 'do']} />
      <h3 className="rb-pt">
        {a.key ? <KeyChip k={a.key} {...(a.href ? { href: a.href } : {})} /> : null} {a.title}
      </h3>
      <p className="rb-pm">
        <span>
          Came <span className="rb-mono">{when(a.at)}</span>
        </span>
        {waited >= 1 ? <span>sat {waitWord(waited)}</span> : null}
        <Chip cls={a.settled === 'declined' ? 'c-imp' : 'c-ok'} icon={a.settled === 'declined' ? 'close' : 'check'}>{`${SETTLED_WORD[a.settled]} ${when(a.end ?? a.at)}`}</Chip>
      </p>
      {a.started ? (
        <ul className="rb-facts">
          <Fact icon="bee" at={when(a.started.at)}>
            <a href={a.started.href}>An agent started {a.started.key}</a>
          </Fact>
        </ul>
      ) : null}
      {a.href ? (
        <div className="rb-pa">
          <Open href={a.href}>Open the item</Open>
        </div>
      ) : null}
    </>
  );
}

export function Closed({ a, clock }: { readonly a: Activity; readonly clock: Clock }) {
  return (
    <>
      <Head k="closed" icon="check" word="Closed" at={clock(a.at)} />
      <h3 className="rb-pt">
        {a.key ? <KeyChip k={a.key} {...(a.href ? { href: a.href } : {})} /> : null} {a.title}
      </h3>
      {a.byAgent ? <p className="rb-pm">By your agent</p> : null}
      {a.href ? <div className="rb-pa"><Open href={a.href}>Open the item</Open></div> : null}
    </>
  );
}

/** What was made for the person: a page and each version of it, one that did not come and why, or the next one due. */
export function Made({ items, all, clock }: { readonly items: readonly Activity[]; readonly all: ReadonlyMap<string, Activity>; readonly clock: Clock }) {
  const a = items.at(-1)!;
  const made = MADE[a.made ?? 'delivery'];
  const n = madeCount(items);
  const next = [...all.values()].find((o) => o.due && !!a.group && o.group === a.group && o.id !== a.id);
  const way = (v: Activity): string => (v.hand ? 'By hand' : 'On its schedule');
  const versions = [...items].reverse();
  if (a.missed || a.due)
    return (
      <>
        <Head k={a.missed ? 'missed' : 'made'} icon={a.missed ? 'close' : 'clock'} word={`${a.missed ? 'Did not run' : 'Next due'}, ${clock(a.at)}`} />
        <h3 className="rb-pt">{a.title}</h3>
        {a.missed ? <p className="rb-pm">{a.missed}</p> : null}
        {a.href ? <div className="rb-pa"><Open href={a.href}>{a.missed ? 'See what happened' : 'Open the job'}</Open></div> : null}
      </>
    );
  return (
    <>
      <Head k="made" icon={made.icon} word={`${made.word}${n > 1 ? `, ${n} times` : ''}`} {...(items.length === 1 ? { at: clock(a.at) } : {})} />
      <h3 className="rb-pt">{a.title}</h3>
      {items.length > 1 ? (
        <ul className="rb-facts">
          {versions.slice(0, VERSIONS).map((v, i) => (
            <Fact key={v.id} lead={clock(v.at)}>
              {v.href && i ? <a href={v.href}>{way(v)}</a> : way(v)}
            </Fact>
          ))}
        </ul>
      ) : a.by ? (
        <p className="rb-pm">
          By {a.by}
          {a.made === 'delivery' ? `, ${way(a).toLowerCase()}` : ''}
        </p>
      ) : null}
      {versions.length > VERSIONS ? <p className="rb-while">{versions.length - VERSIONS} more</p> : null}
      {next ? <p className="rb-while">Next on its schedule: {clock(next.at)}</p> : null}
      {a.pages ? (
        <ul className="dd-list">
          {a.pages.map((g) => (
            <li key={g.href} className="dd-row dk-made">
              <span className="dd-rt">{g.times > 1 ? `${g.times}×` : ''}</span>
              <Icon name={made.icon} size={14} />
              <span className="dd-rl">
                <a href={g.href}>{g.title}</a>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {a.href && !a.pages ? <div className="rb-pa"><Open href={a.href} primary>{items.length > 1 ? `Read the newest, ${clock(a.at)}` : 'Read it'}</Open></div> : null}
    </>
  );
}

/** A piece of work: how it stands, its big moments and long quiets in order, and how long it was open and worked. */
export function Run({ a, m, all, now }: { readonly a: Activity; readonly m: DayModel; readonly all: ReadonlyMap<string, Activity>; readonly now: string | undefined }) {
  const when = whenOn(m);
  const p = a.piece;
  const end = a.end ?? now ?? a.at;
  const busy = m.pulse?.bins.length ? busyOf(a, busyBySource(m.pulse)) : [];
  const worked = workedStretches(busy);
  const quiet = worked.slice(1).flatMap(([from], i) => {
    const since = worked[i]![1] + 1;
    return from - since >= QUIET_MIN ? [{ at: new Date(since * 60_000).toISOString(), words: `Quiet for ${minutesWord(from - since)}` }] : [];
  });
  const rows = [...(p?.moments ?? []), ...quiet].sort((x, y) => Date.parse(x.at) - Date.parse(y.at));
  const minutes = worked.reduce((n, [from, to]) => n + to - from + 1, 0);
  const ask = a.key ? [...all.values()].find((o) => o.kind === 'asked' && !o.settled && o.key === a.key) : undefined;
  const stand =
    a.run === 'waiting'
      ? `Waits on ${ask ? 'your answer' : 'you'}${p?.waits ? ` since ${when(p.waits)}` : ''}`
      : a.run === 'stopped'
        ? `Stopped ${when(end)}`
        : a.run === 'working'
          ? 'Working now'
          : `${p?.ended ? `${p.ended[0]!.toUpperCase()}${p.ended.slice(1)}` : 'Done'} ${when(end)}`;
  const open = (Date.parse(end) - Date.parse(p?.began ?? a.at)) / 60_000;
  return (
    <>
      <Head k={`r-${a.run ?? 'finished'}`} icon="bee" word={a.job ? 'A job' : `${a.title}${a.key ? `, ${a.key}` : ''}`} />
      <h3 className="rb-pt">{a.job ? a.title : stand}</h3>
      {a.job ? (
        <p className="rb-pm">
          <span className="rb-mono">{when(a.at)}</span>
          {a.run === 'stopped' ? 'It did not finish' : a.run === 'working' ? 'Running now' : a.run === 'waiting' ? 'Waits on you' : 'It ran'}
        </p>
      ) : (
        <>
          {rows.length ? (
            <ul className="rb-facts">
              {rows.slice(-MOMENTS).map((r) => (
                <Fact key={`${r.at}${r.words}`} lead={when(r.at)}>
                  {r.words}
                </Fact>
              ))}
            </ul>
          ) : null}
          <p className="rb-while">
            Open {waitWord(Math.max(1, open))}
            {minutes ? ` · worked ${minutesWord(minutes)}${p?.began ? (m.today ? ' today' : ' that day') : ''}` : ''}
            {p?.agent ? ` · ${p.agent}` : ''}
          </p>
        </>
      )}
      <div className="rb-pa">
        {ask?.href ? <Open href={ask.href} primary>Answer</Open> : null}
        {a.href ? <Open href={a.href}>See the agent’s work</Open> : null}
      </div>
    </>
  );
}
