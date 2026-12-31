/**
 * The hub's pulse in the top bar (VAN-5067 point 4): the last hour as a
 * small graph, how many builders and Sprout chats are at work, and how many
 * people are here, for the whole organization and never whose. The hub says
 * the numbers on the reader's own stream; a press opens the card with the
 * day. It gives way to everything else on the bar: it shows the most that
 * fits beside the page's own part, down to the graph alone.
 */
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { HubPulseNow, PulseCard, PulseLine } from '../../../hub/src/pulse/model.ts';
import { HALF_HOURS } from '../../../hub/src/pulse/model.ts';
import { clockText } from '../../../hub/src/web/journal-days.ts';
import { useDismiss } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { get } from '../lib/api.ts';
import { useFrame } from '../lib/frame.ts';
import { hearPerson } from '../lib/person-stream.ts';
import { SproutFace } from './sprout-face.tsx';

/** A bar narrower than this shows the first count alone, and a phone's the graph alone, however much room is left. */
const FULL_LEAST = 1100;
const COUNT_LEAST = 641;
/** A bar taller than this wraps to a second row. */
const ONE_ROW = 64;
/** The graph's height, and the events in two minutes that fill it on a quiet hub, so one lone agent never draws a mountain. */
const HIGH = 18;
const FULL_AT = 120;
/** The bars a phone shows: the newest. */
const PHONE_BARS = 12;
const DAY = { wide: 364, high: 46, step: 7.6, bar: 6 } as const;
/** How often an open card reads again. */
const READ_MS = 30_000;

type Step = 'full' | 'count' | 'graph';
const STEPS: readonly Step[] = ['full', 'count', 'graph'];

/** The last pulse the page heard, so a bar drawn again starts from it. */
let heard: HubPulseNow | undefined;

function useNow(): HubPulseNow | undefined {
  const [now, setNow] = useState(heard);
  useEffect(() => hearPerson('hub', (data) => setNow((heard = JSON.parse(data) as HubPulseNow))), []);
  return now;
}

/** Whether everything on the bar fits in its one row, a page's headline in it whole. */
function fits(bar: HTMLElement): boolean {
  if (bar.offsetHeight > ONE_ROW || bar.scrollWidth > bar.clientWidth) return false;
  const head = bar.querySelector('.tb-page');
  return !head || [head, ...head.querySelectorAll('.td-facts')].every((el) => el.scrollWidth <= el.clientWidth + 1);
}

/** Wears the fullest step that fits, and looks again whenever the bar or a part of it changes size. */
function useStep(pill: React.RefObject<HTMLButtonElement | null>): void {
  const look = useCallback((): void => {
    const el = pill.current;
    const bar = el?.closest('header');
    if (!el || !bar) return;
    const wide = bar.clientWidth;
    const least: Record<Step, number> = { full: FULL_LEAST, count: COUNT_LEAST, graph: 0 };
    for (const step of STEPS) {
      if (wide < least[step]) continue;
      el.dataset['step'] = step;
      if (step === 'graph' || fits(bar)) return;
    }
  }, [pill]);
  // Each page brings its own path and acts, so every draw looks again before it shows.
  useLayoutEffect(look);
  useLayoutEffect(() => {
    const bar = pill.current?.closest('header');
    if (!bar || typeof ResizeObserver === 'undefined') return;
    const seen = new ResizeObserver(look);
    seen.observe(bar);
    for (const part of bar.children) if (part !== pill.current) seen.observe(part);
    return () => seen.disconnect();
  }, [look, pill]);
}

function Graph({ bars }: { readonly bars: readonly number[] }) {
  const top = Math.max(FULL_AT, ...bars);
  return (
    <svg className="hpu-g" width={bars.length * 3 - 1} height={HIGH} aria-hidden="true">
      {bars.map((n, i) => {
        const h = Math.max(1, Math.round((n / top) * HIGH * 10) / 10);
        return <rect key={i} x={i * 3} y={HIGH - h} width={2} height={h} rx={0.5} className={`${i === bars.length - 1 && n > 0 ? 'now' : ''}${i < bars.length - PHONE_BARS ? ' old' : ''}`} />;
      })}
    </svg>
  );
}

const BEE = <Icon name="bee" size={15} />;
const SPROUT = <SproutFace state="resting" size={16} />;
const PEOPLE = <Icon name="users" size={14} />;

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export function HubPulse() {
  const now = useNow();
  return now ? <Pill now={now} /> : null;
}

function Pill({ now }: { readonly now: HubPulseNow }) {
  const [open, setOpen] = useState(false);
  const pill = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  useStep(pill);
  useDismiss(open, useCallback(() => setOpen(false), []), pill, card);
  const counts: { readonly mark: ReactNode; readonly n: number; readonly word: string }[] = [
    { mark: BEE, n: now.builders, word: 'building' },
    { mark: SPROUT, n: now.chats, word: 'chatting' },
    { mark: PEOPLE, n: now.people ?? 0, word: 'here' },
  ].filter((c) => c.n > 0);
  const says = counts.length ? `${count(now.builders, 'builder', 'builders')} at work, ${count(now.chats, 'Sprout chat', 'Sprout chats')}${now.people ? `, ${count(now.people, 'person', 'people')} here` : ''}` : 'quiet';
  return (
    <>
      <button type="button" ref={pill} className={`hpu${open ? ' on' : ''}`} aria-haspopup="dialog" aria-expanded={open} aria-label={`The hub right now: ${says}`} onClick={() => setOpen(!open)}>
        <Graph bars={now.bars} />
        {counts.length ? (
          counts.map((c) => (
            <span key={c.word} className="hpu-c">
              {c.mark}
              <b>{c.n}</b> {c.word}
            </span>
          ))
        ) : (
          <span className="hpu-c">Quiet</span>
        )}
      </button>
      {open ? (
        <div ref={card} className="hpu-card" role="dialog" aria-label="The hub right now" onClick={(e) => (e.target as Element).closest('a') && setOpen(false)}>
          <Card now={now} />
        </div>
      ) : null}
    </>
  );
}

/** How long ago, in one unit. */
function agoWords(at: string): string {
  const m = Math.floor((Date.now() - Date.parse(at)) / 60_000);
  return m < 1 ? 'now' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h`;
}

const DID: Readonly<Record<PulseLine['what'], string>> = { shipped: 'shipped', started: 'started', decided: 'accepted' };

/** A line whose thing the reader may not open says only what kind of thing happened. */
function elsewhere(l: PulseLine): string {
  if (l.what === 'decided') return 'A decision was accepted in another space';
  if (l.what === 'started') return 'A builder started work in another space';
  return `${l.builder ? 'A builder' : 'Someone'} shipped work in another space`;
}

function Day({ card }: { readonly card: PulseCard }) {
  const h24 = useFrame().shell.prefs['dates.clock'] === '24';
  const top = Math.max(1, ...card.today, ...card.yesterday);
  const most = Math.max(...card.today);
  const draw = (days: readonly number[], className: string): ReactNode =>
    days.map((n, i) => {
      const h = Math.max(1, Math.round((n / top) * DAY.high));
      return <rect key={`${className}${i}`} className={className} x={i * DAY.step} y={DAY.high - h} width={DAY.bar} height={h} rx={1} />;
    });
  return (
    <div>
      <div className="hpu-cap">
        <b>Today, against yesterday</b>
        {most > 0 ? <span>busiest at {clockText(card.today.indexOf(most) * 30, h24)}</span> : null}
      </div>
      <svg className="hpu-day" viewBox={`0 0 ${DAY.wide} ${DAY.high}`} width={DAY.wide} height={DAY.high} aria-hidden="true">
        {draw(card.yesterday, 'was')}
        {draw(card.today, 'is')}
      </svg>
      <div className="hpu-ax" aria-hidden="true">
        {(h24 ? ['00:00', '06:00', '12:00', '18:00', '24:00'] : ['12 AM', '6 AM', 'Noon', '6 PM', '12 AM']).map((t, i) => (
          <span key={i}>{t}</span>
        ))}
      </div>
    </div>
  );
}

const EMPTY: Omit<PulseCard, 'now'> = { today: [0], yesterday: Array.from({ length: HALF_HOURS }, () => 0), done: { shipped: 0, decided: 0, answered: 0 }, just: [] };

function Card({ now }: { readonly now: HubPulseNow }) {
  const { data, isError } = useQuery({ queryKey: ['hub-pulse'], queryFn: ({ signal }) => get<PulseCard>('/api/v1/pulse', signal), staleTime: 0, refetchInterval: READ_MS });
  const card = data ?? { now, ...EMPTY };
  const { shipped, decided, answered } = card.done;
  return (
    <>
      <div>
        <h3>The hub right now</h3>
        <div className="hpu-n">
          <div>
            <b>{now.builders}</b>
            <span>{BEE}{now.builders === 1 ? 'builder at work' : 'builders at work'}</span>
          </div>
          <div>
            <b>{now.chats}</b>
            <span>{SPROUT}{now.chats === 1 ? 'Sprout chat' : 'Sprout chats'}</span>
          </div>
          {now.people ? (
            <div>
              <b>{now.people}</b>
              <span>{PEOPLE}people here</span>
            </div>
          ) : null}
        </div>
      </div>
      <Day card={card} />
      <div>
        <div className="hpu-cap">
          <b>So far today</b>
        </div>
        <div>{isError && !data ? 'The day could not be read. It is asked for again in a moment.' : !data ? 'Reading the day.' : shipped + decided + answered ? `${shipped} shipped, ${decided} decided, and ${count(answered, 'question', 'questions')} answered.` : 'Nothing shipped, decided, or answered yet.'}</div>
      </div>
      {card.just.length ? (
        <div>
          <div className="hpu-cap">
            <b>Just now</b>
          </div>
          <ul>
            {card.just.map((l) => (
              <li key={`${l.at}${l.what}`}>
                <time dateTime={l.at}>{agoWords(l.at)}</time>
                <span>
                  {l.thing ? (
                    <>
                      <a href={l.thing.href}>
                        {l.thing.key} {l.thing.title}
                      </a>{' '}
                      {DID[l.what]}
                    </>
                  ) : (
                    elsewhere(l)
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="hpu-ft">
        <span>You see names only where you have access.</span>
        <a href="/orchestrate">Orchestrate ›</a>
      </div>
    </>
  );
}
