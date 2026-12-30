/**
 * Your day's Made for you lane: one page is one mark, by its name. Each
 * version made of it is a tick on one line that ends in the newest, with
 * how many. Filled came on its schedule, hollow by a person's press; a dot
 * says the person has not opened it. A page that was due and did not come
 * is red, and the next one due sits past now as a clock.
 */
import type { ReactNode } from 'react';
import type { Activity } from '../../../hub/src/day/activity.ts';
import { Icon, type IconName } from '../kit/icon.tsx';
import { MADE, madeCount, plural } from './day-bits.tsx';
import { between, px, wide, type LaneIn } from './day-lane.ts';

/** A mark's room with its icon alone, and what its icon and ends take beside its words. */
const ICON_W = 24;
const ENDS = 24;
/** The room a mark's count takes, for as many digits as it has; none for one alone. */
const countRoom = (n: number): number => (n > 1 ? wide(`×${n}`) : 0);
/** The least room a mark's name is worth drawing in. */
const NAME_W = 60;
/** Two pages made this near each other share one mark, with how many. */
const TOGETHER = 12;
/** How far a mark's left edge sits before its time, and the room between two marks. */
const LEAD = 4;
const GAP = 5;

/** The versions of one page, oldest first; what did not come, and what is due, each stand alone. */
export function pagesOf(made: readonly Activity[]): Activity[][] {
  const by = new Map<string, Activity[]>();
  for (const a of [...made].sort((p, q) => Date.parse(p.at) - Date.parse(q.at))) {
    const key = a.missed || a.due ? a.id : (a.group ?? a.id);
    by.set(key, [...(by.get(key) ?? []), a]);
  }
  return [...by.values()];
}

/** The lane's line under its name: what the person has not opened, and what did not run. */
export function madeSub(made: readonly Activity[]): ReactNode {
  const pages = pagesOf(made);
  const fresh = pages.filter((p) => p.at(-1)!.unread).length;
  const missed = made.filter((a) => a.missed).length;
  const came = pages.filter((p) => !p[0]!.missed && !p[0]!.due).length;
  return (
    <>
      {fresh ? <b className="t-pink">{fresh} new</b> : plural(came, 'page')}
      {missed ? ` · ${missed} did not run` : ''}
    </>
  );
}

/** A page's name on the lane: a journal by its name alone, since its mark counts how often it was written. */
const nameOf = (a: Activity): string => (a.made === 'journal' ? 'Your journal' : a.title);

/** One mark on the lane: a page and its versions, or a few pages made at one time. */
interface Mark {
  readonly pages: Activity[][];
  readonly a: Activity;
  readonly n: number;
  readonly least: number;
  readonly at: number;
  readonly name: string;
  readonly icon: IconName;
  left: number;
  w: number;
}

const iconOf = (a: Activity): IconName => (a.missed ? 'close' : a.due ? 'clock' : MADE[a.made ?? 'delivery'].icon);

/** The day's pages as marks, in time order; pages that came at one time, and look one way, are one. */
function marksOf(made: readonly Activity[], l: LaneIn): Mark[] {
  const at = (a: Activity): number => Math.max(0, l.x(l.min(a.at)) - (a.due ? 0 : LEAD));
  const look = (a: Activity): string => (a.missed ? 'missed' : a.due ? 'due' : (a.made ?? 'delivery'));
  const groups: Activity[][][] = [];
  for (const page of pagesOf(made).sort((p, q) => Date.parse(p.at(-1)!.at) - Date.parse(q.at(-1)!.at))) {
    const a = page.at(-1)!;
    const near = groups.findLast((g) => look(g[0]!.at(-1)!) === look(a) && at(a) - at(g[0]!.at(-1)!) < TOGETHER);
    if (near) near.push(page);
    else groups.push([page]);
  }
  return groups.map((pages): Mark => {
    const a = pages.at(-1)!.at(-1)!;
    const many = pages.length > 1;
    const n = many ? pages.length : madeCount(pages[0]!);
    const least = ICON_W + countRoom(n);
    const name = !many ? nameOf(a) : a.missed ? 'did not run' : a.due ? 'due' : a.made === 'showcase' ? 'showcases' : 'pages';
    return { pages, a, n, least, at: at(pages[0]!.at(-1)!), name, icon: iconOf(a), left: 0, w: least };
  });
}

/** What a mark of a few pages says, whole. */
const manyOf = (m: Mark, l: LaneIn): string => `${m.n} ${m.a.missed ? 'jobs did not run' : m.a.due ? 'jobs are due' : `${m.name} were made`}, ${between(m.pages.map((p) => p.at(-1)!), l)}`;

function wordOf(items: readonly Activity[], l: LaneIn): string {
  const a = items.at(-1)!;
  if (a.missed) return `Did not run: ${a.title}, ${l.clock(a.at)}`;
  if (a.due) return `Next due: ${a.title}, ${l.clock(a.at)}`;
  const n = madeCount(items);
  return `${MADE[a.made ?? 'delivery'].word}: ${a.title}, ${n > 1 ? `made ${n} times, ${between(items, l)}` : l.clock(a.at)}${a.hand ? ', by hand' : ''}${a.unread ? ', not opened yet' : ''}`;
}

export function madeLane({ made, l }: { readonly made: readonly Activity[]; readonly l: LaneIn }): ReactNode {
  const marks = marksOf(made, l);
  // From the right: each mark says its name where the next one leaves it room, and moves back only when even its icon would not fit.
  let next = l.width;
  for (const p of [...marks].reverse()) {
    p.left = Math.max(0, Math.min(p.at, next - p.least));
    const room = next - p.left;
    const full = ENDS + wide(p.name) - 8 + countRoom(p.n);
    p.w = p.a.due || room < Math.min(full, NAME_W + p.least) ? p.least : Math.min(full, room);
    next = p.left - GAP;
  }
  return (
    <div className="rb-track rb-made" style={{ width: px(l.width) }}>
      {marks.flatMap(({ pages, left }) =>
        pages.flatMap((items) => {
          const a = items.at(-1)!;
          const from = l.x(l.min(items[0]!.at)) + 6;
          return items.length < 2 || left <= from
            ? []
            : [
                <i key={`r:${a.id}`} className="rb-rng" aria-hidden="true" style={{ left: px(from), width: px(left - from) }} />,
                ...items.slice(0, -1).map((v) => <i key={`v:${v.id}`} className="rb-tk" aria-hidden="true" style={{ left: px(l.x(l.min(v.at)) + 6) }} />),
              ];
        }),
      )}
      {marks.map((m) => {
        const { pages, a, n, left, w, least } = m;
        const items = pages[0]!;
        const fresh = pages.some((p) => p.at(-1)!.unread);
        const props = pages.length > 1 ? l.mark(`pages:${a.id}`, pages.map((p) => p.at(-1)!), manyOf(m, l)) : l.mark(items.length === 1 ? a.id : `made:${a.id}`, items, wordOf(items, l));
        return (
          <button key={a.id} type="button" className={`rb-mp${a.missed ? ' miss' : a.due ? ' due' : pages.every((p) => p.at(-1)!.hand) ? ' hand' : ''}${fresh ? ' m-new' : ''}`} style={{ left: px(left), width: px(w) }} {...props}>
            <Icon name={m.icon} size={12} />
            {pages.length > 1 ? <b>{n}</b> : null}
            {w > least ? <span>{m.name}</span> : null}
            {pages.length === 1 && n > 1 ? <b>×{n}</b> : null}
          </button>
        );
      })}
    </div>
  );
}
