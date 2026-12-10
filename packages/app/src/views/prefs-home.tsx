/**
 * Where the reader starts and how the pages they open first behave
 * (VAN-5044 point 5): Home as four cards with a small picture each, the
 * Inbox (shown or not, how it opens, what its badge counts), Today's
 * sections in an order the reader drags with each one on or off, and how
 * My work lays out. Each pick saves at once to the account.
 */
import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { PrefName } from '../../../hub/src/prefs/model.ts';
import { SECTION_WORD, TODAY_SECTIONS, type TodaySection } from '../../../hub/src/prefs/today.ts';
import { LENS_WORD, MINE_LENSES, type MineLens } from '../../../hub/src/prefs/mine.ts';
import { MenuButton, Switch } from '../kit/controls.tsx';
import { Row, Sec } from '../kit/settings.tsx';
import { Mark, Pick, type Saver } from './prefs-kit.tsx';

type Prefs = ViewOf<'prefs'>;

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** One choice of a radio group: its value, its name, and a line that says what it gives. */
type Choice = readonly [value: string, label: string, small: string];

/** A radio group that saves one preference the moment a choice is picked. */
function Radios({ s, name, label, choices, current }: { readonly s: Saver; readonly name: PrefName; readonly label: string; readonly choices: readonly Choice[]; readonly current: string }) {
  return (
    <div className="st-radios" role="radiogroup" aria-label={label}>
      {choices.map(([value, text, small]) => (
        <label key={value}>
          <input type="radio" name={name} value={value} checked={value === current} onChange={() => s.save(name, value)} />
          <span>
            {text}
            <small>{small}</small>
          </span>
        </label>
      ))}
    </div>
  );
}

/** A small picture of what each home gives: Today's stack, the Inbox's list beside its card, My work's columns, a program's page. */
const HOME_PICTURES: Readonly<Record<'today' | 'inbox' | 'mine' | 'space', ReactNode>> = {
  today: (
    <span className="st-hm">
      <i className="a" />
      <i />
      <i style={{ width: '70%' }} />
      <i style={{ width: '55%' }} />
    </span>
  ),
  inbox: (
    <span className="st-hm st-hm-split">
      <span>
        <i className="a" />
        <i />
        <i />
        <i />
      </span>
      <span>
        <i />
        <i style={{ width: '60%' }} />
      </span>
    </span>
  ),
  mine: (
    <span className="st-hm st-hm-cols">
      <span>
        <i className="a" />
        <i />
      </span>
      <span>
        <i />
        <i />
        <i />
      </span>
      <span>
        <i />
      </span>
      <span>
        <i />
        <i />
      </span>
    </span>
  ),
  space: (
    <span className="st-hm">
      <i style={{ width: '50%' }} />
      <i />
      <i />
      <i style={{ width: '80%' }} />
    </span>
  ),
};

function HomeCard({ pic, label, small, on, pick }: { readonly pic: ReactNode; readonly label: string; readonly small: string; readonly on: boolean; readonly pick: () => void }) {
  return (
    <button type="button" className="st-home" aria-pressed={on} onClick={pick}>
      {pic}
      <span className="lbl">
        {label}
        <small>{small}</small>
      </span>
    </button>
  );
}

/** Where you start: the page Vantage opens on from a bookmark or a typed address, on every device. */
export function Start({ m, s }: { readonly m: Prefs; readonly s: Saver }) {
  const start = m.prefs['start.page'];
  const space = start.startsWith('space:') ? m.spaces.find((x) => `space:${x.slug}` === start) : undefined;
  const first = m.spaces[0];
  return (
    <Sec id="start" title="Where you start" lead="The page Vantage opens on when you come from a bookmark or a typed address, on every device.">
      <Row label="Home" small="Today answers what needs you and what is next. Pick another if you live somewhere else." mark={<Mark m={m} s={s} name="start.page" />} />
      <div className="st-homes" role="group" aria-label="Home">
        <HomeCard pic={HOME_PICTURES.today} label="Today" small="Asks first, then the day" on={start === 'today'} pick={() => s.save('start.page', 'today')} />
        <HomeCard pic={HOME_PICTURES.inbox} label="Inbox" small="Every ask, one at a time" on={start === 'inbox'} pick={() => s.save('start.page', 'inbox')} />
        <HomeCard pic={HOME_PICTURES.mine} label="My work" small="Now, this week, next, later" on={start === 'mine'} pick={() => s.save('start.page', 'mine')} />
        {first ? <HomeCard pic={HOME_PICTURES.space} label="A program" small={space ? space.name : 'Its space opens first'} on={start.startsWith('space:')} pick={() => (space ? undefined : s.save('start.page', `space:${first.slug}`))} /> : null}
      </div>
      {space ? (
        <Row label="Which program" small="The space that opens first.">
          <span className="st-pick">
            <MenuButton label={space.name} ariaLabel="Which program" items={m.spaces.map((x) => ({ label: x.name, value: `space:${x.slug}`, checked: `space:${x.slug}` === start }))} onPick={(v) => s.save('start.page', v)} />
          </span>
        </Row>
      ) : null}
    </Sec>
  );
}

const VIEWS: readonly Choice[] = [
  ['inbox', 'List and card', 'The list on the left, the ask you picked on the right.'],
  ['focus', 'Focus', 'One ask fills the page. Answer it and the next comes.'],
  ['list', 'List', 'Rows only. Open one to answer it.'],
];

/** The Inbox: whether the rail shows it, how it opens, and what its badge counts. */
export function Inbox({ m, s }: { readonly m: Prefs; readonly s: Saver }) {
  const p = m.prefs;
  const shown = p['rail.inbox'] !== 'hide';
  const d = m.desk;
  return (
    <Sec id="inbox" title="Inbox" lead="Where asks land: approvals, answers, decisions, and moves only you can make.">
      <Row label="Show the Inbox" small="Turn it off and asks live on Today alone." mark={<Mark m={m} s={s} name="rail.inbox" />}>
        <Switch on={shown} label="Show the Inbox" onFlip={(on) => s.save('rail.inbox', on ? 'show' : 'hide')} />
      </Row>
      {shown ? (
        <Row label="In the rail" small="Only while something waits hides it when nothing does.">
          <Pick s={s} name="rail.inbox" label="Inbox in the rail" options={[['show', 'Always'], ['badged', 'Only while something waits']]} current={p['rail.inbox']} />
        </Row>
      ) : null}
      <Row label="How it opens" small="A phone opens one ask at a time whatever this says." mark={<Mark m={m} s={s} name="inbox.view" />}>
        <Radios s={s} name="inbox.view" label="How the Inbox opens" choices={VIEWS} current={p['inbox.view']} />
      </Row>
      <Row label="What the badge counts" small={d ? `Upkeep is the ${plural(d.upkeep, 'check', 'checks')} the hub noticed, which an agent can often do for you.` : 'Upkeep is the checks the hub noticed, which an agent can often do for you.'} mark={<Mark m={m} s={s} name="badge.counts" />}>
        <Radios
          s={s}
          name="badge.counts"
          label="What the badge counts"
          choices={[
            ['asks', 'Real asks only', d ? `${d.asks} now: things only you can answer.` : 'Things only you can answer.'],
            ['all', 'Asks and upkeep', d ? `${d.asks + d.upkeep} now.` : 'Every row in the Inbox.'],
          ]}
          current={p['badge.counts']}
        />
      </Row>
    </Sec>
  );
}

/** Today's sections in the reader's order, those they never placed at their default place. */
function arranged(order: readonly TodaySection[]): TodaySection[] {
  const placed = [...new Set(order)];
  return [...placed, ...TODAY_SECTIONS.filter((x) => !placed.includes(x))];
}

/** The list with one section moved to a place. */
function moved(list: readonly TodaySection[], what: TodaySection, to: number): TodaySection[] {
  const rest = list.filter((x) => x !== what);
  rest.splice(Math.max(0, Math.min(to, rest.length)), 0, what);
  return rest;
}

/** Today's sections: drag one by its grip (or press its grip and use the arrow keys) to move it, and switch any off. */
export function TodayOrder({ m, s }: { readonly m: Prefs; readonly s: Saver }) {
  const pref = m.prefs['today.sections'];
  const [order, setOrder] = useState(() => arranged(pref.order));
  const [held, setHeld] = useState<TodaySection | null>(null);
  const ol = useRef<HTMLOListElement>(null);
  const save = (next: readonly TodaySection[], hidden: readonly TodaySection[]): void => s.save('today.sections', { order: [...next], hidden: [...hidden] });
  /** The place a pointer at y falls on: before the first row whose middle is below it. */
  const placeAt = (y: number): number => {
    const rows = [...(ol.current?.children ?? [])];
    const at = rows.findIndex((r) => {
      const b = r.getBoundingClientRect();
      return y < b.top + b.height / 2;
    });
    return at < 0 ? rows.length - 1 : at;
  };
  const down = (e: PointerEvent<HTMLButtonElement>, x: TodaySection): void => {
    // The grip moves a row; it never starts a text selection.
    e.preventDefault();
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
    setHeld(x);
  };
  const move = (e: PointerEvent<HTMLButtonElement>): void => {
    if (held) setOrder((o) => moved(o, held, placeAt(e.clientY)));
  };
  const up = (): void => {
    if (!held) return;
    setHeld(null);
    if (order.join() !== arranged(pref.order).join()) save(order, pref.hidden);
  };
  const key = (e: KeyboardEvent<HTMLButtonElement>, x: TodaySection): void => {
    const by = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (!by) return;
    e.preventDefault();
    const next = moved(order, x, order.indexOf(x) + by);
    if (next.join() === order.join()) return;
    setOrder(next);
    save(next, pref.hidden);
  };
  return (
    <Sec id="today" title="Today" lead="Drag to reorder. Turn off what you never read." act={<Mark m={m} s={s} name="today.sections" />}>
      <ol className="st-order" ref={ol}>
        {order.map((x) => {
          const on = !pref.hidden.includes(x);
          return (
            <li key={x} data-on={on} {...(held === x ? { 'data-held': true } : {})}>
              <button type="button" className="grip" aria-label={`Move ${SECTION_WORD[x]}`} title="Drag, or use the arrow keys" onPointerDown={(e) => down(e, x)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={(e) => key(e, x)}>
                <svg viewBox="0 0 8 14" width="8" height="14" aria-hidden="true">
                  {[2, 7, 12].flatMap((cy) => [<circle key={`a${cy}`} cx="1.5" cy={cy} r="1.3" />, <circle key={`b${cy}`} cx="6.5" cy={cy} r="1.3" />])}
                </svg>
              </button>
              <span>{SECTION_WORD[x]}</span>
              <Switch on={on} label={SECTION_WORD[x]} onFlip={(show) => save(order, show ? pref.hidden.filter((h) => h !== x) : [...pref.hidden, x])} />
            </li>
          );
        })}
      </ol>
    </Sec>
  );
}

const LENS_SMALL: Readonly<Record<MineLens, string>> = { when: 'Now, this week, next, later.', move: 'You, your agents, others, nobody.', program: 'One column per program you work in.' };

/** My work: the lens it opens in. */
export function MineLens({ m, s }: { readonly m: Prefs; readonly s: Saver }) {
  return (
    <Sec id="mine" title="My work" lead="Your items across every program, by when they land.">
      <Row label="Lay it out by" small="You can switch on the page too. This is where it starts." mark={<Mark m={m} s={s} name="mine.lens" />}>
        <Radios s={s} name="mine.lens" label="Lay My work out by" choices={MINE_LENSES.map((l) => [l, LENS_WORD[l], LENS_SMALL[l]] as const)} current={m.prefs['mine.lens']} />
      </Row>
    </Sec>
  );
}
