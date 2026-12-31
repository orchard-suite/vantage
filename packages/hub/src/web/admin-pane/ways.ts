/** How a person comes into each space, in words, for their sheet of the Control room (VAN-5048). */
import { EVERYONE, type Footprint } from '../admin-data.ts';

/** By each space's id; `starts` holds the slugs of those they start builders in (VAN-2045). */
export function waysInto(footprint: Footprint, id: string, name: string, starts: ReadonlySet<string> = new Set()): Record<string, string> {
  const through = new Map((footprint.memberships.get(id) ?? []).map((w) => [w.workspace.id, w.via]));
  return Object.fromEntries(
    footprint.workspaces.flatMap((w): [string, string][] => {
      const via = through.get(w.id);
      const says = [!via ? '' : via === name ? 'by their own grant' : via === EVERYONE ? 'as everyone can' : `through ${via}`, starts.has(w.slug) ? 'starts builders' : ''].filter(Boolean).join(', ');
      return says ? [[w.id, says]] : [];
    }),
  );
}
