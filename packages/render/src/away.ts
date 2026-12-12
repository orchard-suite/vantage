/**
 * References into the other documents of a workspace (VAN-3040). A page or
 * a slide writes `document>ref` with the words it uses for its own
 * document: `[[map>catalog]]`, `view:map>seam`, `view:map>seam/catalog`,
 * `view:map>guide#scale`. Who renders it says what the workspace holds
 * through an {@link AwaySource}: the hub, or the folder a file on disk
 * sits in. A reference to a document the source does not hold is drawn
 * as a plain link; a folder leaves it for the hub to check.
 */
import { computeVisible, figureOf, layoutView } from '@vantage/layout';
import { elsewhereDocument, isLiveView, splitAway, type AwayRef, type Model, type ResolvedView } from '@vantage/model';
import type { Resources } from './hrefs.ts';
import { renderSvg } from './render-svg.ts';
import type { ThemeName } from './theme.ts';

/** The other documents of a workspace, as a page or a deck reads them. */
export interface AwaySource {
  /** A document's head model, by its slug; undefined when the workspace holds no such document. */
  model(document: string): Model | undefined;
  /** What a view of that document is drawn with: its icons, and its pictures. */
  resources(document: string): Resources;
  /** The slug of the document being read, when it has one. */
  readonly self?: string | undefined;
  /** The other documents whose pages name this one: the pages its docs contract counts (VAN-3110). */
  readers?(): readonly string[];
  /** The source sees only some of the workspace (a folder on a disk): a document it lacks is left for the hub to check. */
  readonly partial?: boolean;
}

export { splitAway, type AwayRef };

/** The viewer's address of another document, opened on a view and a box or heading in it; one of another workspace (`workspace/document`) is reached from the workspace above. */
export function awayHref(document: string, view?: string, target?: string): string {
  const at = view === undefined ? '' : `#${encodeURIComponent(view)}${target ? `/${encodeURIComponent(target)}` : ''}`;
  const path = elsewhereDocument(document) ? `../${document.split('/').map(encodeURIComponent).join('/')}` : encodeURIComponent(document);
  return `${path}${at}`;
}

/** A box of another document as a page shows it: its name, its description, and the first picture that draws it. */
export function awayBox(away: AwaySource, document: string, id: string): { name: string; description?: string; href: string } | undefined {
  // What another workspace holds is only linked, never shown (VANW-910).
  if (elsewhereDocument(document)) return undefined;
  const model = away.model(document);
  const node = model?.nodes.get(id);
  if (!model || !node) return undefined;
  const view = model.views.find((v) => v.kind === 'relation' && computeVisible(model, v).nodes.has(id));
  return { name: node.name, ...(node.description !== undefined ? { description: node.description } : {}), href: awayHref(document, view?.id, view ? id : undefined) };
}

/** A view of another document, or undefined when it holds none by that id. */
export function awayView(away: AwaySource, document: string, id: string): ResolvedView | undefined {
  return away.model(document)?.views.find((v) => v.id === id);
}

/** A picture view of another document drawn on its own, as a page or a slide embeds it. */
export function awayPicture(away: AwaySource, document: string, id: string, theme: ThemeName): { svg: string; w: number; h: number } | undefined {
  if (elsewhereDocument(document)) return undefined;
  const model = away.model(document);
  const view = model?.views.find((v) => v.id === id);
  if (!model || !view || view.kind === 'doc' || view.kind === 'deck' || isLiveView(view.kind)) return undefined;
  const layout = figureOf(layoutView(model, view));
  return { svg: renderSvg(layout, { theme, ...away.resources(document), background: false }), w: layout.width, h: layout.height };
}
