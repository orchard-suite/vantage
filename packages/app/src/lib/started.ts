/**
 * A start shows the moment it is saved: the board or the sprint the reader
 * holds takes what the hub says of the start, and the item leaves Ready with no read of
 * the whole page. The page is read again behind it, and says the same.
 */
import { useQueryClient } from '@tanstack/react-query';
import type { ScheduleLane, ScheduleProgram, Starting } from '@vantage/layout';
import { startRow } from '@vantage/layout/groups';
import type { OrchestrateBoard, OrchestratePage } from '../../../hub/src/web/orchestrate-zoom.ts';
import type { SprintFacts } from '../../../hub/src/web/sprint-page.ts';
import type { StartAnswer } from '../../../hub/src/tracking/start.ts';
import { useActs } from './acts.tsx';
import { get, pageKey, type Fetched } from './api.ts';
import { here } from './router.ts';

/** What starting an item now would do, and each start under way on it; nothing for work no builder takes. */
export const readStart = async (key: string): Promise<StartAnswer | undefined> => (await get<{ start?: StartAnswer }>(`/api/v1/items/${encodeURIComponent(key)}/moves`)).start;

/** Where Orchestrate's boards sit in the cache, one for each space and mode, under the pages so a live word reads them again too. */
export const BOARDS = ['page', 'board'] as const;

type Starts = Readonly<Record<string, Starting>>;

/** One program with these starts on it: each card says where its start stands, and a builder on its way has its lane. */
function programWith(p: ScheduleProgram, starts: Starts): ScheduleProgram {
  const mine = Object.entries(starts).filter(([k]) => p.cards[k] && !p.cards[k]!.live);
  if (!mine.length) return p;
  const cards = { ...p.cards };
  const coming: ScheduleLane[] = [];
  for (const [key, starting] of mine) {
    const c = cards[key]!;
    const id = `start:${key}`;
    if (starting.step === 'opening' && !p.lanes.some((l) => l.id === id)) coming.push({ id, kind: 'started', title: c.title, ...(c.url ? { url: c.url } : {}), starting, cards: [key], done: [], likely: c.time.likely, late: c.time.late });
    cards[key] = { ...c, starting, ...(starting.step === 'opening' ? { lane: id, start: 0, end: c.time.likely, lateEnd: c.time.late } : {}) };
  }
  if (!coming.length) return { ...p, cards };
  const taken = new Set(coming.flatMap((l) => l.cards));
  const lanes = p.lanes.map((l) => (l.cards.some((k) => taken.has(k)) ? { ...l, cards: l.cards.filter((k) => !taken.has(k)) } : l));
  const free = lanes.filter((l) => l.kind === 'free');
  // Where a limit gives out the slots, each builder on its way takes one; the last is the hub's to say held.
  const left = p.cap === undefined ? free : free.slice(0, Math.max(1, free.length - coming.length));
  return { ...p, cards, folded: false, lanes: [...lanes.filter((l) => l.kind !== 'free'), ...coming, ...left] };
}

/** A sprint's rows with these starts on them, and its counts by group. */
export function sprintWith(f: SprintFacts, starts: Starts): SprintFacts {
  const counts = { ...f.head.counts };
  const rows = f.rows.map((r) => {
    const starting = starts[r.key];
    if (!starting) return r;
    const to = startRow(starting, (r.waits ?? []).length > 0);
    counts[r.group]--;
    counts[to.group]++;
    return { ...r, ...to, starting };
  });
  return { ...f, rows, head: { ...f.head, counts } };
}

/** Orchestrate's board with these starts on it. */
export function boardWith(b: OrchestrateBoard, starts: Starts): OrchestrateBoard {
  const plan = b.plan?.sprint ? { plan: { ...b.plan, sprint: sprintWith(b.plan.sprint, starts) } } : {};
  return { ...b, ...plan, schedule: { ...b.schedule, programs: b.schedule.programs.map((p) => programWith(p, starts)) } };
}

/** Orchestrate with these starts on it: each row says where its start stands, a builder on its way counts as one at work, and a board that came along takes them too. */
export function orchestrateWith(z: OrchestratePage, starts: Starts): OrchestratePage {
  let more = 0;
  const rows = z.work.rows.map((r) => {
    const starting = r.off ? undefined : starts[r.key];
    if (!starting) return r;
    const to = startRow(starting, (r.waits?.length ?? 0) > 0);
    if (starting.step === 'opening' && r.state !== 'building') more++;
    const { freed: _freed, ...rest } = r;
    return { ...rest, state: to.group, says: to.note, started: true as const };
  });
  return { ...z, work: { ...z.work, rows }, house: { ...z.house, at: z.house.at + more }, ...(z.board ? { board: boardWith(z.board, starts) } : {}) };
}

/** What a page does once a start of `item` is saved: a board or a sprint in view takes it at once, and reads itself again behind it; any other page reads itself again. */
export function useStarted(): (item: string) => Promise<void> {
  const client = useQueryClient();
  const { refresh } = useActs();
  return async (item) => {
    const key = pageKey(here());
    const kind = viewOf(client.getQueryData<Fetched>(key))?.kind;
    if (kind !== 'map' && kind !== 'plan') return refresh();
    const starts = (await readStart(item).catch(() => undefined))?.starting;
    // A read under way began before the start, and would put the item back.
    await client.cancelQueries({ queryKey: key });
    if (kind === 'map' && starts) {
      await client.cancelQueries({ queryKey: BOARDS });
      client.setQueriesData<OrchestrateBoard>({ queryKey: BOARDS }, (b) => b && boardWith(b, starts));
    }
    client.setQueryData<Fetched>(key, (held) => {
      const view = viewOf(held);
      if (held?.kind !== 'page' || !starts) return held;
      if (view?.kind === 'map') return { ...held, model: { ...held.model, view: { ...view, zoom: orchestrateWith(view.zoom, starts) } } };
      if (view?.kind === 'plan' && view.sprint) return { ...held, model: { ...held.model, view: { ...view, sprint: sprintWith(view.sprint, starts) } } };
      return held;
    });
    void refresh();
  };
}

const viewOf = (f: Fetched | undefined) => (f?.kind === 'page' ? f.model.view : undefined);
