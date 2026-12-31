/**
 * The rows of the work list (VAN-5073): one grid, so every column lines up
 * down the whole list and gives its width to the title as the list
 * narrows. The columns' names stay on top, and sort by a press; a group's
 * head stays under them. A row opens beside the list, a box picks it, and
 * Shift picks the run between. In the lineup's order a row drags to its
 * place.
 */
import { Fragment, useEffect, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react';
import type { WorkRow } from '../../../../hub/src/web/orchestrate-work-model.ts';
import { COLUMN_WORD, daySentence, FEW, MANY, type Column, type SortBy, type Stand } from '../../../../hub/src/web/worklist-model.ts';
import { send } from '../../lib/api.ts';
import { WriteError } from '../../kit/controls.tsx';
import { Icon } from '../../kit/icon.tsx';
import { Ring } from '../../kit/marks.tsx';
import { useStart } from '../start-ask.tsx';
import { useOz } from '../orchestrate-kit.tsx';
import { isNarrowed } from '../orchestrate-model.ts';
import { picks, usePicks } from '../orchestrate-visit.ts';
import { End, endsOf, Fact, RowRing, TypeMark, Under, usePlainStart } from './cells.tsx';
import { groupName, type ListGroup } from './model.ts';
import { useWorkList } from './kit.tsx';

/** How wide each fact is, in a list short of room and in one with plenty; the title takes the rest. */
type Room = readonly [least: number, most: number];
const WIDTH: Readonly<Partial<Record<Column, Room>>> = { state: [96, 112], askers: [80, 130], left: [80, 96], program: [72, 112], plan: [72, 150], epic: [80, 170], priority: [72, 76], size: [72, 88], asker: [72, 120], asked: [72, 80], created: [60, 68], updated: [60, 72] };
const FACT: Room = [72, 104];

const PILL: Readonly<Partial<Record<Stand, string>>> = { you: 'moving', ready: 'ready', blocked: 'blocked', moving: 'moving', incoming: 'moving' };
const ASKS: Readonly<Partial<Record<Stand, string>>> = { blocked: 'Start what is in the way first.', incoming: 'Accept, decline, or mark a duplicate.' };

export interface GridAt {
  readonly peek: string | undefined;
  readonly open: (href: string) => void;
  readonly picking: boolean;
  /** The list is too narrow for the facts, so a row is its key, its title, and its act. */
  readonly narrow: boolean;
  /** The list is short of room, so each fact takes the least it can. */
  readonly tight: boolean;
}

interface Spot {
  readonly key: string;
  readonly side: 'before' | 'after';
}

export function Grid({ peek, open, picking, narrow, tight }: GridAt) {
  const { p, v, n, today, go, run } = useOz();
  const { shape, model, draw, phone, narrow: filter } = useWorkList();
  const on = usePicks();
  const [all, setAll] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => setAll(new Set()), [v.view, shape.group]);
  const last = useRef<string>(undefined);
  const [spot, setSpot] = useState<Spot | null>(null);
  const lineup = shape.sort === 'lineup';
  const drags = lineup && !shape.turned && p.steer !== undefined && !phone;
  const facts = narrow || phone ? [] : shape.cols.filter((c) => c !== 'type');
  const typed = shape.cols.includes('type') && !phone;
  const keys = model.groups.flatMap((g) => g.rows.flatMap((r) => (r.off ? [] : [r.key])));
  const every = keys.length > 0 && keys.every((k) => on.has(k));

  const pick = (key: string, run: boolean): void => {
    const [a, b] = [last.current === undefined ? -1 : keys.indexOf(last.current), keys.indexOf(key)];
    if (run && a >= 0) picks.only([...on, ...keys.slice(Math.min(a, b), Math.max(a, b) + 1)]);
    else picks.toggle([key]);
    last.current = key;
  };
  const drop = (e: DragEvent): void => {
    e.preventDefault();
    const key = e.dataTransfer.getData('text/x-item');
    const at = spot;
    setSpot(null);
    if (!key || !at || at.key === key) return;
    // A row under others in no lineup yet goes last in it.
    const place = n.lineup.has(at.key) ? { [at.side]: at.key } : 'last';
    void run('Moving it', async () => void (await send('POST', `/api/v1/steering/${encodeURIComponent(p.steer!)}/lineup`, { item: key, place })));
  };

  const head = (by: SortBy | undefined, text: string) =>
    by === undefined ? (
      <span />
    ) : (
      <button key={by} type="button" className={shape.sort === by ? 'on' : ''} aria-label={`Sort by ${text}`} aria-pressed={shape.sort === by} onClick={() => draw({ sort: by, turned: shape.sort === by && !shape.turned })}>
        {text}
        {shape.sort === by && by !== 'lineup' ? <span aria-hidden="true">{shape.turned ? '↑' : '↓'}</span> : null}
      </button>
    );
  const tracks = ['auto', lineup ? 'auto' : '32px', 'max-content', ...(typed ? ['max-content'] : []), `minmax(${tight ? 130 : 180}px,1fr)`, ...facts.map((c) => `${(WIDTH[c] ?? FACT)[tight ? 0 : 1]}px`), 'max-content'];
  let place = 0;

  return (
    <div className={`wl-grid${picking ? ' picking' : ''}${shape.rows === 'S' ? '' : ' loose'}${tight ? ' tight' : ''}`} {...(phone ? {} : { style: { gridTemplateColumns: tracks.join(' ') } as CSSProperties })} onDrop={drags ? drop : undefined} onDragOver={drags ? (e) => e.preventDefault() : undefined}>
      {phone ? null : (
        <div className="wl-h">
          <Box on={every} label="Pick every item in the list" disabled={!keys.length || p.work?.rest !== undefined} onPick={() => (every ? picks.clear() : picks.only([...on, ...keys]))} />
          {lineup ? head('lineup', 'Place') : <span />}
          {head('key', 'Key')}
          {typed ? head('type', COLUMN_WORD.type) : null}
          {head('title', 'Title')}
          {facts.map((c) => (c === 'forecast' || c === 'parts' || c === 'failed' ? <span key={c} className="wl-hs">{COLUMN_WORD[c]}</span> : head(c, COLUMN_WORD[c])))}
          <span />
        </div>
      )}
      {model.groups.map((g) => {
        const few = shape.group === 'none' ? MANY : FEW;
        const shown = all.has(g.id) ? g.rows : g.rows.slice(0, few);
        return (
          <Fragment key={g.id}>
            {shape.group === 'none' ? null : <GroupHead g={g} />}
            {shown.map((r) => (
              <Row
                key={r.key}
                r={r}
                place={lineup ? ++place : undefined}
                facts={facts}
                typed={typed}
                on={on.has(r.key)}
                peeked={peek === r.href}
                picking={picking}
                open={open}
                pick={pick}
                {...(drags ? { spot: spot?.key === r.key ? spot.side : undefined, over: setSpot } : {})}
              />
            ))}
            {g.head.n > shown.length ? (
              <div className="wl-more">
                <button type="button" className="link" onClick={() => setAll(new Set([...all, g.id]))}>
                  {all.has(g.id) ? 'Reading all' : 'Show all'} {g.head.n.toLocaleString('en-US')}
                </button>
              </div>
            ) : null}
          </Fragment>
        );
      })}
      {v.more ? (
        <div className="wl-more">
          <button type="button" className="link" disabled={p.all !== undefined} onClick={() => go({ all: '1' }, true)}>
            {p.all ? 'Reading the other' : 'Show the other'} {v.more.toLocaleString('en-US')}
          </button>
        </div>
      ) : null}
      {model.reading ? <p className="wl-empty">Reading the work…</p> : !model.groups.length && !v.error ? (
        <p className="wl-empty">
          {isNarrowed(v) ? (
            <>
              Nothing matches.{' '}
              <button type="button" className="link" onClick={() => filter('')}>
                Clear the filters
              </button>
            </>
          ) : (
            'Nothing here right now.'
          )}
        </p>
      ) : null}
    </div>
  );
}

/** A box that picks. */
function Box({ on, label, disabled, onPick }: { readonly on: boolean; readonly label: string; readonly disabled?: boolean; readonly onPick: (run: boolean) => void }) {
  return (
    <span className="wl-box">
      <button
        type="button"
        role="checkbox"
        aria-checked={on}
        aria-label={label}
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation();
          onPick(e.shiftKey);
        }}
      />
    </span>
  );
}

function GroupHead({ g }: { readonly g: ListGroup }) {
  const { p, n, today } = useOz();
  const { shape } = useWorkList();
  const by = shape.group;
  const name = groupName(p, n, by, g.id, today);
  const count = <span className="n">{g.head.n.toLocaleString('en-US')}</span>;
  if (by === 'start') {
    const at = g.id as Stand;
    return (
      <div className="wl-g" role="heading" aria-level={2}>
        <span className={`wl-pill ${PILL[at] ?? ''}`}>{name}</span>
        {count}
        {ASKS[at] ? <span>{ASKS[at]}</span> : null}
      </div>
    );
  }
  if (by === 'day' && g.id)
    return (
      <div className="wl-g" role="heading" aria-level={2}>
        <b className="wl-day">{name}</b>
        <span>{daySentence(g.head, p.work?.me)}</span>
      </div>
    );
  const epic = by === 'epic' && g.id ? p.work?.epics.find((e) => e.key === g.id) : undefined;
  return (
    <div className="wl-g" role="heading" aria-level={2}>
      {by === 'epic' && g.id ? (
        <>
          <Ring cls="not-started" look="planned" />
          {epic ? (
            <a className="n" href={epic.href}>
              {g.id}
            </a>
          ) : (
            <span className="n">{g.id}</span>
          )}
        </>
      ) : null}
      <b>{name}</b>
      {count}
      {by === 'epic' && g.id && g.head.can ? <span>{g.head.can.toLocaleString('en-US')} can start now</span> : null}
    </div>
  );
}

interface RowAt {
  readonly r: WorkRow;
  /** Its place in the lineup's order, from one. */
  readonly place: number | undefined;
  readonly facts: readonly Column[];
  readonly typed: boolean;
  readonly on: boolean;
  readonly peeked: boolean;
  readonly picking: boolean;
  readonly open: (href: string) => void;
  readonly pick: (key: string, run: boolean) => void;
  /** Where a row dragged over this one would land, and the way to say so; absent where the list keeps another order. */
  readonly spot?: Spot['side'] | undefined;
  readonly over?: (s: Spot | null) => void;
}

function Row({ r, place, facts, typed, on, peeked, picking, open, pick, spot, over }: RowAt) {
  const { n } = useOz();
  const { shape, phone } = useWorkList();
  const go = useStart(r.key, usePlainStart(r.key));
  const ends = endsOf(r);
  const show = (): void => (r.off ? undefined : open(r.href));
  const press = (e: MouseEvent): void => {
    const t = e.target as HTMLElement;
    const title = t.closest('a.t');
    if (t.closest('a,button,input,label,.wl-ask') && !title) return;
    // A press with a key held opens the item's own page, as any link does.
    if (title && (e.metaKey || e.ctrlKey || e.shiftKey || r.off)) return;
    e.preventDefault();
    if (phone && picking && !r.off) return pick(r.key, false);
    if (e.shiftKey && !r.off) return pick(r.key, true);
    show();
  };
  const keys = (e: KeyboardEvent): void => {
    if (e.target !== e.currentTarget || r.off || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'x' || e.key === ' ') pick(r.key, e.shiftKey);
    else if (e.key === 'Enter' && !peeked) show();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const drags = over
    ? {
        draggable: true,
        onDragStart: (e: DragEvent) => {
          e.dataTransfer.setData('text/x-item', r.key);
          e.dataTransfer.effectAllowed = 'move';
        },
        onDragOver: (e: DragEvent<HTMLElement>) => {
          e.preventDefault();
          const box = e.currentTarget.getBoundingClientRect();
          over({ key: r.key, side: e.clientY < box.top + box.height / 2 ? 'before' : 'after' });
        },
        onDragEnd: () => over(null),
      }
    : {};
  const epic = shape.rows === 'S' || shape.group === 'epic' || !r.epic ? undefined : (n.epic.get(r.epic) ?? r.epic);
  return (
    <>
      <div className={`wl-r${on ? ' picked' : ''}${ends === 'words' ? ' under' : ends === 'none' ? ' noend' : ''}${spot ? ` ${spot}` : ''}`} data-key={r.key} {...(r.off ? {} : { 'data-peek': r.href, tabIndex: 0 })} {...(peeked ? { 'aria-current': 'true' as const } : {})} onClick={press} onKeyDown={keys} {...drags}>
        {r.off ? <span className="wl-box" /> : <Box on={on} label={`Pick ${r.key}`} onPick={(run) => pick(r.key, run)} />}
        {place === undefined ? (
          <span className="wl-ring">
            <RowRing r={r} />
          </span>
        ) : (
          <span className="wl-grip" {...(over ? { title: 'Drag to move it' } : {})}>
            {over ? <Icon name="grip" size={12} /> : null}
            {place}
          </span>
        )}
        <span className="wl-k">
          {r.key}
          {phone ? <TypeMark t={r.type} /> : null}
        </span>
        {typed ? (
          <span className="wl-ty">
            <TypeMark t={r.type} />
          </span>
        ) : null}
        <span className="wl-t">
          <a className="t" href={r.href} tabIndex={r.off ? 0 : -1} draggable={false}>
            {r.title}
          </a>
          <Under r={r} epic={epic} queued={shape.cols.includes('left') && !facts.includes('left')} />
        </span>
        {facts.map((c) => (
          <Fact key={c} r={r} c={c} />
        ))}
        <span className="wl-e">
          <End r={r} go={go} open={show} />
        </span>
      </div>
      {go.ask || go.error ? (
        <div className="wl-ask" role="group" aria-label={`Start ${r.key}`}>
          <WriteError text={go.error} />
          {go.ask}
        </div>
      ) : null}
    </>
  );
}
