/**
 * A saved version drawn as one file, as a render task: loaded with its
 * imports and its observed layer, drawn with its pictures and its
 * workspace's icons, through the same drawing a file on a laptop goes
 * through. Its `observe` blocks are filled as the hub's own pictures are.
 */
import { drawDocument, drawExplore, drawView, type DocumentArgs, type DrawOutcome, type ExploreArgs, type LiveItems, type ViewArgs } from '@vantage/mcp';
import type { ObservedModel } from '@vantage/connectors';
import { loadOverlaid, type ImportMap } from '../documents/model.ts';
import { resourcesFrom, type ResourceData } from './resources.ts';

export interface SavedDrawInput {
  readonly yaml: string;
  readonly imports: ImportMap;
  readonly resources: ResourceData;
  /** What the sources it binds and observes hold now, and when an open item counts as stale. */
  readonly observed: ObservedModel;
  readonly thresholdDays: number;
  /** One view, the whole document, or one view laid out several ways. */
  /** What each roadmap and goals view draws, as its reader may see it, read before the task because the render pool reaches no database. */
  readonly live?: LiveItems;
  readonly draw: { readonly view: ViewArgs } | { readonly document: DocumentArgs } | { readonly explore: ExploreArgs };
}

export async function savedDraw(input: SavedDrawInput): Promise<DrawOutcome> {
  const { model, diagnostics } = loadOverlaid(input, input.observed, { now: new Date(), thresholdDays: input.thresholdDays });
  if (!model) return { diagnostics };
  const res = resourcesFrom(model, input.resources);
  if ('view' in input.draw) return drawView(model, res, input.draw.view, diagnostics, input.live);
  if ('explore' in input.draw) return drawExplore(model, res, input.draw.explore, diagnostics);
  return drawDocument(model, res, input.draw.document, diagnostics);
}
