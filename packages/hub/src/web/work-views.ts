/**
 * The Work tab's roadmap: the same surface a roadmap view stands on in a
 * document (VAN-3036, VAN-3166), its Schedule, Ranked, and Timeline,
 * mounted by the roadmap bundle and narrowed by the tab's filters. The
 * list engine draws every other view.
 */
import type { RoadmapLook } from '@vantage/model';
import type { KindRow } from '../tracking/kinds.ts';
import type { RoadmapMount } from './list/model.ts';

export const itemUrl = (ws: string, key: string): string => `/w/${encodeURIComponent(ws)}/work/${encodeURIComponent(key)}`;

/** Where the roadmap bundle mounts: the kind, what it draws, the tab's filters, the live stream of the kind's document, and with no kind the space whose programs its Schedule draws. */
export function roadmapMountOf(k: Pick<KindRow, 'address' | 'name'>, look: RoadmapLook, query: Readonly<Record<string, string>>, events: string | undefined, pick: boolean, at: { readonly toward?: string; readonly space?: string } = {}): RoadmapMount {
  return { kind: k.address, title: k.name, look, ...(at.toward ? { toward: at.toward } : {}), ...(at.space && !k.address ? { space: at.space } : {}), query, ...(events ? { events } : {}), pick };
}

export const WORK_VIEWS_CSS = `
.rm-mount{height:calc(100vh - 200px);min-height:520px;border-top:1px solid var(--line);overflow:hidden}
@media (max-width:720px){.rm-mount{height:calc(100vh - 160px);min-height:420px;margin:0 -12px}}
`;
