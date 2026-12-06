/**
 * The Work tab's timeline and path: the same surface a roadmap view
 * stands on in a document (VAN-3036), mounted by the roadmap bundle and
 * narrowed by the tab's filters, from one read of the kind's items. The
 * list engine draws every other view.
 */
import type { RoadmapLook } from '@vantage/model';
import type { KindRow } from '../tracking/kinds.ts';
import type { RoadmapMount } from './list/model.ts';

export const itemUrl = (ws: string, key: string): string => `/w/${encodeURIComponent(ws)}/work/${encodeURIComponent(key)}`;

/** Where the roadmap bundle mounts: the kind, what it draws, the tab's filters, and the live stream of the kind's document. */
export function roadmapMountOf(k: Pick<KindRow, 'prefix' | 'name'>, look: RoadmapLook, query: Readonly<Record<string, string>>, events: string | undefined, pick: boolean, toward?: string): RoadmapMount {
  return { kind: k.prefix, title: k.name, look, ...(toward ? { toward } : {}), query, ...(events ? { events } : {}), pick };
}

export const WORK_VIEWS_CSS = `
.rm-mount{height:calc(100vh - 240px);min-height:520px;border:1px solid var(--line);border-radius:var(--r-l);overflow:hidden}
@media (max-width:720px){.rm-mount{height:calc(100vh - 160px);min-height:420px;margin:0 -12px;border-radius:0;border-width:1px 0}}
`;
