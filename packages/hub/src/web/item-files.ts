/**
 * An item's files as its pages draw them (VANW-358): each with what it
 * shows and the day it came, and the ones a text embeds by name. Every
 * page of an item draws a file by these, so its name, its words, and where
 * it opens are the same in its list, its body, and its notes.
 */
import type { EvidenceRow } from './work-evidence.ts';
import type { AttachedFile } from '@vantage/render';
import { dayOf, nearDay } from '../day.ts';
import { captionOf, fileNamedIn } from '../tracking/file-names.ts';
import { fileHref, fileLink, type PreviewKind } from '../tracking/file-preview.ts';
import type { ItemFile } from '../tracking/item-pages.ts';

/** A file in the item's list: how it opens, what it shows, and for a reader who may remove it, where its remove control sends DELETE. */
export interface FileView {
  readonly name: string;
  readonly href: string;
  /** How it is drawn in place, when a browser can. */
  readonly preview?: PreviewKind;
  readonly size: string;
  /** The day it was attached. */
  readonly day: string;
  readonly caption?: string;
  readonly remove?: string;
}

/** A file a text embeds, and which of the item's it is. */
export type EmbeddedFile = AttachedFile & { readonly id: string };

/** The file a text names on its item, as the text draws it. */
export type FileLookup = (name: string) => EmbeddedFile | undefined;

/** `elsewhere` is a file with a page of its own, which opens there. */
export function fileView(key: string, f: ItemFile & { readonly removable?: true }, elsewhere?: string): FileView {
  const caption = captionOf(f);
  return { name: f.name, ...(elsewhere ? { href: elsewhere } : fileLink(key, f)), size: `${f.size.toLocaleString('en-US')} bytes`, day: nearDay(dayOf(f.at)), ...(caption ? { caption } : {}), ...(f.removable ? { remove: fileHref(key, f.id) } : {}) };
}

/** Looks a text's embeds up among the item's files: a picture and a page are drawn, any other file is a link. */
export function embedsFrom(key: string, files: readonly ItemFile[]): FileLookup {
  return (name) => {
    const f = fileNamedIn(files, name);
    if (!f) return undefined;
    const { href, preview } = fileLink(key, f);
    return { id: f.id, href, show: preview === 'image' || preview === 'page' ? preview : 'link' };
  };
}

/** What the list says while it is shut and draws nothing small: its showcase, or its one file. */
export function filesSay(files: readonly ItemFile[], showcase: string | null | undefined): string | undefined {
  if (!files.length) return undefined;
  if (showcase && files.some((f) => f.id === showcase)) return files.length === 1 ? 'A showcase' : `A showcase and ${files.length - 1} more`;
  return files.length === 1 ? files[0]!.name : '';
}

/** Where its commits went, in a few words, for the fold that holds them. */
export function commitsSays(evidence: readonly EvidenceRow[]): string | undefined {
  const shas = new Set(evidence.map((x) => x.sha)).size;
  if (!shas) return undefined;
  const releases = evidence.filter((x) => x.kind === 'release');
  const released = new Set(releases.map((x) => x.sha)).size;
  return released === shas ? `All released in ${releases[0]!.name}` : released ? `${shas} landed, ${released} released` : `${shas} landed, none released yet`;
}
