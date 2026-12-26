/**
 * What Orchestrate's zooms read from one page model (VAN-3180, VAN-0032):
 * each epic with its group, its place in the lineup, its sprint, and what
 * it waits on; the counts of each level line; the one sentence; and the
 * number each stop of the loop shows. Pure, so every zoom and look reads
 * the same words from the same rule.
 */
import type { OrchestrateZoom, Stop, ZoomLane } from '../../../hub/src/web/orchestrate-zoom.ts';
import type { ZoomSprint } from '../../../hub/src/tracking/zoom-read.ts';
import type { ScheduleCard, ScheduleMove, ScheduleProgram } from '@vantage/layout';
import { cardGroup, countOf, epicStand, minutesText, startingWords, sumOf, waitsOutside, yourKeys, type Counts, type EpicStand, type Group, type OpenGroup } from '@vantage/layout/groups';

export { minutesText };

/** One epic as its line draws it. */
export interface Epic extends EpicStand {
  /** Its place in the lineup in view, from 1. */
  readonly ord?: number;
  /** The running sprint its open parts are planned in. */
  readonly sprint?: ZoomSprint;
  /** Building with no sprint: a builder took it one item at a time. */
  readonly walkin: boolean;
  /** What its open parts wait on outside it, by key and name. */
  readonly waits: readonly { readonly key: string; readonly title: string; readonly url?: string }[];
}

/** Everything a zoom draws, read once. */
export interface Board {
  readonly m: OrchestrateZoom;
  readonly yours: ReadonlySet<string>;
  /** The epics of every place that keeps a roadmap. */
  readonly epics: readonly Epic[];
  /** Every top item with parts, one in a plain list among them: what the zoom to one thing reads. */
  readonly tops: readonly Epic[];
  /** Each place's line, by id. */
  readonly lanes: ReadonlyMap<string, ZoomLane>;
  readonly programs: readonly ScheduleProgram[];
}

const byEnd = (a: ZoomSprint, b: ZoomSprint): number => (a.end ?? '9999').localeCompare(b.end ?? '9999') || a.key.localeCompare(b.key);

export function boardOf(m: OrchestrateZoom): Board {
  const d = m.schedule;
  const yours = yourKeys(d);
  const order = new Map((m.lineup?.keys ?? []).map((k, i) => [k, i + 1]));
  const running = m.sprints.filter((s) => s.state === 'running');
  const lanes = new Map(m.lanes.map((l) => [l.id, l]));
  const tops = d.programs.flatMap((p) =>
    p.streams.map((s): Epic => {
      const e = epicStand(d, p, s, yours);
      const sprint = running.find((x) => e.run.some((c) => c.plan === x.key));
      const seen = new Set<string>();
      const waits = waitsOutside(d, p, s.key).flatMap((c) => (seen.has(c.key) ? [] : (seen.add(c.key), [{ key: c.key, title: c.title ?? c.key, ...(c.url ? { url: c.url } : {}) }])));
      const ord = order.get(s.key);
      return { ...e, ...(ord ? { ord } : {}), ...(sprint ? { sprint } : {}), walkin: e.group === 'building' && !sprint, waits };
    }),
  );
  return { m, yours, tops, epics: tops.filter((e) => lanes.get(e.program.id)?.roadmap !== false), lanes, programs: d.programs };
}

/** A place that keeps no roadmap: its work is plain lists, read in items and never in epics. */
export const plain = (b: Board, lane: string): boolean => b.lanes.get(lane)?.roadmap === false;

/** A place's open work a builder takes, in the order it runs. */
export const cardsIn = (b: Board, lane: string): ScheduleCard[] => Object.values(b.programs.find((p) => p.id === lane)?.cards ?? {}).sort((x, y) => x.start - y.start || x.rank - y.rank);

/** Every open item of a place, of any type but its sprints, which are said apart. */
export const openIn = (b: Board, lane: string): number => Math.max(0, (b.programs.find((p) => p.id === lane)?.open ?? 0) - b.m.sprints.filter((s) => s.lane === lane && s.state !== 'closed').length);

/** The epics of one place, or of all. */
export const epicsIn = (b: Board, lane?: string): Epic[] => b.epics.filter((e) => !lane || e.program.id === lane);

/** Lineup first, then the fewest parts left. */
export const byLineup = (a: Epic, b: Epic): number => (a.ord ?? 1e6) - (b.ord ?? 1e6) || a.counts.you + a.counts.building + a.counts.ready + a.counts.waiting - (b.counts.you + b.counts.building + b.counts.ready + b.counts.waiting) - (a.unread - b.unread);

/** A place's counts: its epics by group, and the epics it shipped lately; its items where it keeps plain lists. */
export function laneCounts(b: Board, lane: string): Counts {
  if (plain(b, lane)) return countOf(cardsIn(b, lane).map((c) => cardGroup(c, b.yours)), b.lanes.get(lane)?.shipped ?? 0);
  const open = epicsIn(b, lane).filter((e) => e.group !== 'shipped');
  return countOf(open.map((e) => e.group as OpenGroup), b.lanes.get(lane)?.shipped ?? 0);
}

/** The epics of some places by group, or of every place drawn. Plain lists count items, so they are never added to epics. */
export const allCounts = (b: Board, lanes: readonly string[] = b.m.lanes.map((l) => l.id)): Counts => sumOf(lanes.filter((id) => !plain(b, id)).map((id) => laneCounts(b, id)));

/** The items of some plain lists by group. */
export const plainCounts = (b: Board, lanes: readonly string[]): Counts => sumOf(lanes.map((id) => laneCounts(b, id)));

/** The open parts of a sprint by group, with its shipped parts. */
export function sprintCountsOf(b: Board, s: ZoomSprint): Counts {
  return countOf(sprintCards(b, s.key).map((c) => cardGroup(c, b.yours)), s.shipped);
}

/** The open parts a sprint holds, in the order they run. */
export const sprintCards = (b: Board, key: string): ScheduleCard[] =>
  b.programs.flatMap((p) => Object.values(p.cards).filter((c) => c.plan === key)).sort((x, y) => x.start - y.start || x.rank - y.rank);

/** How many things a count holds. */
export const total = (c: Counts): number => c.you + c.building + c.ready + c.waiting + (c.shipped ?? 0);

/** The sprints of some places by state, as a level line says them. */
export function sprintWords(list: readonly ZoomSprint[]): string {
  const n = (s: ZoomSprint['state']): number => list.filter((x) => x.state === s).length;
  const run = n('running');
  return `${run} sprint${run === 1 ? '' : 's'} running · ${n('draft')} draft · ${n('closed')} closed`;
}

export const sprintsOf = (b: Board, lane?: string): ZoomSprint[] => b.m.sprints.filter((s) => !lane || s.lane === lane);
export const runningOf = (b: Board, lane?: string): ZoomSprint[] => sprintsOf(b, lane).filter((s) => s.state === 'running').sort(byEnd);
export const draftsOf = (b: Board, lane?: string): ZoomSprint[] => sprintsOf(b, lane).filter((s) => s.state === 'draft').sort(byEnd);

/** Which other places' epics wait on work in this place, by place name and count. */
export function waitedOnBy(b: Board, lane: string): { readonly from: string; readonly n: number }[] {
  const here = b.programs.find((p) => p.id === lane);
  if (!here) return [];
  const by = new Map<string, Set<string>>();
  for (const e of b.epics)
    if (e.program.id !== lane && e.group !== 'shipped')
      for (const w of e.waits)
        if (here.cards[w.key] || here.streams.some((s) => s.key === w.key)) {
          const set = by.get(e.program.name) ?? new Set<string>();
          set.add(e.stream.key);
          by.set(e.program.name, set);
        }
  return [...by].map(([from, set]) => ({ from, n: set.size }));
}

/** A start under way: its builder is coming, or it waits for one. One that failed is not under way. */
export const starts = (c: Pick<ScheduleCard, 'starting'>): boolean => c.starting !== undefined && c.starting.step !== 'failed';

/** Where one open part stands, and its line of words. */
export function partNote(b: Board, c: ScheduleCard): { readonly group: OpenGroup; readonly says: string } {
  const group = cardGroup(c, b.yours);
  const move = b.m.schedule.moves.find((x) => x.key === c.key && x.act !== 'nudge');
  if (c.starting) return { group, says: startingWords(c.starting) };
  if (group === 'you') return { group, says: move?.says ?? 'Waits on you' };
  if (group === 'building') return { group, says: c.live ? (c.live.stuck ? `Quiet ${minutesText(c.live.quiet)}, past its size` : `A builder is on it · likely ${minutesText(Math.max(0, c.end - c.start))} left`) : 'Taken, and nobody is at work on it now' };
  if (group === 'waiting') {
    const names = c.waitsOn.map((k) => nameOf(b, k));
    return { group, says: names.length ? `Waits on ${and(names)}` : 'Asks a question of someone else' };
  }
  return { group, says: c.class === 'in-progress' ? 'Paused: started, nobody on it' : 'Not started' };
}

/** A key's name, wherever the schedule knows it. */
export function nameOf(b: Board, key: string): string {
  for (const p of b.programs) {
    const c = p.cards[key];
    if (c) return c.short ?? c.title;
    const s = p.streams.find((x) => x.key === key);
    if (s) return s.short ?? s.title;
    const n = p.names?.[key];
    if (n) return n.title;
  }
  return key;
}

/** Words joined as a person lists them: A, B, and C. */
export const and = (w: readonly string[]): string => (w.length < 2 ? (w[0] ?? '') : w.length === 2 ? `${w[0]} and ${w[1]}` : `${w.slice(0, -1).join(', ')}, and ${w.at(-1)}`);

const SMALL = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
/** A count that starts a sentence. */
export const Num = (n: number): string => SMALL[n] ?? String(n);
/** The reader's own moves, as the Inbox counts them: a builder that looks stuck, or work that waits only for a start, is no ask of theirs. */
export const asksOf = (moves: readonly ScheduleMove[]): ScheduleMove[] => moves.filter((x) => x.act !== 'nudge' && x.act !== 'start');

const things = (n: number): string => `${Num(n)} thing${n === 1 ? '' : 's'} wait${n === 1 ? 's' : ''} on you.`;

/** The one sentence under the crumb: where this zoom stands, and what waits on the reader. */
export function sentenceOf(b: Board): string {
  const m = b.m;
  const moves = asksOf(m.schedule.moves);
  if (m.zoom === 'all') {
    const run = runningOf(b).length;
    const building = b.epics.filter((e) => e.group === 'building').length;
    const head = run ? `${Num(run)} sprint${run === 1 ? ' runs' : 's run'}` : building ? `${Num(building)} epic${building === 1 ? ' is' : 's are'} building` : 'Nothing is moving';
    if (moves.length) return `${head}. ${things(moves.length)}`;
    return m.lineup ? `${head}. Nothing waits on you.` : `${head}, and you have set no lineup.`;
  }
  if (m.zoom === 'program' && m.lane) {
    const name = b.lanes.get(m.lane)?.name ?? m.lane;
    if (plain(b, m.lane)) {
      const c = laneCounts(b, m.lane);
      const n = openIn(b, m.lane);
      return `${name}: ${n} open item${n === 1 ? '' : 's'}, ${c.building ? `${c.building} moving` : 'none moving'}.${c.you ? ` ${Num(c.you)} wait${c.you === 1 ? 's' : ''} on you.` : ''}`;
    }
    const mine = epicsIn(b, m.lane);
    const you = mine.filter((e) => e.group === 'you').length;
    const run = runningOf(b, m.lane);
    const walk = mine.find((e) => e.walkin);
    const tail = you ? ` ${Num(you)} wait${you === 1 ? 's' : ''} on you.` : '';
    if (run.length) return `${name}: the ${run[0]!.title} runs${walk ? `, and ${walk.stream.short ?? walk.stream.title} is building one item at a time` : ''}.${tail}`;
    const moving = mine.filter((e) => e.group === 'building').length;
    return `${name}: ${mine.length} epic${mine.length === 1 ? '' : 's'}, ${moving ? `${moving} moving` : 'none moving'}.${tail}`;
  }
  if (m.zoom === 'epic' && m.epic) {
    const e = b.tops.find((x) => x.stream.key === m.epic!.key);
    const name = m.epic.title;
    if (!e) return `${name} has nothing open.`;
    const open = e.run.length + e.unread;
    const head = e.counts.building ? `${e.counts.building} part${e.counts.building === 1 ? '' : 's'} building.` : `${e.counts.shipped ?? 0} of ${(e.counts.shipped ?? 0) + open} parts shipped. Nobody is on the other ${open}.`;
    return `${e.stream.short ?? name}: ${head}${e.counts.you ? ` ${Num(e.counts.you)} wait${e.counts.you === 1 ? 's' : ''} on you.` : ''}`;
  }
  if (m.zoom === 'sprint' && m.sprint) {
    const s = m.sprints.find((x) => x.key === m.sprint);
    if (!s) return 'This sprint is not one you may see here.';
    if (s.state === 'draft') return `The ${s.title} is a draft.`;
    if (s.state === 'closed') return `The ${s.title} is closed.`;
    const you = sprintCountsOf(b, s).you;
    return `The ${s.title} is running.${you ? ` ${Num(you)} thing${you === 1 ? '' : 's'} wait${you === 1 ? 's' : ''} on you.` : ' Nothing waits on you.'}`;
  }
  if (m.zoom === 'item' && m.item) {
    const c = cardOf(b, m.item.key);
    const name = m.item.title;
    if (!c) return `${name} is not open.`;
    const n = partNote(b, c);
    if (c.starting) return c.starting.step === 'opening' ? `${name} is ${c.starting.again ? 'restarting' : 'starting'}.` : `${name} ${n.says.replace(/^./, (x) => x.toLowerCase())}.`;
    if (n.group === 'you') return `${name} waits on you.`;
    if (n.group === 'building') return `${name} is building.`;
    if (n.group === 'waiting') return `${name}: ${n.says.toLowerCase().replace(/^waits/, 'it waits')}.`;
    return c.class === 'in-progress' ? `${name} is paused. Nobody is on it.` : `${name} is ready. Nothing is in its way.`;
  }
  return '';
}

/** An open part anywhere in the schedule. */
export function cardOf(b: Board, key: string): ScheduleCard | undefined {
  for (const p of b.programs) if (p.cards[key]) return p.cards[key];
  return undefined;
}

/** What each stop shows as its number: the things that wait at it, where the hub counts them. A stop it does not count shows none. */
export function loopCounts(b: Board): Partial<Record<Stop, number>> {
  const m = b.m;
  const drafts = draftsOf(b, m.lane).length;
  const moves = asksOf(m.schedule.moves).length;
  const out: Partial<Record<Stop, number>> = {};
  if (m.trays.takein.total) out.takein = m.trays.takein.total;
  if (m.trays.shape.total) out.shape = m.trays.shape.total;
  if (drafts) out.plan = drafts;
  if (moves) out.run = moves;
  if (m.trays.prove.total) out.prove = m.trays.prove.total;
  return out;
}

/** The marks on an epic's track: one per open part, colored where it stands apart: at work, waiting, the reader's, paused, or next in an epic that builds. */
export function marksOf(b: Board, e: Epic): readonly ('at' | 'nx' | 'pz' | 'wt' | 'yo' | '')[] {
  return e.run.map((c) => {
    const g = cardGroup(c, b.yours);
    return g === 'building' ? 'at' : g === 'waiting' ? 'wt' : g === 'you' ? 'yo' : c.class === 'in-progress' ? 'pz' : e.group === 'building' ? 'nx' : '';
  });
}

export type { Counts, Group, OpenGroup };

/** The address of a zoom of this page, keeping its mode and look; a stop and a map's lens go along only when asked. */
export function hrefTo(m: Pick<OrchestrateZoom, 'base' | 'mode' | 'look'>, to: { readonly at?: string; readonly look?: OrchestrateZoom['look']; readonly stop?: Stop; readonly lens?: OrchestrateZoom['lens'] }): string {
  const q = new URLSearchParams();
  const space = m.base.startsWith('/w/');
  if (m.mode !== (space ? 'ours' : 'mine')) q.set('mode', m.mode);
  if (to.at) q.set('at', to.at);
  const look = to.look ?? m.look;
  if (look !== 'epics') q.set('look', look);
  if (to.stop) q.set('stop', to.stop);
  if (to.lens && to.lens !== 'state') q.set('lens', to.lens);
  return q.size ? `${m.base}?${q.toString()}` : m.base;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A day as a line says it: Jan 6. */
export const dayWords = (d: string): string => {
  const [, mo, da] = d.split('-').map(Number);
  return mo && da ? `${MONTHS[mo - 1]} ${da}` : d;
};

/** A sprint's days in words: Dec 23 to Jan 6. */
export const daysOf = (s: Pick<ZoomSprint, 'start' | 'end'>): string => (s.start && s.end ? `${dayWords(s.start)} to ${dayWords(s.end)}` : s.end ? `ends ${dayWords(s.end)}` : s.start ? `starts ${dayWords(s.start)}` : 'no days set');
