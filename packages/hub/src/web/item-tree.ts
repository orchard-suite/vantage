/**
 * An item's place among the others (VAN-5011): the space's unknown kind as
 * the item page offers it, and its plan, the roadmap surface over
 * `under: <key>`.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import type { Related } from '../tracking/related.ts';
import type { RoadmapMount } from './list/model.ts';
import { roadmapMountOf } from './work-views.ts';
import type { RoadmapLook } from '@vantage/model';

/** Where an item's plan opens. */
export const partsHref = (ws: string, key: string): string => `/w/${encodeURIComponent(ws)}/work/${encodeURIComponent(key)}/parts`;

/** The space's task list, where the item page files a question the plan waits on (VAN-0007, VAN-3201): its address and the move that answers one. */
export interface QuestionKind {
  readonly address: string;
  /** Its done move, from where an open task stands to where an answer takes it. */
  readonly answer?: { readonly from: string; readonly to: string } | undefined;
}

/** What Shape this hands the owner's agents with an outcome (VAN-0007): the roadmap skill's chart mode, which builds nothing. */
export const CHART_NOTE = 'Shape this: chart it with the roadmap skill in chart mode. Name the destination, write each unknown you can state now into the body with who must answer it, propose the parts as one proposal its owner accepts, and write the rest as not yet known. Build nothing.';

/** The parts around an item (VAN-5011): the roadmap surface over the item and every item below it, with the way back to the item and up to its parent's parts. */
export interface PartsModel {
  readonly key: string;
  readonly title: string;
  /** The item's own page. */
  readonly self: string;
  /** Its parent's parts, when it has a parent. */
  readonly up?: { readonly key: string; readonly href: string };
  readonly mount: RoadmapMount;
}

export function partsModel(ws: AccessibleWorkspace, key: string, title: string, r: Related, look: RoadmapLook): PartsModel {
  const parent = r.chain[r.chain.length - 1];
  return {
    key,
    title,
    self: `/w/${encodeURIComponent(ws.slug)}/work/${encodeURIComponent(key)}`,
    ...(parent ? { up: { key: parent.key, href: partsHref(parent.workspace, parent.key) } } : {}),
    mount: roadmapMountOf({ address: '', name: `${key} ${title}` }, look, { query: `under: ${key}`, title: `${key} ${title}` }, undefined, false, look === 'path' ? { toward: key } : {}),
  };
}
