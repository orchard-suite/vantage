/**
 * The drawing behind a publication run, as a render task: the head version
 * with its observed layer, each wanted format and view, reusing the stored
 * pictures the hub passes in. The hub adds the stamp and the delivery.
 */
import { CONTENT_TYPES, filenameFor, type Artifact, type Stamp } from '@vantage/publish';
import { decksToWrite, isDeckFormat, renderDrawio, renderPdf, renderVsdx, writeDeck, type DeckFormat } from '@vantage/export';
import { layoutGoals, layoutRoadmap, layoutView, type Layout } from '@vantage/layout';
import { isLiveView, pictureViews, type ResolvedDeckView } from '@vantage/model';
import type { LiveItems } from '@vantage/mcp';
import { declaredSize, drawGoals, drawRoadmap, linkSvgText, PictureTooLargeError, pngSize, renderPng, renderSvg, siteWords, standaloneHtml, type Png, type ThemeName, type TitleBlock } from '@vantage/render';
import type { ObservedModel } from '@vantage/connectors';
import { bundleFor, loadOverlaid, type ImportMap } from '../documents/model.ts';
import { sanitizeBundle } from '../sanitize.ts';
import { resourcesFrom, type ResourceData } from './resources.ts';

/** The scale an exported PNG is drawn at, when the pixel budget allows. */
const PNG_SCALE = 2;

export interface ProduceInput {
  readonly yaml: string;
  readonly imports: ImportMap;
  readonly observed: ObservedModel;
  readonly resources: ResourceData;
  readonly thresholdDays: number;
  readonly slug: string;
  readonly formats: readonly Artifact['kind'][];
  /** View ids the publication names; empty or absent is every view. */
  readonly views?: readonly string[] | undefined;
  /** One slide of a deck, by its id or number; absent is every slide. */
  readonly slide?: string | undefined;
  readonly theme?: ThemeName | undefined;
  readonly titleBlock: boolean;
  readonly stamp: Stamp;
  /** The day the copy is published, in the estate's time zone, for the title block. */
  readonly publishedOn: string;
  /** Where a published HTML copy asks for a newer version. */
  readonly refreshUrl: string;
  /** Stored pictures by `<view>.<svg|png>`, reused when there is no title block; a stored PNG's SVG says how far the budget scaled it down. */
  readonly stored: Readonly<Record<string, Uint8Array>>;
  /** What each roadmap and goals view draws, read by the hub for the copy's reader (VAN-3036, VAN-5054); a view with none is left out. */
  readonly live?: LiveItems | undefined;
}

export interface ProducedFile {
  readonly kind: Artifact['kind'];
  readonly viewId?: string;
  readonly filename: string;
  readonly contentType: string;
  readonly bytes: Uint8Array;
}

export interface ProduceOutput {
  readonly files: readonly ProducedFile[];
  readonly warnings: readonly string[];
  readonly reused: number;
  readonly rendered: number;
  readonly error?: string;
}

export async function produce(input: ProduceInput): Promise<ProduceOutput> {
  const warnings: string[] = [];
  const { model, diagnostics } = loadOverlaid(input, input.observed, { now: new Date(), thresholdDays: input.thresholdDays });
  if (!model) return { files: [], warnings, reused: 0, rendered: 0, error: `document does not parse: ${diagnostics.map((d) => d.message).join('; ')}` };
  const theme = input.theme ?? (model.theme === 'dark' ? 'dark' : 'light');
  const views = pictureViews(input.views?.length ? model.views.filter((v) => input.views!.includes(v.id)) : model.views);
  // A roadmap or a goal tree is a picture of what the hub read, never of the document: an SVG or a PNG, and nothing in a PDF, draw.io, or Visio file.
  const liveSvg = (view: (typeof views)[number]): string | undefined => {
    if (view.kind === 'roadmap') {
      const data = input.live?.roadmaps?.[view.id];
      return data ? drawRoadmap(layoutRoadmap(data, { look: view.look, schedule: input.live?.schedules?.[view.id] }), theme) : undefined;
    }
    const goals = view.kind === 'goals' ? input.live?.goals?.[view.id] : undefined;
    return goals ? drawGoals(layoutGoals(goals), theme) : undefined;
  };
  for (const id of input.views ?? []) if (!views.some((v) => v.id === id) && model.views.find((v) => v.id === id)?.kind !== 'deck') warnings.push(`view ${id} is not in the document`);
  const { stamp } = input;
  const block: TitleBlock | undefined = input.titleBlock ? { title: model.title, ...(model.author ? { author: model.author } : {}), ...(model.updated ? { updated: model.updated } : {}), version: stamp.version, published: input.publishedOn, ...(stamp.liveUrl ? { link: stamp.liveUrl } : {}) } : undefined;
  const res = resourcesFrom(model, input.resources);
  const enc = new TextEncoder();
  const files: ProducedFile[] = [];
  let reused = 0;
  let rendered = 0;
  const layouts = new Map<string, Layout>();
  const layoutOf = (viewId: string): Layout => {
    let l = layouts.get(viewId);
    if (!l) {
      l = layoutView(model, views.find((v) => v.id === viewId)!);
      layouts.set(viewId, l);
    }
    return l;
  };
  const noteSmaller = (viewId: string, size: { readonly width: number; readonly height: number }, scale: number): void => {
    if (scale < PNG_SCALE) warnings.push(`view ${viewId} is large, so its PNG is drawn at ${scale.toFixed(2)}x instead of ${PNG_SCALE}x (${size.width} by ${size.height} pixels)`);
  };
  const make = (kind: Artifact['kind'], viewId: string | undefined, bytes: Uint8Array, slide?: string): ProducedFile => ({ kind, ...(viewId !== undefined ? { viewId } : {}), filename: filenameFor(input.slug, slide === undefined ? viewId : `${viewId}.${slide}`, kind), contentType: CONTENT_TYPES[kind], bytes });
  const write = async (deck: ResolvedDeckView, format: DeckFormat): Promise<void> => {
    const out = await writeDeck(model, deck, format, { ...res, theme, slide: input.slide });
    warnings.push(...out.warnings);
    for (const f of out.files) files.push(make(format, deck.id, f.bytes, f.slide));
    rendered += out.files.length;
  };
  for (const format of input.formats) {
    if (format === 'site') {
      // A page of a bundle's site carries the bundle the viewer reads and the words an agent reads, and asks the hub for nothing (VAN-3089).
      files.push(make('site', undefined, enc.encode(JSON.stringify({ ...bundleFor(model, { theme, diagnostics, ...res }), stamp, words: sanitizeBundle(siteWords(model, res)) }))));
      rendered++;
      continue;
    }
    if (format === 'html') {
      const bundle = { ...bundleFor(model, { theme, diagnostics, ...res }), stamp };
      files.push(make('html', undefined, enc.encode(standaloneHtml(bundle, { refresh: { url: input.refreshUrl, version: stamp.version } }))));
      rendered++;
      continue;
    }
    const decks = decksToWrite(model, input.views, format);
    if (format === 'pptx') {
      if (!decks.length) warnings.push('pptx skipped: the document has no deck');
      for (const deck of decks) await write(deck, format);
      continue;
    }
    if (isDeckFormat(format)) for (const deck of decks) await write(deck, format);
    else for (const deck of decks) warnings.push(`deck ${deck.id} left out of the ${format}: export it as pptx, pdf, png or svg`);
    if (!views.length && decks.length) continue;
    if (format === 'pdf' || format === 'drawio' || format === 'vsdx') {
      if (!views.length) {
        warnings.push(`${format} skipped: the document has no views`);
        continue;
      }
      for (const v of views) if (isLiveView(v.kind)) warnings.push(`${v.kind} ${v.id} left out of the ${format}: export it as an svg or a png`);
      const all = views.filter((v) => !isLiveView(v.kind)).map((v) => layoutOf(v.id));
      if (!all.length) continue;
      let bytes: Uint8Array;
      if (format === 'pdf') bytes = await renderPdf(all.map((layout) => ({ layout, ...(block ? { titleBlock: { ...block, subtitle: layout.title } } : {}) })), { theme, ...res, title: model.title, ...(model.author ? { author: model.author } : {}) });
      else if (format === 'drawio') bytes = enc.encode(renderDrawio(all, { theme, ...res }));
      else bytes = renderVsdx(all, { theme, title: model.title, ...(model.author ? { author: model.author } : {}), ...(res.keys ? { keys: res.keys } : {}) });
      files.push(make(format, undefined, bytes));
      rendered++;
      continue;
    }
    for (const view of views) {
      const drawn = liveSvg(view);
      if (isLiveView(view.kind) && !drawn) continue;
      const stored = block || isLiveView(view.kind) ? undefined : input.stored[`${view.id}.${format}`];
      if (stored) {
        // A stored picture was drawn for readers in the hub; the copy's keys link as it leaves (VAN-0005).
        files.push(make(format, view.id, format === 'svg' && res.keys ? enc.encode(linkSvgText(new TextDecoder().decode(stored), res.keys)) : stored));
        const svg = input.stored[`${view.id}.svg`];
        const drawn = format === 'png' ? pngSize(stored) : undefined;
        const natural = svg ? declaredSize(new TextDecoder().decode(svg)) : undefined;
        if (drawn && natural) noteSmaller(view.id, drawn, drawn.width / natural.width);
        reused++;
        continue;
      }
      const svg = drawn ?? renderSvg(layoutOf(view.id), { theme, ...res, freshness: { thresholdDays: input.thresholdDays }, ...(block ? { titleBlock: { ...block, subtitle: view.title } } : {}) });
      if (format === 'svg') files.push(make(format, view.id, enc.encode(svg)));
      else {
        let png: Png;
        try {
          png = renderPng(svg, { scale: PNG_SCALE });
        } catch (err) {
          if (err instanceof PictureTooLargeError) return { files: [], warnings, reused, rendered, error: `view ${view.id}: ${err.message}` };
          throw err;
        }
        noteSmaller(view.id, png, png.scale);
        files.push(make(format, view.id, png.bytes));
      }
      rendered++;
    }
  }
  return { files, warnings, reused, rendered };
}
