/**
 * The widget registry's draws (VAN-5058 point 2): one for each kind in the
 * catalog (`hub/src/widgets/kinds.ts`), each given its kind's data and its
 * size. Today and Dashboards draw a widget only through `Widget`, so a new
 * kind is a line here and needs no change to either page.
 */
import type { ReactNode } from 'react';
import type { WidgetData, WidgetSlot } from '../../../hub/src/web/today-model.ts';
import type { WidgetKind, WidgetSize } from '../../../hub/src/widgets/kinds.ts';
import { AsksWidget } from './asks.tsx';
import { DayWidget } from './day.tsx';
import { AgentsWidget, GoalsWidget, ProgramsWidget, ShippedWidget, UpkeepWidget } from './instruments.tsx';
import { SproutWidget } from './sprout.tsx';
import { ItemWidget, OrreryWidget, ProgramWidget } from './pinned.tsx';
import { ActionWidget, ActionsWidget } from './orrery-actions.tsx';

type Draw<K extends WidgetKind> = (p: { readonly data: WidgetData[K]; readonly size: WidgetSize }) => ReactNode;

export const DRAWS: { readonly [K in WidgetKind]: Draw<K> } = {
  day: ({ size }) => <DayWidget size={size} />,
  asks: (p) => <AsksWidget {...p} />,
  sprout: (p) => <SproutWidget {...p} />,
  agents: (p) => <AgentsWidget {...p} />,
  goals: (p) => <GoalsWidget {...p} />,
  upkeep: (p) => <UpkeepWidget {...p} />,
  shipped: (p) => <ShippedWidget {...p} />,
  programs: (p) => <ProgramsWidget {...p} />,
  item: (p) => <ItemWidget {...p} />,
  program: (p) => <ProgramWidget {...p} />,
  orrery: (p) => <OrreryWidget {...p} />,
  action: (p) => <ActionWidget {...p} />,
  actions: (p) => <ActionsWidget {...p} />,
};

/** One widget, drawn by its kind's draw. */
export function Widget({ slot }: { readonly slot: WidgetSlot }) {
  // A slot's data is its own kind's, which TypeScript cannot follow through the union of kinds.
  const draw = DRAWS[slot.kind] as Draw<WidgetKind>;
  return <>{draw({ data: slot.data, size: slot.size })}</>;
}
