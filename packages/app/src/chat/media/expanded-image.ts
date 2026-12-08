// upstream: t3code timeline.images@81067ae2c3be73c6986eb40c315527df1d700d67
// upstream: t3code apps/web/src/components/chat/markdownImageGallery.ts@81067ae2c3be73c6986eb40c315527df1d700d67
/**
 * A picture opened large, and the pictures beside it that the arrows step
 * through: every picture in one answer, or every picture of one message.
 * One preview is open at a time, for the conversation that opened it; a
 * preview the page made an address for releases that address when it goes.
 * T3's snapshots, workspace files, and server assets have no form here:
 * Sprout's pictures are an answer's links, a diagram it drew, and the files
 * a person attached.
 */
import { createContext, useSyncExternalStore } from 'react';
import type { ImageAnnotationTarget } from './annotation.ts';

export interface ExpandedImageItem {
  readonly src: string | null;
  readonly name: string;
  readonly mimeType?: string | undefined;
  /** Revoke this address when the preview goes: the page made it for the preview. */
  readonly ownsSrc?: boolean | undefined;
  /** A draft's picture can be drawn on in place; only it has bytes to replace. */
  readonly edit?: ImageAnnotationTarget | undefined;
  /** The address on another site the picture was read from, offered as a link when it fails. */
  readonly originalUrl?: string | undefined;
}

export interface ExpandedImagePreview {
  readonly images: readonly ExpandedImageItem[];
  readonly index: number;
}

/** Opens a picture large: the timeline's preview over the conversation, or an answer's own where nothing gives one. */
export const ImageExpandContext = createContext<((preview: ExpandedImagePreview) => void) | null>(null);

/** The picture each image element in an answer stands for, so a gallery can be read from the page. */
export const markdownImageItems = new WeakMap<Element, ExpandedImageItem>();

/** The pictures of the answer this image sits in, with this one selected. */
export function markdownImageGallery(element: Element, selected: ExpandedImageItem): ExpandedImagePreview {
  const scope = element.closest('[data-image-gallery]') ?? element.closest('.chat-markdown');
  const images: ExpandedImageItem[] = [];
  let index = -1;
  for (const image of scope?.querySelectorAll('img') ?? []) {
    const registered = markdownImageItems.get(image);
    if (!registered) continue;
    if (image === element || (!markdownImageItems.has(element) && index < 0 && registered.src === selected.src)) {
      index = images.length;
      images.push(selected);
    } else {
      images.push(registered);
    }
  }
  return index < 0 ? { images: [selected], index: 0 } : { images, index };
}

export function expandedImageKey(preview: ExpandedImagePreview): string {
  return `${preview.images[preview.index]?.src ?? 'image'}:${preview.index}`;
}

interface OpenPreview {
  readonly conversation: string;
  readonly preview: ExpandedImagePreview;
}

let open: OpenPreview | null = null;
const listeners = new Set<() => void>();

const ownedSrc = (state: OpenPreview | null): string | null => {
  const item = state?.preview.images[state.preview.index];
  return item?.ownsSrc ? item.src : null;
};

function setOpen(next: OpenPreview | null): void {
  const previous = ownedSrc(open);
  open = next;
  if (previous !== null && previous !== ownedSrc(next)) URL.revokeObjectURL(previous);
  for (const listener of listeners) listener();
}

/** Opens a picture large over the conversation. */
export function openExpandedImage(conversation: string, preview: ExpandedImagePreview): void {
  setOpen({ conversation, preview });
}

export function closeExpandedImage(): void {
  setOpen(null);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** The preview open over this conversation, if any. */
export function useExpandedImage(conversation: string): ExpandedImagePreview | null {
  const state = useSyncExternalStore(subscribe, () => open, () => null);
  return state?.conversation === conversation ? state.preview : null;
}
