/**
 * Each lane's filter on Your day (VAN-5056): a small funnel at the end of
 * the lane's name, whose tip says what the lane shows in two words. It
 * turns to the accent once the person changed it from the default, so a
 * hidden kind is never a surprise. A press opens its card at the button, over the ribbon.
 * Comms picks mail and Teams, each way, whether only real people count,
 * which channel posts, and which mail; it says what "Real people only" hid
 * today. Every other lane picks its kinds. A pick is saved for the person
 * at once (`day.lanes`), and the day an agent reads follows it too.
 */
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { DayModel } from '../../../hub/src/day/model.ts';
import { CROWD, DAY_LANES, changed, type DayLanes, type LaneName } from '../../../hub/src/day/lanes.ts';
import { Icon } from '../kit/icon.tsx';
import { Switch } from '../kit/controls.tsx';
import { plural } from './day-bits.tsx';
import { activityOf } from './day-plot.ts';

/** The gap between the button and its card, and the least room the card keeps from the box's edge, in pixels. */
const GAP = 8;
const EDGE = 8;

const NAME: Readonly<Record<LaneName, string>> = { comms: 'Comms', calendar: 'Calendar', calls: 'Calls', work: 'Work', made: 'Made for you', agents: 'Agents' };

/** What a lane shows, in two words. */
export function laneWord(lanes: DayLanes, lane: LaneName): string {
  if (lane !== 'comms') {
    // Every pick shows a kind while it is on, but the crowd pick, which hides one.
    const hides = Object.entries(lanes[lane]).some(([pick, v]) => (pick === 'crowd' ? v === true : v === false || v === 'needs'));
    return !hides ? 'All' : changed(lanes, lane) ? 'Filtered' : 'Default';
  }
  const c = lanes.comms;
  const mail = c.mail.in || c.mail.out;
  const teams = c.chats.in || c.chats.out || c.channels.in || c.channels.out;
  if (!mail && !teams) return 'Nothing';
  if (!teams) return 'Mail only';
  if (!mail) return 'Teams only';
  return c.people ? 'People only' : 'Everything';
}

/** The funnel at the end of a lane's name. */
export function LaneButton({ lanes, lane, open, onOpen }: { readonly lanes: DayLanes; readonly lane: LaneName; readonly open: boolean; readonly onOpen: (el: HTMLElement) => void }) {
  return (
    <button type="button" className={`rb-filt${changed(lanes, lane) ? ' on' : ''}`} aria-expanded={open} aria-label={`What ${NAME[lane]} shows: ${laneWord(lanes, lane)}`} title={`Shows: ${laneWord(lanes, lane)}`} onClick={(e) => onOpen(e.currentTarget)}>
      <Icon name="filter" size={11} />
    </button>
  );
}

function Group({ title, side, children }: { readonly title: string; readonly side?: string; readonly children: ReactNode }) {
  return (
    <div className="lf-g">
      <p className="lf-gt">
        <span>{title}</span>
        {side ? <span>{side}</span> : null}
      </p>
      {children}
    </div>
  );
}

/** A row with its words and a switch. */
function Flip({ label, small, on, set }: { readonly label: string; readonly small?: string; readonly on: boolean; readonly set: (on: boolean) => void }) {
  return (
    <div className="lf-row">
      <span className="lf-l">
        {label}
        {small ? <small>{small}</small> : null}
      </span>
      <Switch on={on} label={label} onFlip={set} />
    </div>
  );
}

/** A choice of pressed buttons, each on or off on its own. */
function Chips({ label, items }: { readonly label: string; readonly items: readonly { readonly word: string; readonly on: boolean; readonly set: (on: boolean) => void; readonly off?: string }[] }) {
  return (
    <div className="lf-chips" role="group" aria-label={label}>
      {items.map((i) => (
        <button key={i.word} type="button" className="lf-chip" aria-pressed={i.on} disabled={!!i.off} title={i.off} onClick={() => i.set(!i.on)}>
          {i.word}
        </button>
      ))}
    </div>
  );
}

/** One Teams or mail source: its two ways, each on or off, or why it cannot be read. */
function Source({ icon, label, ways, set, off }: { readonly icon: ReactNode; readonly label: string; readonly ways: { readonly in: boolean; readonly out: boolean }; readonly set: (ways: { in: boolean; out: boolean }) => void; readonly off?: string }) {
  return (
    <div className={`lf-row${off ? ' lf-off' : ''}`}>
      <span className="lf-l">
        <span className="lf-src">
          {icon}
          {label}
        </span>
        {off ? <small>{off}</small> : null}
      </span>
      <span className="seg lf-seg" role="group" aria-label={`${label}: in and sent`}>
        <button type="button" aria-pressed={ways.in} disabled={!!off} onClick={() => set({ ...ways, in: !ways.in })}>
          In
        </button>
        <button type="button" aria-pressed={ways.out} disabled={!!off} onClick={() => set({ ...ways, out: !ways.out })}>
          Sent
        </button>
      </span>
    </div>
  );
}

/** Why a Teams source shows nothing, as the filter says it. */
const OFF: Readonly<Record<DayModel['gaps'][number]['gap'], string>> = {
  'sign-in': 'Starts once you sign in for your tools.',
  off: 'Off until an admin switches on Microsoft 365 tools for you.',
  unreached: 'None of the tools switched on for you reads these yet. An admin turns on the Teams tool.',
  waiting: 'Paused: a new version of your tools waits for an admin.',
  failed: 'Could not be read just now. Today tries again each minute.',
};

function CommsPicks({ m, set }: { readonly m: DayModel; readonly set: (next: DayLanes) => void }) {
  const c = m.lanes.comms;
  const put = (part: Partial<DayLanes['comms']>): void => set({ ...m.lanes, comms: { ...c, ...part } });
  const off = (source: string): string | undefined => {
    const g = m.gaps.find((x) => x.source === source);
    return g ? OFF[g.gap] : undefined;
  };
  const top = m.hidden.bots.slice(0, 2);
  const rest = m.hidden.bots.slice(2).reduce((n, b) => n + b.n, 0);
  const hid = [
    ...top.map((b, i) => `${i ? b.n : plural(b.n, 'bot post')} ${b.chat ? 'from' : 'in'} ${b.where}`),
    rest ? `${rest} more elsewhere` : '',
    m.hidden.alerts ? plural(m.hidden.alerts, 'alert mail') : '',
  ].filter(Boolean);
  return (
    <>
      <Group title="Sources" side="in · sent">
        <Source icon={<Icon name="inbox" size={13} />} label="Mail" ways={c.mail} set={(mail) => put({ mail })} {...(off('microsoft') ? { off: off('microsoft')! } : {})} />
        <Source icon={<Icon name="chat" size={13} />} label="Teams chats" ways={c.chats} set={(chats) => put({ chats })} {...(off('teams') ? { off: off('teams')! } : {})} />
        <Source icon={<span className="lf-hash">#</span>} label="Teams channels" ways={c.channels} set={(channels) => put({ channels })} {...(off('channels') ? { off: off('channels')! } : {})} />
      </Group>
      <Group title="Who counts">
        <Flip label="Real people only" small="No bots, apps, Workflows, alert mailboxes, or card-only posts" on={c.people} set={(people) => put({ people })} />
        <Flip label="Include people outside your organization" on={c.outside} set={(outside) => put({ outside })} />
      </Group>
      <Group title="Channel posts">
        <div className="lf-radios" role="radiogroup" aria-label="Channel posts">
          {(
            [
              ['mine', "Only when I'm in it", 'Mentions of me, and replies in threads I posted in'],
              ['all', 'Anyone in my teams', "Every person's post in a team or shared channel I'm in"],
            ] as const
          ).map(([v, word, small]) => (
            <button key={v} type="button" role="radio" aria-checked={c.posts === v} className="lf-radio" onClick={() => put({ posts: v })}>
              <i aria-hidden="true" />
              <span>
                {word}
                <small>{small}</small>
              </span>
            </button>
          ))}
        </div>
      </Group>
      <Group title="Mail">
        <Flip label="Focused only (leave out Other)" on={c.focused} set={(focused) => put({ focused })} />
        <Flip label="Only mail sent to me, not lists" on={c.direct} set={(direct) => put({ direct })} />
      </Group>
      {c.people && hid.length ? (
        <p className="lf-hid">
          Hidden {m.today ? 'today' : m.label} by <b>Real people only</b>: {hid.join(', ')}.{' '}
          <button type="button" className="lf-show" onClick={() => put({ people: false })}>
            Show them
          </button>
        </p>
      ) : null}
    </>
  );
}

function OtherPicks({ lane, m, set }: { readonly lane: Exclude<LaneName, 'comms'>; readonly m: DayModel; readonly set: (next: DayLanes) => void }) {
  const l = m.lanes;
  if (lane === 'calendar') {
    const k = l.calendar;
    const put = (part: Partial<DayLanes['calendar']>) => (on: boolean) => set({ ...l, calendar: { ...k, ...Object.fromEntries(Object.keys(part).map((n) => [n, on])) } });
    return (
      <>
        <Group title="Shows">
          <Chips label="Calendar shows" items={[{ word: 'Meetings', on: k.meetings, set: put({ meetings: true }) }, { word: 'Calls', on: k.calls, set: put({ calls: true }) }, { word: 'Busy blocks', on: k.busy, set: put({ busy: true }) }, { word: 'Free', on: k.free, set: put({ free: true }) }]} />
        </Group>
        <Group title="Options">
          <Chips label="Meetings by your answer" items={[{ word: 'Accepted', on: k.accepted, set: put({ accepted: true }) }, { word: 'Tentative', on: k.tentative, set: put({ tentative: true }) }, { word: 'Declined', on: k.declined, set: put({ declined: true }) }]} />
          <div className="lf-line">
            Hide meetings over <Chips label="Hide big meetings" items={[{ word: `${CROWD} people`, on: k.crowd, set: put({ crowd: true }) }]} />
          </div>
        </Group>
      </>
    );
  }
  if (lane === 'calls') {
    const k = l.calls;
    const put = (name: keyof DayLanes['calls']) => (on: boolean) => set({ ...l, calls: { ...k, [name]: on } });
    const heard = new Set(activityOf(m.fold.chapters).concat(m.fold.beside).flatMap((a) => (a.phone ? [a.phone.line] : [])));
    const quiet = k.queues ? m.lines.filter((q) => q.owned && !heard.has(q.id)).map((q) => q.name) : [];
    return (
      <Group title="Shows">
        <Chips
          label="Calls shows"
          items={[
            ...(m.lines.some((q) => q.mine) ? [{ word: 'My calls', on: k.mine, set: put('mine') }, { word: 'Calls a teammate took', on: k.peers, set: put('peers') }] : []),
            ...(m.lines.some((q) => q.owned) ? [{ word: 'Queues I run', on: k.queues, set: put('queues') }] : []),
          ]}
        />
        {quiet.length ? <p className="lf-hid">{m.today ? 'No calls yet today' : 'No calls that day'}: {quiet.join(', ')}.</p> : null}
      </Group>
    );
  }
  if (lane === 'work') {
    const k = l.work;
    const put = (name: keyof DayLanes['work']) => (on: boolean) => set({ ...l, work: { ...k, [name]: on } });
    return (
      <>
        <Group title="Shows">
          <Chips label="Work shows" items={[{ word: 'Asks waiting', on: k.waiting, set: put('waiting') }, { word: 'Asks settled', on: k.settled, set: put('settled') }, { word: 'Closed', on: k.closed, set: put('closed') }]} />
        </Group>
        <Group title="Options">
          <Chips label="Asks by what they ask" items={[{ word: 'Approve', on: k.approve, set: put('approve') }, { word: 'Answer', on: k.answer, set: put('answer') }, { word: 'Decide', on: k.decide, set: put('decide') }, { word: 'Do', on: k.do, set: put('do') }]} />
          <Chips label="Closes" items={[{ word: 'Closed by my agents', on: k.byAgent, set: put('byAgent') }]} />
        </Group>
      </>
    );
  }
  if (lane === 'made') {
    const k = l.made;
    const put = (name: keyof DayLanes['made']) => (on: boolean) => set({ ...l, made: { ...k, [name]: on } });
    return (
      <Group title="Shows">
        <Chips label="Made for you shows" items={[{ word: 'Journal', on: k.journal, set: put('journal') }, { word: 'Job reports', on: k.delivery, set: put('delivery') }, { word: 'Showcases', on: k.showcase, set: put('showcase') }]} />
      </Group>
    );
  }
  const k = l.agents;
  return (
    <>
      <Group title="Shows">
        <Chips label="Agents shows" items={[{ word: 'Runs', on: true, set: () => undefined, off: 'Runs always show; pick which below' }, { word: 'Busy line', on: k.pulse, set: (pulse) => set({ ...l, agents: { ...k, pulse } }) }]} />
      </Group>
      <Group title="Options">
        <div className="lf-line">
          Show
          <span className="seg lf-seg" role="radiogroup" aria-label="Which runs">
            <button type="button" role="radio" aria-checked={k.runs === 'all'} aria-pressed={k.runs === 'all'} onClick={() => set({ ...l, agents: { ...k, runs: 'all' } })}>
              all of it
            </button>
            <button type="button" role="radio" aria-checked={k.runs === 'needs'} aria-pressed={k.runs === 'needs'} onClick={() => set({ ...l, agents: { ...k, runs: 'needs' } })}>
              only what needs me
            </button>
          </span>
        </div>
      </Group>
    </>
  );
}

/** A lane's card, placed over the ribbon under its button. */
export function LanePop({ box, el, lane, m, set, close }: { readonly box: HTMLElement; readonly el: HTMLElement; readonly lane: LaneName; readonly m: DayModel; readonly set: (next: DayLanes) => void; readonly close: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const p = ref.current;
    if (!p) return;
    const b = box.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    setAt({ left: Math.max(EDGE, Math.min(b.width - p.offsetWidth - EDGE, r.left - b.left)), top: r.bottom - b.top + GAP });
  }, [box, el, lane]);
  const reset = (): void => set({ ...m.lanes, [lane]: DAY_LANES[lane] });
  return (
    <div ref={ref} className="rb-pop lf-pop" role="dialog" aria-label={`What ${NAME[lane]} shows`} style={{ left: at?.left ?? 0, top: at?.top ?? 0, visibility: at ? 'visible' : 'hidden' } as CSSProperties}>
      <p className="rb-pk">What {NAME[lane]} shows</p>
      {lane === 'comms' ? <CommsPicks m={m} set={set} /> : <OtherPicks lane={lane} m={m} set={set} />}
      <div className="lf-foot">
        <button type="button" className="btn sm" disabled={!changed(m.lanes, lane)} onClick={reset}>
          Reset to default
        </button>
        <button type="button" className="btn sm primary" onClick={close}>
          Done
        </button>
      </div>
    </div>
  );
}
