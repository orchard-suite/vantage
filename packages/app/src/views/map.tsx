/**
 * Orchestrate (VAN-3126, VAN-3180, VAN-3211): a person's own, or a space's.
 * Mine (a person's work), Ours (their programs, or the work that serves a
 * space), and Everything switch what it draws. It opens on the plan that
 * runs, in its order, with every other order folded under it; with none it
 * opens on Epics, with the orders in motion above it. Builders opens on Today, every run of the day
 * as a lane with its acts, over what builds next; Timeline takes the whole
 * frame.
 * One thin bar names it above, and the roadmap's own controls join that
 * bar, so they cost one row. A person's own Orchestrate that cannot hold
 * anything yet says what it holds.
 */
import { PageHeader } from '../kit/marks.tsx';
import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { FloorView } from '../../../hub/src/web/floor-page.ts';
import { get } from '../lib/api.ts';
import { BuildersToday } from './floor.tsx';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { Roadmap } from '../kit/roadmap.tsx';
import { EmptyState } from '../kit/empty-state.tsx';
import { useFrame } from '../lib/frame.ts';
import { InMotion } from './orders.tsx';
import { PlanRun } from './plan-run.tsx';

/** The day's own words in the page's address, which Builders' Today reads. */
const DAY_WORDS = ['owner', 'scope', 'space', 'group', 'day', 'mode'] as const;

/** The day of runs for this page's address, read while Builders is on. */
function useToday(on: boolean) {
  const here = new URL(location.href);
  const q = new URLSearchParams({ at: here.pathname });
  for (const k of DAY_WORDS) {
    const v = here.searchParams.get(k);
    if (v) q.set(k, v);
  }
  const url = `/orchestrate/today?${q}`;
  return useQuery({ queryKey: ['builders-today', url], queryFn: ({ signal }) => get<FloorView>(url, signal), enabled: on, staleTime: 30_000, refetchInterval: on ? 60_000 : false });
}

/** The look the page opens on: the one its address keeps, else the page's own. */
const lookAt = (own: string): string => new URL(location.href).searchParams.get('roadmap') ?? own;

export function MapView({ view: m }: { readonly view: ViewOf<'map'> }) {
  const bar = useRef<HTMLDivElement>(null);
  const [look, setLook] = useState(() => lookAt(m.mount.look));
  const today = useToday(look === 'schedule');
  const { facts } = useFrame().shell;
  // A person who leads no program and has no agent reads what their own Orchestrate holds and how it fills; Everything still draws (VAN-5066).
  const fresh = m.whose === 'person' && !facts.programs && !facts.agents && m.modes.some((o) => o.id === 'mine' && o.on);
  return (
    <div className="fills map-page">
      <div className="map-bar" ref={bar}>
        <PageHeader
          tile={{ form: 'icon', icon: 'road' }}
          title={m.title}
          help={m.about}
          actions={
            <div className="seg" role="group" aria-label="What Orchestrate draws">
              {m.modes.map((o) => (
                <a key={o.id} href={o.href} {...(o.on ? { 'aria-current': 'page' as const } : {})}>
                  {o.text}
                </a>
              ))}
            </div>
          }
        />
      </div>
      {fresh ? null : look === 'plan' ? <PlanRun v={m.plan} orders={m.orders} /> : look === 'initiatives' ? <InMotion v={m.orders} /> : look === 'schedule' && today.data ? <BuildersToday m={today.data} /> : null}
      {fresh ? <EmptyState spot="orchestrate" size="l" /> : <Roadmap m={m.mount} barAt={bar} onLook={setLook} />}
    </div>
  );
}
