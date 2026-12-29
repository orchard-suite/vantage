/**
 * The card a mark on Your day opens: over the ribbon, at the mark, its
 * arrow on it. It opens below the mark, or above when there is no room
 * below, and stays inside the day's box. It closes on Escape, on a press
 * anywhere but a mark or itself, or on its own close button; Escape gives
 * focus back to the mark. Each kind says what a person needs to act on it:
 * a meeting its app and Join, a mail its marks and what became of it, a
 * Teams chat its messages, read live as the person and never kept, an
 * ask how long it waited and how it was settled.
 */
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { isSaid } from '../../../hub/src/day/activity.ts';
import type { SaidLine } from '../../../hub/src/day/said.ts';
import { get } from '../lib/api.ts';
import type { Activity } from '../../../hub/src/day/activity.ts';
import type { DayModel } from '../../../hub/src/day/model.ts';
import { Icon, type IconName } from '../kit/icon.tsx';
import { KeyChip } from '../kit/marks.tsx';
import { initials } from '../lib/people.ts';
import { photoOf } from './day-photos.ts';
import { activityOf, isTalk } from './day-plot.ts';
import { pulseMark } from './day-pulse.tsx';
import { ItemRow, KIND, MADE, People, SHOW, TalkActs, TalkState, calWord, clockOf, lengthOf, madeCount, minutesWord, plural, spanOf, talkName } from './day-bits.tsx';

/** The gap between a mark and its card, and the least room the card keeps from the box's edge, in pixels. */
const GAP = 10;
const EDGE = 8;
/** How far left of the mark's middle the card starts, so its arrow sits near its left edge. */
const LEAD = 40;

export interface Picked {
  readonly id: string;
  readonly el: HTMLElement;
  readonly items: readonly Activity[];
}

const LANE_WORD: Readonly<Record<NonNullable<Activity['lane']>, string>> = { approve: 'Approval', answer: 'Question', decide: 'Decision', do: 'To do' };
const SETTLED_WORD: Readonly<Record<NonNullable<Activity['settled']>, string>> = { approved: 'Approved', declined: 'Declined', answered: 'Answered' };
const RUN_WORD: Readonly<Record<NonNullable<Activity['run']>, string>> = { working: 'Working', waiting: 'Waiting on you', stopped: 'Stopped', finished: 'Finished' };
const MOVED_WORD: Readonly<Record<NonNullable<Activity['moved']>, string>> = { deleted: 'Deleted', archived: 'Archived', filed: 'Filed' };
const MOVED_ICON: Readonly<Record<NonNullable<Activity['moved']>, IconName>> = { deleted: 'trash', archived: 'bookmark', filed: 'bookmark' };

const out = { target: '_blank', rel: 'noreferrer' } as const;
const outside = (href: string): boolean => !href.startsWith('/');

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

function Head({ k, icon, word, at }: { readonly k: string; readonly icon: IconName; readonly word: string; readonly at?: string }) {
  return (
    <p className={`rb-pk dk-${k}`}>
      <Icon name={icon} size={13} />
      {word}
      {at ? <span className="rb-pkt">{at}</span> : null}
    </p>
  );
}

function Talk({ a, m, now, read }: { readonly a: Activity; readonly m: DayModel; readonly now: string | undefined; readonly read: (a: Activity) => void }) {
  const span = spanOf(m.zone);
  const during = isTalk(a) ? activityOf(m.fold.chapters).filter((o) => !isTalk(o)).filter((o) => Date.parse(o.at) >= Date.parse(a.at) && Date.parse(o.at) < Date.parse(a.end ?? a.at)) : [];
  const n = (k: Activity['kind']) => during.filter((o) => o.kind === k).length;
  const said = [n('mail-in') ? `${plural(n('mail-in'), 'mail')} came in` : '', n('mail-out') ? `you sent ${n('mail-out')}` : '', n('closed') ? `you closed ${n('closed')}` : ''].filter(Boolean).join(', ');
  const entry = a.kind === 'entry';
  return (
    <>
      <Head k={a.kind} icon={KIND[a.kind].icon} word={calWord(a)} />
      <h3 className="rb-pt">{talkName(a)}</h3>
      <p className="rb-pm">
        <span className="rb-mono">{a.allDay ? 'All day' : span(a.at, a.end ?? a.at)}</span>
        {a.allDay ? null : <span>{lengthOf(a.at, a.end ?? a.at)}</span>}
        {a.show && (entry || a.show !== 'busy') ? <Chip cls={a.show === 'oof' ? 'c-warn' : ''}>{SHOW[a.show]}</Chip> : null}
        {entry ? null : <TalkState a={a} just={a.id === m.fold.justEnded} now={now} />}
      </p>
      {entry ? <p className="rb-pm">{a.who[0] ? `Sent by ${a.who[0]}. ` : ''}No meeting link and no one else in it.</p> : <People a={a} />}
      <div className="rb-pa">
        <TalkActs a={a} read={read} now={now} />
      </div>
      {said ? <p className="rb-while">While it ran, {said}.</p> : null}
    </>
  );
}

function MailIn({ a, all, clock }: { readonly a: Activity; readonly all: ReadonlyMap<string, Activity>; readonly clock: (at: string) => string }) {
  const answer = a.answer ? all.get(a.answer) : undefined;
  return (
    <>
      <Head k="mail-in" icon="inbox" word="Mail in" at={clock(a.at)} />
      <h3 className="rb-pt">{a.title}</h3>
      <p className="rb-pm rb-from">
        {a.photo ? <Face name={a.who[0] ?? '?'} photo={photoOf(a.photo)} /> : null}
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
          <a className="btn" href={a.href} {...out}>
            <Icon name="open" size={13} />
            Open in Outlook
          </a>
        </div>
      ) : null}
    </>
  );
}

function MailOut({ a, all, clock }: { readonly a: Activity; readonly all: ReadonlyMap<string, Activity>; readonly clock: (at: string) => string }) {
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
          <a className="btn" href={a.href} {...out}>
            <Icon name="open" size={13} />
            Open in Outlook
          </a>
        </div>
      ) : null}
    </>
  );
}

/** A Teams chat or a channel's thread: a run of messages, their words read live when the card opens. */
function Said({ items, all, m }: { readonly items: readonly Activity[]; readonly all: ReadonlyMap<string, Activity>; readonly m: DayModel }) {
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
          <a className="btn" href={a.href} {...out}>
            <Icon name="open" size={13} />
            Open in Teams
          </a>
        </div>
      ) : null}
    </>
  );
}

function Ask({ a, now, clock }: { readonly a: Activity; readonly now: string | undefined; readonly clock: (at: string) => string }) {
  const waited = (Date.parse(a.end ?? now ?? a.at) - Date.parse(a.at)) / 60_000;
  return (
    <>
      <Head k="asked" icon="inbox" word={`${LANE_WORD[a.lane ?? 'do']}${a.settled ? '' : ' waiting on you'}`} />
      <h3 className="rb-pt">
        {a.key ? <KeyChip k={a.key} {...(a.href ? { href: a.href } : {})} /> : null} {a.title}
      </h3>
      <p className="rb-pm">
        <span>
          Came <span className="rb-mono">{clock(a.at)}</span>
        </span>
        {a.settled ? (
          <>
            {waited >= 1 ? <span>sat {minutesWord(waited)}</span> : null}
            <Chip cls={a.settled === 'declined' ? 'c-imp' : 'c-ok'} icon={a.settled === 'declined' ? 'close' : 'check'}>{`${SETTLED_WORD[a.settled]} ${clock(a.end ?? a.at)}`}</Chip>
          </>
        ) : now ? (
          <Chip cls="c-acc">{waited >= 1 ? `Waiting ${minutesWord(waited)}` : 'Just came'}</Chip>
        ) : null}
      </p>
      {a.href ? (
        <div className="rb-pa">
          <a className={`btn${a.settled ? '' : ' primary'}`} href={a.href}>
            {a.settled ? 'Open the item' : 'Open it in your Inbox'}
          </a>
        </div>
      ) : null}
    </>
  );
}

function Plain({ a, now, clock, span }: { readonly a: Activity; readonly now: string | undefined; readonly clock: (at: string) => string; readonly span: (from: string, to: string) => string }) {
  if (a.kind === 'closed')
    return (
      <>
        <Head k="closed" icon="check" word="Closed" at={clock(a.at)} />
        <h3 className="rb-pt">
          {a.key ? <KeyChip k={a.key} {...(a.href ? { href: a.href } : {})} /> : null} {a.title}
        </h3>
        {a.byAgent ? <p className="rb-pm">By your agent</p> : null}
        {a.href ? <div className="rb-pa"><a className="btn" href={a.href}>Open the item</a></div> : null}
      </>
    );
  if (a.kind === 'made') {
    const made = MADE[a.made ?? 'delivery'];
    return (
      <>
        <Head k="made" icon={made.icon} word={made.word} at={clock(a.at)} />
        <h3 className="rb-pt">{a.title}</h3>
        {a.by ? <p className="rb-pm">By {a.by}</p> : null}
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
        {a.href && !a.pages ? <div className="rb-pa"><a className="btn primary" href={a.href} {...(outside(a.href) ? out : {})}>Read it</a></div> : null}
      </>
    );
  }
  return (
    <>
      <Head k="run" icon="bot" word="Agent run" />
      <h3 className="rb-pt">{a.title}{a.key ? ` on ${a.key}` : ''}</h3>
      <p className="rb-pm">
        <span className="rb-mono">{span(a.at, a.end ?? now ?? a.at)}</span>
        <Chip cls={a.run === 'waiting' ? 'c-warn' : a.run === 'stopped' ? 'c-imp' : a.run === 'working' ? 'c-acc' : ''}>{RUN_WORD[a.run ?? 'finished']}</Chip>
      </p>
      {a.href ? <div className="rb-pa"><a className="btn" href={a.href}>Open the agent's work</a></div> : null}
    </>
  );
}

/** How many things a card lists, in words. */
function manyWord(items: readonly Activity[]): string {
  const { kind, made } = items[0]!;
  if (kind === 'made') return `${madeCount(items)} ${MADE[made ?? 'delivery'].many}`;
  return `${items.length} ${kind === 'mail-in' ? 'mails came in' : KIND[kind].many}`;
}

/** What a card says: one thing in full, or a column of mail as rows. */
function Body({ p, m, now, read, all }: { readonly p: Picked; readonly m: DayModel; readonly now: string | undefined; readonly read: (a: Activity) => void; readonly all: ReadonlyMap<string, Activity> }) {
  const clock = clockOf(m.zone, true);
  const span = spanOf(m.zone);
  const bar = pulseMark(p.id);
  if (bar) {
    const events = (m.pulse?.bins ?? []).filter(([x]) => x >= bar.from && x < bar.to).reduce((n, b) => n + b[1], 0);
    const from = new Date(bar.from * 60_000).toISOString();
    return (
      <>
        <Head k="run" icon="bot" word="Agents at work" at={bar.to - bar.from > 1 ? span(from, new Date(bar.to * 60_000).toISOString()) : clock(from)} />
        <p className="rb-pm">{plural(events, 'event')}: tool calls, prompts, and replies</p>
        <ul className="dd-list">
          {p.items.map((a) => (
            <ItemRow key={a.id} a={a} clock={clockOf(m.zone)} />
          ))}
        </ul>
      </>
    );
  }
  if (p.items.every(isSaid) && p.items.every((i) => i.conv === p.items[0]!.conv && i.kind === p.items[0]!.kind)) return <Said items={p.items} all={all} m={m} />;
  if (p.items.length > 1) {
    const k = p.items[0]!.kind;
    return (
      <>
        <Head k={k} icon={KIND[k].icon} word={`${manyWord(p.items)}, ${clock(p.items[0]!.at)} to ${clock(p.items.at(-1)!.at)}`} />
        <ul className="dd-list">
          {p.items.map((a) => (
            <ItemRow key={a.id} a={a} clock={clockOf(m.zone)} />
          ))}
        </ul>
      </>
    );
  }
  const a = p.items[0]!;
  if (a.kind === 'meeting' || a.kind === 'call' || a.kind === 'entry') return <Talk a={a} m={m} now={now} read={read} />;
  if (a.kind === 'mail-in') return <MailIn a={a} all={all} clock={clock} />;
  if (a.kind === 'mail-out') return <MailOut a={a} all={all} clock={clock} />;
  if (a.kind === 'asked') return <Ask a={a} now={now} clock={clock} />;
  return <Plain a={a} now={now} clock={clock} span={span} />;
}

/** The card, placed over the ribbon at its mark; `tick` moves it when the strip scrolls. */
export function Pop({ box, p, m, now, read, all, close, tick }: { readonly box: HTMLElement; readonly p: Picked; readonly m: DayModel; readonly now: string | undefined; readonly read: (a: Activity) => void; readonly all: ReadonlyMap<string, Activity>; readonly close: () => void; readonly tick: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number; up: boolean; ax: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const b = box.getBoundingClientRect();
    const r = p.el.getBoundingClientRect();
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const cx = r.left + r.width / 2 - b.left;
    const left = Math.max(EDGE, Math.min(b.width - w - EDGE, cx - LEAD));
    const below = r.bottom - b.top + GAP;
    const above = r.top - b.top - h - GAP;
    // Below the mark unless the page has no room for it there and the box has room above.
    const up = r.bottom + GAP + h > window.innerHeight && above >= 0;
    setAt({ left, top: up ? above : below, up, ax: Math.max(14, Math.min(w - 26, cx - left - 6)) });
  }, [box, p, tick]);
  const a = p.items[0]!;
  const label = pulseMark(p.id) ? 'Agents at work' : p.items.length > 1 ? manyWord(p.items) : talkName(a);
  return (
    <div ref={ref} className={`rb-pop dk-${a.kind}${at?.up ? ' up' : ''}`} role="dialog" aria-label={label} style={{ left: at?.left ?? 0, top: at?.top ?? 0, visibility: at ? 'visible' : 'hidden', '--ax': `${at?.ax ?? 40}px` } as CSSProperties}>
      <button type="button" className="td-x rb-px" aria-label="Close" onClick={close}>
        <Icon name="close" size={13} />
      </button>
      <Body p={p} m={m} now={now} read={read} all={all} />
    </div>
  );
}
