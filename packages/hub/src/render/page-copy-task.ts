/**
 * A document's page of words as a copy for a person's own files (VAN-5028
 * point 8), as a render task: the HTML the renderer prints to a PDF, or a
 * Word file with its headings, tables, links, and pictures.
 */
import { layoutView } from '@vantage/layout';
import type { ObservedModel } from '@vantage/connectors';
import { jpegSize, PictureTooLargeError, pageCopy, pngSize, printPage, renderPng, renderSvg, declaredSize } from '@vantage/render';
import { wordOf, type WordPicture } from '../../../office/src/word-of.ts';
import { loadOverlaid, type ImportMap } from '../documents/model.ts';
import { resourcesFrom, type ResourceData } from './resources.ts';

export interface PageCopyTask {
  readonly yaml: string;
  readonly imports: ImportMap;
  readonly observed: ObservedModel;
  readonly resources: ResourceData;
  readonly thresholdDays: number;
  /** The page's file, when one page of several is named. */
  readonly page?: string;
  /** The pages by their views, when some of several are chosen. */
  readonly views?: readonly string[];
  readonly hub: string;
  readonly as: 'html' | 'word';
}
/** The copy; nothing when the document holds no page of words. */
export type PageCopyOutput = { readonly html: string } | { readonly word: Uint8Array } | { readonly none: true };

/** A page's picture as one Word can hold: drawn as PNG at twice its size, or the PNG or JPEG it is. */
function pictureOf(source: string): WordPicture | undefined {
  const data = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(source);
  const svg = source.startsWith('<svg') ? source : data?.[1] === 'image/svg+xml' ? (data[2] ? Buffer.from(data[3]!, 'base64').toString('utf8') : decodeURIComponent(data[3]!)) : undefined;
  if (svg !== undefined) {
    const size = declaredSize(svg);
    if (!size) return undefined;
    try {
      return { bytes: renderPng(svg, { scale: 2 }).bytes, type: 'png', ...size };
    } catch (err) {
      if (err instanceof PictureTooLargeError) return undefined;
      throw err;
    }
  }
  if (!data?.[2]) return undefined;
  const bytes = new Uint8Array(Buffer.from(data[3]!, 'base64'));
  const type = data[1] === 'image/png' ? 'png' : data[1] === 'image/jpeg' ? 'jpg' : undefined;
  const size = type === 'png' ? pngSize(bytes) : type === 'jpg' ? jpegSize(bytes) : undefined;
  return type && size ? { bytes, type, ...size } : undefined;
}

export function copyPage(input: PageCopyTask): PageCopyOutput {
  const { model } = loadOverlaid(input, input.observed, { now: new Date(), thresholdDays: input.thresholdDays });
  if (!model) return { none: true };
  const res = resourcesFrom(model, input.resources);
  const view = input.page === undefined ? undefined : model.views.find((v) => v.kind === 'doc' && v.file === input.page)?.id;
  if (input.page !== undefined && view === undefined) return { none: true };
  const views = view !== undefined ? [view] : input.views;
  const body = pageCopy({
    model,
    ...(views ? { views } : {}),
    assets: res.assets,
    away: res.away,
    keys: res.keys,
    hub: input.hub,
    figure: (id) => {
      const v = model.views.find((x) => x.id === id);
      return v && v.kind !== 'doc' && v.kind !== 'deck' && v.kind !== 'roadmap' && v.kind !== 'goals' ? renderSvg(layoutView(model, v), { theme: 'light', ...res }) : undefined;
    },
  });
  if (body === undefined) return { none: true };
  return input.as === 'html' ? { html: printPage(model.title, body) } : { word: wordOf(body, pictureOf) };
}
