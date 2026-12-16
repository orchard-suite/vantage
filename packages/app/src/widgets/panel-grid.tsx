/**
 * A panel's grid (ORC-5013): Orrery's own data grid, mounted with the
 * answer Orrery gave, so its columns scroll wide and its chips read each
 * column's share the way Orrery's own page does.
 */
import type { Frame, PanelData } from '../../../hub/src/widgets/panel/frame.ts';
import { PanelTable } from './panel-table.tsx';

export function PanelGrid({ frame }: { readonly grid: NonNullable<PanelData['grid']>; readonly frame?: Frame }) {
  return frame ? <PanelTable frame={frame} wide /> : null;
}
