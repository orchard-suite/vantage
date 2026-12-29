/**
 * The rest of the rows of an Orchestrate, or of a space's Work, that opened
 * on the first of them (VAN-3180, orchestrate-rest.ts). The page draws at once from what came
 * with it; the first touch, a pick kept from before, or an address that
 * needs every row brings the others, kept until the work itself changes.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import type { OrchestratePage } from '../../../hub/src/web/orchestrate-page-model.ts';
import type { OrchestrateWork } from '../../../hub/src/web/orchestrate-work-model.ts';
import { get } from '../lib/api.ts';
import { usePicks } from './orchestrate-visit.ts';
import { useMine } from './worklist/keep.ts';
import { opensWith, shapeAt } from './worklist/model.ts';

const readRows = (p: OrchestratePage, signal?: AbortSignal): Promise<OrchestrateWork> => get<OrchestrateWork>(`/api/v1/orchestrate/work?${new URLSearchParams({ space: p.space, mode: p.mode, ...(p.of ? { of: 'work' } : {}) })}`, signal);

/** The page with every row: the ones it opened with are the newer, and what the hub found for its filter stays. */
function joined(p: OrchestratePage, all: OrchestrateWork): OrchestratePage {
  if (!p.work) return p;
  const { rest: _rest, ...held } = p.work;
  const has = new Set(held.rows.map((r) => r.key));
  return { ...p, work: { ...all, ...held, rows: [...held.rows, ...all.rows.filter((r) => !r.off && !has.has(r.key))], kinds: { ...all.kinds, ...held.kinds }, plans: { ...all.plans, ...held.plans }, sites: { ...all.sites, ...held.sites }, askers: { ...all.askers, ...held.askers }, epics: [...held.epics, ...all.epics.filter((e) => !held.epics.some((h) => h.key === e.key))], ...(held.everything === undefined ? {} : { everything: held.everything }), ...(held.wide ? { wide: held.wide } : {}) } };
}

/** A page with every row it counts, read now if it holds only the first of them. */
export async function wholePage(p: OrchestratePage, signal?: AbortSignal): Promise<OrchestratePage> {
  return p.work?.rest ? joined(p, await readRows(p, signal)) : p;
}

/** The page in view, whole once the reader needs it whole; `touch` says they do. */
export function useWhole(p: OrchestratePage): { readonly page: OrchestratePage; readonly touch: () => void } {
  const [touched, setTouched] = useState(false);
  const picked = usePicks().size > 0;
  const { rest } = p.work ?? {};
  const mine = useMine(p.kept);
  const want = rest !== undefined && (touched || picked || !!p.in || (p.tab === 'work' && !opensWith(p, shapeAt(p, mine))));
  const { data } = useQuery({ queryKey: ['orchestrate-rows', p.of ? p.base : '', p.space, p.mode, rest?.stamp], queryFn: ({ signal }) => readRows(p, signal), enabled: want, staleTime: Infinity, placeholderData: keepPreviousData });
  const page = useMemo(() => (rest && data ? joined(p, data) : p), [p, rest, data]);
  return { page, touch: () => setTouched(true) };
}
