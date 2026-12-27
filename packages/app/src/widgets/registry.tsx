/**
 * The widget registry's draws (VAN-5058 point 2): one for each kind in the
 * catalog (`hub/src/widgets/kinds.ts`), each given its kind's data and its
 * size. Today and Dashboards draw a widget only through `Widget`, so a new
 * kind is a line here and needs no change to either page.
 */
import type { ReactNode } from 'react';
import type { WidgetData, WidgetSlot } from '../../../hub/src/web/today-model.ts';
import { WIDGETS, type WidgetKind, type WidgetSize } from '../../../hub/src/widgets/kinds.ts';
import { EmptyState } from '../kit/empty-state.tsx';
import { Head, SlotWordsContext } from './frame.tsx';
import { PanelWidget } from './panel.tsx';
import { AsksWidget } from './asks.tsx';
import { DayWidget } from './day.tsx';
import { AgentsWidget, DeliveredWidget, GoalsWidget, JournalWidget, ProgramsWidget, RunsWidget, ShippedWidget, UpkeepWidget } from './instruments.tsx';
import { SproutWidget } from './sprout.tsx';
import { ItemWidget, ProgramWidget } from './pinned.tsx';
import { ActionWidget, ActionsWidget } from './orrery-actions.tsx';
import { ReportWidget } from './orrery-report.tsx';
import { TileWidget } from './analytics-tile.tsx';
import { AgentsPart, DecidedWidget, DocsWidget, IncomingWidget, LeadWidget, GoalsPart, HealthWidget, NextWidget, StartedWidget, WorkWidget } from './space.tsx';
import { MovesWidget, StartWidget } from './space-moves.tsx';
import { DecidedSide, GoalsSide, LibrarySide, LineupSide, PulseWidget, UnderWidget } from './space-side.tsx';
import { isUnread } from '../../../hub/src/web/today-model.ts';

type Draw<K extends WidgetKind> = (p: { readonly data: WidgetData[K]; readonly size: WidgetSize }) => ReactNode;

export const DRAWS: { readonly [K in WidgetKind]: Draw<K> } = {
  day: ({ size }) => <DayWidget size={size} />,
  asks: (p) => <AsksWidget {...p} />,
  sprout: (p) => <SproutWidget {...p} />,
  journal: (p) => <JournalWidget {...p} />,
  agents: (p) => <AgentsWidget {...p} />,
  runs: (p) => <RunsWidget {...p} />,
  delivered: (p) => <DeliveredWidget {...p} />,
  goals: (p) => <GoalsWidget {...p} />,
  upkeep: (p) => <UpkeepWidget {...p} />,
  shipped: (p) => <ShippedWidget {...p} />,
  programs: (p) => <ProgramsWidget {...p} />,
  item: (p) => <ItemWidget {...p} />,
  program: (p) => <ProgramWidget {...p} />,
  orrery: (p) => <PanelWidget {...p} />,
  action: (p) => <ActionWidget {...p} />,
  report: (p) => <ReportWidget {...p} />,
  analytics: (p) => <TileWidget {...p} />,
  actions: (p) => <ActionsWidget {...p} />,
  'space-health': (p) => <HealthWidget {...p} />,
  'space-moves': (p) => <MovesWidget data={p.data} />,
  'space-start': (p) => <StartWidget data={p.data} />,
  'space-pulse': (p) => <PulseWidget data={p.data} />,
  'space-under': (p) => <UnderWidget data={p.data} />,
  'space-work': (p) => <WorkWidget {...p} />,
  // A space's part at its small size is the column beside its moves (`space-side.tsx`).
  'space-goals': (p) => (p.size === 's' && !isUnread(p.data) ? <GoalsSide data={p.data} /> : <GoalsPart {...p} />),
  'space-decided': (p) => (p.size === 's' && !isUnread(p.data) ? <DecidedSide data={p.data} /> : <DecidedWidget {...p} />),
  'space-incoming': (p) => <IncomingWidget {...p} />,
  'space-lead': (p) => <LeadWidget {...p} />,
  'space-next': (p) => (p.size === 's' && !isUnread(p.data) ? <LineupSide data={p.data} /> : <NextWidget {...p} />),
  'space-agents': (p) => <AgentsPart {...p} />,
  'space-orders': (p) => <StartedWidget {...p} />,
  'space-docs': (p) => (p.size === 's' && !isUnread(p.data) ? <LibrarySide data={p.data} /> : <DocsWidget {...p} />),
  panel: (p) => <PanelWidget {...p} />,
  // A section draws as a heading across the dashboard (`SectionHead`), never as a widget.
  section: () => null,
};

/** One widget, drawn by its kind's draw; one whose read did not come back says so in its kind's words. */
export function Widget({ slot }: { readonly slot: WidgetSlot }) {
  const words = { title: slot.title, subtitle: slot.subtitle };
  if ('failed' in slot)
    return (
      <SlotWordsContext.Provider value={words}>
        <section className={`wg wg-ins wg-${slot.kind} wg-${slot.size} wg-empty`} aria-label={slot.title ?? WIDGETS[slot.kind].name}>
          <Head kind={slot.kind} size={slot.size} icon="warn" />
          <EmptyState spot={slot.kind} size={slot.size} failed />
        </section>
      </SlotWordsContext.Provider>
    );
  // A slot's data is its own kind's, which TypeScript cannot follow through the union of kinds.
  const draw = DRAWS[slot.kind] as Draw<WidgetKind>;
  return <SlotWordsContext.Provider value={words}>{draw({ data: slot.data, size: slot.size })}</SlotWordsContext.Provider>;
}
