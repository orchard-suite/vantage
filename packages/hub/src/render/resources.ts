/** Icons and pictures as plain data that crosses to a render thread, and the sources a render draws them from there. */
import type { Model } from '@vantage/model';
import { LayeredIconSource, MapAssetSource, MapIconSource, modelResources, type DeckDataSource, type DeckRows, type SlideSource, type HeldStyle, type Resources, type StyleSource } from '@vantage/render';
import { defaultIcons } from '@vantage/server';
import { loadStored } from '../documents/model.ts';
import type { FileAddresses } from '../documents/files.ts';

export interface ResourceData {
  /** The version's files by the path the document names. */
  readonly files: Readonly<Record<string, Uint8Array>>;
  /** The workspace icon pack, icon id to drawn icon. */
  readonly icons: Readonly<Record<string, string>>;
  /** Changes when the files or the pack change. */
  readonly key: string;
  /** The styles the document's decks may draw in, by the address a deck names, each at its edition (VAN-3034). */
  readonly styles?: Readonly<Record<string, ShippedStyle>>;
  /** The style a deck that names none takes: its workspace's scope's default. */
  readonly defaultStyle?: string;
  /** The rows each deck data set read, by `<view>/<set>` (VAN-3035). */
  readonly data?: Readonly<Record<string, DeckRows>>;
  /** The pictures the renderer drew of the decks' HTML slides, by path (VAN-3033). */
  readonly slides?: Readonly<Record<string, Uint8Array>>;
  /** What a render for readers in the hub names in place of picture bytes (VAN-3039); a copy that stands alone has none. */
  readonly addresses?: FileAddresses;
}

/** A style's edition as it crosses to a render thread: its text and its files. */
export interface ShippedStyle {
  readonly yaml: string;
  readonly files: Readonly<Record<string, Uint8Array>>;
  readonly edition: number;
}

/** The styles a render thread draws decks in, read once each from what the hub shipped. */
export function styleSource(data: ResourceData): StyleSource {
  const held = new Map<string, HeldStyle | undefined>();
  return {
    ...(data.defaultStyle !== undefined ? { fallback: data.defaultStyle } : {}),
    get(ref) {
      if (!held.has(ref)) {
        const s = data.styles?.[ref];
        const model = s ? loadStored(s.yaml).model : undefined;
        held.set(ref, s && model ? { model, assets: new MapAssetSource({ ...s.files }), edition: s.edition } : undefined);
      }
      return held.get(ref);
    },
  };
}

export const NO_RESOURCES: ResourceData = { files: {}, icons: {}, key: '' };

/** The document's own icons, the workspace pack, then the shipped packs; pictures from the version's files. */
export function resourcesFrom(model: Model, data: ResourceData): Required<Resources> & { readonly styles: StyleSource; readonly data: DeckDataSource; readonly slides: SlideSource } {
  const rows = data.data ?? {};
  const slides = data.slides ?? {};
  const at = data.addresses;
  return { ...modelResources(model, new LayeredIconSource([new MapIconSource({ ...data.icons }), defaultIcons()]), new MapAssetSource({ ...data.files }, at?.files)), styles: styleSource(data), data: { get: (view, set) => rows[`${view}/${set}`] }, slides: { get: (path) => slides[path], href: (path) => (slides[path] ? at?.slides[path] : undefined) } };
}
