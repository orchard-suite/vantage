/**
 * Where the reader starts and how the pages they open first behave
 * (VAN-5044 point 5): Home as four cards with a small picture each, the
 * Inbox (shown or not, how it opens, what its badge counts), Today's
 * sections in an order the reader drags with each one on or off, and how
 * Orchestrate groups the work. Each pick saves at once to the account.
 */
import type { ReactNode } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { TodayWidgets } from '../../../hub/src/prefs/today.ts';
import { SIZE_WORD, TODAY_KINDS, WIDGETS, sizeOf } from '../../../hub/src/widgets/kinds.ts';
import { GROUP_WORD, WORK_GROUPS, type WorkGroup } from '../../../hub/src/prefs/orchestrate.ts';
import { MenuButton, Switch } from '../kit/controls.tsx';
import { Row, Sec } from '../kit/settings.tsx';
import { Mark, Pick, Radios, type Choice, type Saver } from './prefs-kit.tsx';

type Prefs = ViewOf<'prefs'>;

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** A small picture of what each home gives: Today's stack, the Inbox's list beside its card, Orchestrate's columns, a program's page. */
const HOME_PICTURES: Readonly<Record<'today' | 'inbox' | 'orchestrate' | 'space', ReactNode>> = {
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
  orchestrate: (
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
        <HomeCard pic={HOME_PICTURES.orchestrate} label="Orchestrate" small="All the work, as a map or a list" on={start === 'orchestrate'} pick={() => s.save('start.page', 'orchestrate')} />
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

/** Today's widgets: switch any off, and pick how much each shows; the hub places them (VAN-5058 point 4). */
export function TodayWidgetsPref({ m, s }: { readonly m: Prefs; readonly s: Saver }) {
  const pref = m.prefs['today.widgets'];
  const save = (next: TodayWidgets): void => s.save('today.widgets', { hidden: [...next.hidden], sizes: { ...next.sizes }, shown: [...next.shown] });
  return (
    <Sec id="today" title="Today" lead="Turn off what you never read, and pick how much each part shows. Today places them." act={<Mark m={m} s={s} name="today.widgets" />}>
      <ol className="st-order">
        {TODAY_KINDS.map((k) => {
          const w = WIDGETS[k];
          const on = !pref.hidden.includes(k);
          const size = sizeOf(k, pref.sizes[k]);
          return (
            <li key={k} data-on={on}>
              <span>
                {w.name}
                <small>{w.shows[size]}</small>
              </span>
              {w.sizes.length > 1 ? (
                <span className="wg-sz" role="radiogroup" aria-label={`How much ${w.name} shows`}>
                  {w.sizes.map((z) => (
                    <button key={z} type="button" role="radio" aria-checked={z === size} title={w.shows[z]} disabled={!on} onClick={() => save({ ...pref, sizes: { ...pref.sizes, [k]: z } })}>
                      {SIZE_WORD[z]}
                    </button>
                  ))}
                </span>
              ) : null}
              <Switch on={on} label={w.name} onFlip={(show) => save({ ...pref, hidden: show ? pref.hidden.filter((h) => h !== k) : [...pref.hidden, k] })} />
            </li>
          );
        })}
      </ol>
    </Sec>
  );
}

const GROUP_SMALL: Readonly<Record<WorkGroup, string>> = { program: 'What each program holds.', state: 'What needs you, is building, is ready, waits, or is set aside.', when: 'Now, this week, next, later.' };
const GROUPINGS: readonly Choice[] = WORK_GROUPS.map((g) => [g, GROUP_WORD[g], GROUP_SMALL[g]]);

/** Orchestrate: how its map and its List group the open work when they open. */
export function OrchestratePref({ m, s }: { readonly m: Prefs; readonly s: Saver }) {
  return (
    <Sec id="orchestrate" title="Orchestrate" lead="All the open work, as a map and as a list. You can switch on the page too, and it keeps what you pick.">
      <Row label="Group the map by" small="How its tiles sit together." mark={<Mark m={m} s={s} name="orchestrate.map" />}>
        <Radios s={s} name="orchestrate.map" label="Group the map by" choices={GROUPINGS} current={m.prefs['orchestrate.map']} />
      </Row>
      <Row label="Group the List by" small="How its rows sit together." mark={<Mark m={m} s={s} name="orchestrate.list" />}>
        <Radios s={s} name="orchestrate.list" label="Group the List by" choices={GROUPINGS} current={m.prefs['orchestrate.list']} />
      </Row>
    </Sec>
  );
}
