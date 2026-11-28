/** A style's draft drawn on a render thread (VAN-3034): the builder's preview, from plain data. */
import { MapAssetSource, previewStyle, type StylePreview } from '@vantage/render';
import { loadStored, type ImportMap } from '../documents/model.ts';
import { resourcesFrom, styleSource, type ResourceData } from './resources.ts';

export interface StylePreviewInput {
  /** The style's address, as decks name it. */
  readonly ref: string;
  /** The draft: the style document's text and its files. */
  readonly yaml: string;
  readonly files: Readonly<Record<string, Uint8Array>>;
  /** Published styles the draft may extend. */
  readonly published: ResourceData;
  /** The documents whose decks follow the style, each with what it draws from. */
  readonly decks: readonly { readonly address: string; readonly yaml: string; readonly imports: ImportMap; readonly resources: ResourceData }[];
}

export function stylePreview(input: StylePreviewInput): StylePreview {
  const model = loadStored(input.yaml).model;
  if (!model) return { problems: ['the style does not read; fix its YAML'], contrast: [], sample: '', decks: [] };
  const decks = input.decks.flatMap((d) => {
    const m = loadStored(d.yaml, d.imports).model;
    return m ? [{ address: d.address, model: m, resources: resourcesFrom(m, d.resources) }] : [];
  });
  return previewStyle(input.ref, { model, assets: new MapAssetSource({ ...input.files }) }, styleSource(input.published), decks);
}
