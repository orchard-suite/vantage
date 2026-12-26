/**
 * Who reads a page the server still draws, and the frame's spaces with their
 * counts. Home is Today, which the app draws (today.ts).
 */
import type { AccessibleWorkspace } from '../authz.ts';
import type { SpaceCount } from './home-data.ts';
import type { FrameWorkspace } from './frame-model.ts';
import { isMine, isOwn, spaceName } from './library.ts';

/** The sidebar's workspaces with their document counts, your own space first; and how many documents others shared and the reader starred. */
export function frameWorkspaces(workspaces: readonly AccessibleWorkspace[], counts: ReadonlyMap<string, SpaceCount>, userId: string): { spaces: FrameWorkspace[]; shared: number; starred: number } {
  const byId = new Map(workspaces.map((w) => [w.id, w]));
  let shared = 0;
  let starred = 0;
  for (const w of workspaces) {
    const c = counts.get(w.id);
    if (!c) continue;
    starred += c.starred;
    if (!isOwn(w, userId)) shared += c.all;
  }
  const spaces = [...workspaces]
    .sort((a, b) => Number(isMine(b, userId)) - Number(isMine(a, userId)) || a.name.localeCompare(b.name))
    .map((w) => ({ slug: w.slug, name: spaceName(w, userId), count: counts.get(w.id)?.docs ?? 0, ...(w.mirror_live ? { mirror: true } : {}), ...(w.sister_id && byId.has(w.sister_id) ? { sister: byId.get(w.sister_id)!.slug } : {}) }));
  return { spaces, shared, starred };
}
