/**
 * A start shows the moment it is saved: the page the reader
 * holds takes what the hub says of the start, and the item leaves Ready with no read of
 * the whole page. The page is read again behind it, and says the same.
 */
import { useQueryClient } from '@tanstack/react-query';
import type { Starting } from '@vantage/layout';
import { startRow } from '@vantage/layout/groups';
import type { OrchestratePage } from '../../../hub/src/web/orchestrate-page-model.ts';
import type { SprintFacts } from '../../../hub/src/web/sprint-page.ts';
import type { StartAnswer } from '../../../hub/src/tracking/start.ts';
import { useActs } from './acts.tsx';
import { get, pageKey, type Fetched } from './api.ts';
import { here } from './router.ts';

/** What starting an item now would do, and each start under way on it; nothing for work no builder takes. Refused, when `seen` says where its page was read, once what the start rests on changed since. */
export const readStart = async (key: string, seen?: Readonly<Record<string, string>>): Promise<StartAnswer | undefined> => (await get<{ start?: StartAnswer }>(`/api/v1/items/${encodeURIComponent(key)}/moves`, undefined, seen)).start;

type Starts = Readonly<Record<string, Starting>>;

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

/** Orchestrate with these starts on it: each row says where its start stands, a builder on its way counts as one at work, and the plan in view takes them too. */
export function orchestrateWith(p: OrchestratePage, starts: Starts): OrchestratePage {
  const opening = Object.entries(starts).filter(([, s]) => s.step === 'opening').map(([k]) => k);
  const at = new Set([...(p.work?.rows ?? []), ...(p.plan?.sprint.rows.map((r) => ({ key: r.key, state: r.group })) ?? [])].flatMap((r) => (r.state === 'building' ? [r.key] : [])));
  const rows = p.work?.rows.map((r) => {
    const starting = r.off ? undefined : starts[r.key];
    if (!starting) return r;
    const to = startRow(starting, (r.waits?.length ?? 0) > 0);
    const { freed: _freed, ...rest } = r;
    return { ...rest, state: to.group, says: to.note, started: true as const };
  });
  return {
    ...p,
    ...(p.work && rows ? { work: { ...p.work, rows } } : {}),
    ...(p.plan ? { plan: { ...p.plan, sprint: sprintWith(p.plan.sprint, starts) } } : {}),
    house: { ...p.house, at: p.house.at + opening.filter((k) => !at.has(k)).length },
  };
}

/** What a page does once a start of `item` is saved: Orchestrate or a plan in view takes it at once, and reads itself again behind it; any other page reads itself again. */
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
    client.setQueryData<Fetched>(key, (held) => {
      const view = viewOf(held);
      if (held?.kind !== 'page' || !starts) return held;
      if (view?.kind === 'map') return { ...held, model: { ...held.model, view: { ...view, page: orchestrateWith(view.page, starts) } } };
      if (view?.kind === 'plan') return { ...held, model: { ...held.model, view: { ...view, sprint: sprintWith(view.sprint, starts) } } };
      return held;
    });
    void refresh();
  };
}

const viewOf = (f: Fetched | undefined) => (f?.kind === 'page' ? f.model.view : undefined);
