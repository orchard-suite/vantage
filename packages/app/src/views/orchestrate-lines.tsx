/**
 * The parts every zoom of Orchestrate repeats (VAN-3180): the legend, a
 * level line with its five counts, a group of lines, an epic as one line,
 * and an item as one line. Each level above the zoom in view stays on the
 * page as one line, and a press on it zooms out to it.
 */
import { Fragment, useState, type ReactNode } from 'react';
import type { ScheduleCard } from '@vantage/layout';
import { GROUP_WORD, GROUPS, type Group } from '@vantage/layout/groups';
import { and, cardOf, hrefTo, marksOf, minutesText, nameOf, partNote, starts, total, type Board, type Counts, type Epic } from './orchestrate-model.ts';
import { GateBtn, SheetBtn, StartBtn } from './orchestrate-acts.tsx';

const color = (g: Group): string => `var(--group-${g})`;

/** The five counts, needs you first; shipped shows a dash where nobody counted it. */
export function Cts({ c }: { readonly c: Counts }) {
  return (
    <>
      {GROUPS.map((g) => {
        const n = g === 'shipped' ? c.shipped : c[g];
        return (
          <span key={g} className={`ct${n ? '' : ' z'}`} style={{ '--c': color(g) } as React.CSSProperties} title={GROUP_WORD[g]}>
            {n === undefined ? '-' : n || '·'}
          </span>
        );
      })}
    </>
  );
}

/** One level as a line: its name, what it holds, its five counts, and its extras. A level above the zoom links out to it. */
export function Lv({ name, small, c, extra, up, href }: { readonly name: ReactNode; readonly small?: string | undefined; readonly c: Counts; readonly extra?: readonly ReactNode[]; readonly up?: boolean | undefined; readonly href?: string | undefined }) {
  const body = (
    <>
      <span className="n">
        <span className="t">{name}</span>
        {small ? <small>{small}</small> : null}
      </span>
      <Cts c={c} />
      <span className="x">
        {(extra ?? []).filter(Boolean).map((x, i) => (
          <span key={i}>{x}</span>
        ))}
      </span>
    </>
  );
  const cls = `oz-lv${up ? ' up' : ''}`;
  return href ? (
    <a className={cls} href={href}>
      {body}
    </a>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** The legend over the board. */
export function Key() {
  return (
    <div className="oz-key">
      {GROUPS.map((g) => (
        <span key={g}>
          <span className="dot" style={{ background: color(g) }} />
          {GROUP_WORD[g]}
        </span>
      ))}
      <span className="sp" />
      <span>A program counts its epics; a sprint, an epic, or a plain list its items. Shipped counts the last 90 days.</span>
    </div>
  );
}

/** A group of lines with its count; past its cap, the rest fold under a press. */
export function Grp({ g, name, rows, cap = 9, empty, right, count = true }: { readonly g: Group; readonly name: string; readonly rows: readonly ReactNode[]; readonly cap?: number; readonly empty: ReactNode; readonly right?: ReactNode; readonly count?: boolean }) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, cap);
  return (
    <section className="oz-grp" style={{ '--c': color(g) } as React.CSSProperties}>
      <h3>
        <span className="dot" style={{ background: color(g) }} />
        {name} {count && g !== 'shipped' ? <span className="kc">{rows.length}</span> : null}
        <span className="sp" />
        {right}
      </h3>
      {rows.length ? (
        <>
          {shown.map((r, i) => (
            <Fragment key={i}>{r}</Fragment>
          ))}
          {rows.length > cap && !all ? (
            <button type="button" className="more" onClick={() => setAll(true)}>
              {rows.length - cap} more
            </button>
          ) : null}
        </>
      ) : (
        <div className="none">{empty}</div>
      )}
    </section>
  );
}

/** An epic's track: what shipped as one bar, then a mark per open part, colored where it stands apart. */
export function Trk({ b, e }: { readonly b: Board; readonly e: Epic }) {
  const done = e.counts.shipped ?? 0;
  const open = e.run.length + e.unread;
  const all = done + open;
  const marks = [...marksOf(b, e), ...Array.from({ length: e.unread }, () => '' as const)].slice(0, 40);
  return (
    <span className="oz-trk" title={`${done} of ${all} parts shipped`}>
      <span className="done" style={{ width: Math.max(4, Math.round((60 * done) / Math.max(1, all))) }} />
      {marks.map((k, i) => (
        <i key={i} className={k} />
      ))}
    </span>
  );
}

const ASKS: Readonly<Record<string, string>> = { answer: 'A question waits on you', review: 'A review waits on you', approve: 'An approval waits on you', rule: 'A ruling waits on you', apply: 'An apply waits on you', start: 'A start waits on you' };

/** The reader's own gate on an epic's parts, the first in run order. */
const gateOf = (b: Board, e: Epic) => e.run.map((c) => b.m.schedule.moves.find((x) => x.key === c.key && x.act !== 'nudge')).find(Boolean);

/** What a list of waits says, each a link where the reader may open it. */
export function Waits({ list }: { readonly list: readonly { readonly key: string; readonly title: string; readonly url?: string }[] }) {
  const shown = list.slice(0, 3);
  return (
    <>
      Waits on{' '}
      {shown.map((w, i) => (
        <Fragment key={w.key}>
          {i ? (i === shown.length - 1 && list.length <= 3 ? ' and ' : ', ') : ''}
          {w.url ? <a href={w.url}>{w.title}</a> : w.title}
        </Fragment>
      ))}
      {list.length > 3 ? `, and ${list.length - 3} more` : ''}
    </>
  );
}

/** An epic as one line (VAN-3180): its place in the lineup, its name, its track, its act, and a line of where it stands. */
export function EpicLine({ b, e, program }: { readonly b: Board; readonly e: Epic; readonly program?: boolean }) {
  const gate = e.group === 'you' ? gateOf(b, e) : undefined;
  const done = e.counts.shipped ?? 0;
  const all = done + e.run.length + e.unread;
  const act = gate ? (
    <GateBtn move={gate} />
  ) : e.sprint ? (
    <span className="tag run">in {e.sprint.title}</span>
  ) : e.walkin ? (
    <span className="tag run">started one item at a time</span>
  ) : e.group === 'shipped' ? (
    <span />
  ) : (
    <StartBtn item={e.stream.key} />
  );
  return (
    <div className="oz-el">
      <span className={`num${e.ord ? '' : ' off'}`}>{e.ord ?? '-'}</span>
      <a className="nm" href={hrefTo(b.m, { at: e.stream.key })}>
        {e.stream.short ?? e.stream.title}
        {program ? <small>{e.program.name}</small> : null}
      </a>
      <Trk b={b} e={e} />
      {act}
      <span className="w">
        <span className="hw">{e.standing.word}</span>
        <span>
          {done} of {all} part{all === 1 ? '' : 's'}
        </span>
        {e.likely ? <span>{minutesText(e.likely)} left</span> : null}
        {e.group === 'waiting' && e.waits.length ? (
          <span className="wait">
            <Waits list={e.waits} />
          </span>
        ) : null}
        {gate ? <span className="you">{ASKS[gate.act]}</span> : null}
      </span>
    </div>
  );
}

/** An item as one line: its key and name, its size, its act, and a line of where it stands; its place where the lines around it are of many. */
export function ItemLine({ b, c, place }: { readonly b: Board; readonly c: ScheduleCard; readonly place?: string }) {
  const n = partNote(b, c);
  const move = b.m.schedule.moves.find((x) => x.key === c.key && x.act !== 'nudge');
  const act =
    starts(c) ? (
      <SheetBtn ask={{ kind: 'stop', on: 'item', key: c.key }} label="Stop" />
    ) : n.group === 'you' && move ? (
      <GateBtn move={move} />
    ) : n.group === 'building' ? (
      <a className="btn" href={c.url ?? hrefTo(b.m, { at: c.key })}>
        Open run
      </a>
    ) : n.group === 'ready' ? (
      <StartBtn item={c.key} />
    ) : (
      <span />
    );
  return (
    <div className="oz-il">
      <a className="nm" href={hrefTo(b.m, { at: c.key })}>
        <span className="k2">{c.key}</span>
        {c.short ?? c.title}
        {place ? <small>{place}</small> : null}
      </a>
      {c.size ? <span className="size">{c.size}</span> : <span />}
      {act}
      <span className="m">
        <span className={n.group === 'you' ? 'you' : n.group === 'waiting' || c.starting?.step === 'failed' ? 'wait' : ''}>{n.says}</span>
      </span>
    </div>
  );
}

/** The open parts of some list in their groups, then what shipped. */
export function PartGroups({ b, cards, shipped }: { readonly b: Board; readonly cards: readonly ScheduleCard[]; readonly shipped: ReactNode }) {
  return (
    <>
      {GROUPS.map((g) =>
        g === 'shipped' ? (
          <Grp key={g} g={g} name={GROUP_WORD[g]} rows={[]} empty={shipped} />
        ) : (
          <Grp key={g} g={g} name={GROUP_WORD[g]} rows={cards.filter((c) => partNote(b, c).group === g).map((c) => <ItemLine key={c.key} b={b} c={c} />)} empty={g === 'building' ? 'Nobody is building here.' : 'None.'} />
        ),
      )}
    </>
  );
}

/** The names of the items that wait on one, as the item zoom says it frees them. */
export function freesOf(b: Board, key: string): string {
  const names = b.programs.flatMap((p) => Object.values(p.cards).filter((c) => c.waitsOn.includes(key)).map((c) => c.short ?? c.title));
  return names.length ? and(names) : 'Nothing';
}

/** What an open part waits on, as names. */
export const waitNames = (b: Board, key: string): string => {
  const c = cardOf(b, key);
  return c && c.waitsOn.length ? and(c.waitsOn.map((k) => nameOf(b, k))) : 'Nothing';
};

export { total };
