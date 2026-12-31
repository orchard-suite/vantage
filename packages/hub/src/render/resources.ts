/** Icons and pictures as plain data that crosses to a render thread, and the sources a render draws them from there. */
import type { KeyLink, KeyLinks, Model, TemplateText } from '@vantage/model';
import { LayeredIconSource, MapAssetSource, MapIconSource, modelResources, type AwaySource, type DeckDataSource, type DeckRows, type SlideSource, type HeldStyle, type Resources, type StyleSource, type TemplateSource } from '@vantage/render';
import { defaultIcons } from '@vantage/server';
import { loadStored } from '../documents/model.ts';
import type { FileAddresses } from '../documents/files.ts';
import type { AwayData } from '../documents/away.ts';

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
  /** The other documents of the workspace its pages and decks name, by slug (VAN-3040). */
  readonly others?: Readonly<Record<string, AwayData & { readonly addresses?: FileAddresses }>>;
  /** Where each link its pages write as the path of a page file leads, by the page's own file (empty for a page written in the YAML) and the path; null where no page is. */
  readonly paths?: Readonly<Record<string, Readonly<Record<string, { readonly document: string; readonly view: string } | null>>>>;
  /** The document's own slug: a page that names it with `self>` reads this version, not the head. */
  readonly self?: string;
  /** The other documents whose pages name this one, by slug, when it holds a docs contract that counts them (VAN-3110). */
  readonly readers?: readonly string[];
  /** The spaces' page templates its pages name, by the address each writes, where one reaches its workspace (VAN-3046); only a check reads them. */
  readonly templates?: Readonly<Record<string, TemplateText>>;
  /** The page template of the folder the document sits in; only a check reads it. */
  readonly folderTemplate?: TemplateText;
  /** Where each key the document's words name opens, for a copy that leaves the hub (VAN-0005); a render for readers in the hub has none, and the viewer links them for each reader. */
  readonly keys?: Readonly<Record<string, KeyLink>>;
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
export function resourcesFrom(model: Model, data: ResourceData): Required<Resources> & { readonly styles: StyleSource; readonly data: DeckDataSource; readonly slides: SlideSource; readonly away: AwaySource; readonly templates: TemplateSource; readonly keys?: KeyLinks } {
  const rows = data.data ?? {};
  const slides = data.slides ?? {};
  const at = data.addresses;
  const pack = new LayeredIconSource([new MapIconSource({ ...data.icons }), defaultIcons()]);
  const own = modelResources(model, pack, new MapAssetSource({ ...data.files }, at?.files));
  return { ...own, styles: styleSource(data), data: { get: (view, set) => rows[`${view}/${set}`] }, slides: { get: (path) => slides[path], href: (path) => at?.slides[path], page: (path) => at?.pages[path] }, away: awaySource(model, own, data, pack), templates: { get: (ref) => data.templates?.[ref], folder: data.folderTemplate }, ...(data.keys ? { keys: keyLinks(data.keys) } : {}) };
}

const keyLinks = (keys: Readonly<Record<string, KeyLink>>): KeyLinks => ({ get: (key) => keys[key] });

/** The workspace's other documents as a page or a deck reads them, each loaded once; its own slug reads this version. */
function awaySource(self: Model, own: Required<Resources>, data: ResourceData, pack: LayeredIconSource): AwaySource {
  const loaded = new Map<string, { model: Model; res: Required<Resources> } | undefined>();
  const get = (slug: string): { model: Model; res: Required<Resources> } | undefined => {
    if (slug === data.self) return { model: self, res: own };
    if (!loaded.has(slug)) {
      const d = data.others?.[slug];
      const model = d ? loadStored(d.yaml, d.imports).model : undefined;
      loaded.set(slug, d && model ? { model, res: modelResources(model, pack, new MapAssetSource({ ...d.files }, d.addresses?.files)) } : undefined);
    }
    return loaded.get(slug);
  };
  return { model: (slug) => get(slug)?.model, resources: (slug) => get(slug)?.res ?? {}, self: data.self, readers: () => data.readers ?? [], page: (file, path) => data.paths?.[file]?.[path] };
}
