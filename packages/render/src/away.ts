/**
 * References into the other documents of a workspace (VAN-3040). A page or
 * a slide writes `document>ref` with the words it uses for its own
 * document: `[[map>catalog]]`, `view:map>seam`, `view:map>seam/catalog`,
 * `view:map>guide#scale`. Who renders it says what the workspace holds
 * through an {@link AwaySource}; with none (a file on disk), a reference
 * is drawn as a plain link and left for the hub to check.
 */
import { computeVisible, figureOf, layoutView } from '@vantage/layout';
import type { Model, ResolvedView } from '@vantage/model';
import type { Resources } from './hrefs.ts';
import { renderSvg } from './render-svg.ts';
import type { ThemeName } from './theme.ts';

/** The other documents of a workspace, as a page or a deck reads them. */
export interface AwaySource {
  /** A document's head model, by its slug; undefined when the workspace holds no such document. */
  model(document: string): Model | undefined;
  /** What a view of that document is drawn with: its icons, and its pictures. */
  resources(document: string): Resources;
}

/** A reference as written, split at its document: `map>seam/catalog` is `map` and `seam/catalog`. */
export interface AwayRef {
  readonly document: string;
  readonly ref: string;
}

const SLUG = /^[a-z0-9][a-z0-9-]*$/i;

/** The document a reference names and what it names there, or undefined for a reference to its own document. */
export function splitAway(ref: string): AwayRef | undefined {
  const at = ref.indexOf('>');
  if (at <= 0) return undefined;
  const document = ref.slice(0, at).trim();
  return SLUG.test(document) ? { document, ref: ref.slice(at + 1).trim() } : undefined;
}

/** The viewer's address of another document, opened on a view and a box or heading in it. */
export function awayHref(document: string, view?: string, target?: string): string {
  const at = view === undefined ? '' : `#${encodeURIComponent(view)}${target ? `/${encodeURIComponent(target)}` : ''}`;
  return `${encodeURIComponent(document)}${at}`;
}

/** A box of another document as a page shows it: its name, its description, and the first picture that draws it. */
export function awayBox(away: AwaySource, document: string, id: string): { name: string; description?: string; href: string } | undefined {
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
  const model = away.model(document);
  const view = model?.views.find((v) => v.id === id);
  if (!model || !view || view.kind === 'doc' || view.kind === 'deck' || view.kind === 'roadmap') return undefined;
  const layout = figureOf(layoutView(model, view));
  return { svg: renderSvg(layout, { theme, ...away.resources(document), background: false }), w: layout.width, h: layout.height };
}
