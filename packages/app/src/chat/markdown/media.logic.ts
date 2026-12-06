// upstream: t3code markdown.media@67bcb9f534a8b47e70216b15a085c615296f94b3
/**
 * What a picture's address in an answer is, and whether the page may draw
 * it. An answer can quote an address from anywhere, so the page loads one
 * only from the hub itself, or one that holds the picture in its own text.
 * A picture on another site is a link the reader chooses to follow: loading
 * it would tell that site who read the answer, and when.
 */
import type { Element, ElementContent, Root } from 'hast';
import { markdownLinkTarget } from './external-link.logic.ts';

export type MarkdownMediaKind = 'image' | 'video' | 'audio';

export type MarkdownMediaSource =
  /** The hub's own file, or a picture carried in the address itself: the page loads it. */
  | { readonly kind: 'drawn'; readonly url: string }
  /** A file on another site: a link there. */
  | { readonly kind: 'outside'; readonly href: string; readonly host: string }
  /** Nothing the page can load or a reader can open. */
  | { readonly kind: 'blocked' };

const BLOCKED: MarkdownMediaSource = { kind: 'blocked' };

// A picture that draws as a picture. A page or a script in a `data:` address is never one.
const INLINE_PICTURE = /^data:image\/(?:avif|bmp|gif|jpeg|png|svg\+xml|webp)[;,]/i;

/** An address in an answer's own picture that the link rules would drop, and the picture rules read. */
export const isInlineMediaAddress = (address: string): boolean => /^(?:data:image\/|blob:)/i.test(address);

/** Reads where a picture, a video, or a sound comes from. `origin` is the hub's own address. */
export function classifyMarkdownMediaSource(source: string | undefined, origin: string): MarkdownMediaSource {
  const address = source?.trim() ?? '';
  if (address === '') return BLOCKED;
  if (/^data:/i.test(address)) return INLINE_PICTURE.test(address) ? { kind: 'drawn', url: address } : BLOCKED;
  // A file this page made is at an address under the hub's own.
  if (/^blob:/i.test(address)) return origin !== '' && address.startsWith(`blob:${origin}/`) ? { kind: 'drawn', url: address } : BLOCKED;
  // A browser reads a backslash as a slash, so `\\host\share` names another site. It is read the way it loads.
  const target = markdownLinkTarget(address.replaceAll('\\', '/'), origin);
  if (target.kind === 'page') return { kind: 'drawn', url: target.href };
  if (target.kind === 'outside' && target.host !== null) return { kind: 'outside', href: target.href, host: target.host };
  return BLOCKED;
}

const IMAGE_MIME_TYPE_BY_EXTENSION = new Map([
  ['.avif', 'image/avif'],
  ['.bmp', 'image/bmp'],
  ['.heic', 'image/heic'],
  ['.heif', 'image/heif'],
  ['.gif', 'image/gif'],
  ['.ico', 'image/x-icon'],
  ['.jpeg', 'image/jpeg'],
  ['.jpg', 'image/jpeg'],
  ['.png', 'image/png'],
  ['.svg', 'image/svg+xml'],
  ['.tif', 'image/tiff'],
  ['.tiff', 'image/tiff'],
  ['.webp', 'image/webp'],
]);

const VIDEO_MIME_TYPE_BY_EXTENSION = new Map([
  ['.avi', 'video/x-msvideo'],
  ['.m4v', 'video/mp4'],
  ['.mkv', 'video/x-matroska'],
  ['.mov', 'video/quicktime'],
  ['.mp4', 'video/mp4'],
  ['.ogv', 'video/ogg'],
  ['.webm', 'video/webm'],
]);

const AUDIO_MIME_TYPE_BY_EXTENSION = new Map([
  ['.mp3', 'audio/mpeg'],
  ['.wav', 'audio/wav'],
  ['.ogg', 'audio/ogg'],
  ['.oga', 'audio/ogg'],
  ['.flac', 'audio/flac'],
  ['.aac', 'audio/aac'],
  ['.m4a', 'audio/mp4'],
  ['.opus', 'audio/ogg'],
  ['.aiff', 'audio/aiff'],
  ['.weba', 'audio/webm'],
]);

/** The file name an address ends in, with the query and the part after `#` left off. */
export function mediaFileName(source: string): string {
  const trimmed = source.trim();
  let path = trimmed.split(/[?#]/, 1)[0] ?? '';
  if (/^(?:https?:|\/\/)/i.test(trimmed)) {
    try {
      path = new URL(trimmed, 'https://media.invalid').pathname;
    } catch {
      return '';
    }
  }
  try {
    path = decodeURIComponent(path);
  } catch {
    // A name that is not valid percent-encoding is read as it stands.
  }
  return path.split(/[\\/]/).at(-1) ?? '';
}

/** The type of the file an address names, by what the address says: its `data:` type, or its extension. */
export function mediaMimeType(source: string): string | null {
  const inline = /^data:((?:image|video|audio)\/[\w.+-]+)[;,]/i.exec(source.trim())?.[1];
  if (inline) return inline.toLowerCase();
  const name = mediaFileName(source);
  const dot = name.lastIndexOf('.');
  if (dot < 0) return null;
  const extension = name.slice(dot).toLowerCase();
  return IMAGE_MIME_TYPE_BY_EXTENSION.get(extension) ?? VIDEO_MIME_TYPE_BY_EXTENSION.get(extension) ?? AUDIO_MIME_TYPE_BY_EXTENSION.get(extension) ?? null;
}

/** Whether an address names a picture, a video, or a sound, or null when it does not say. */
export function mediaKindFromPath(source: string): MarkdownMediaKind | null {
  const type = mediaMimeType(source);
  if (type === null) return null;
  return type.startsWith('audio/') ? 'audio' : type.startsWith('video/') ? 'video' : 'image';
}

/** The Markdown a picture copies as: what its author wrote. */
export function markdownImageCopy(alt: string, src: string, title: string | undefined): string {
  const escapedAlt = alt.replaceAll('\\', '\\\\').replaceAll('[', '\\[').replaceAll(']', '\\]');
  const titleSuffix = title === undefined ? '' : ` "${title.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
  return `![${escapedAlt}](${markdownDestination(src)}${titleSuffix})`;
}

// A bare Markdown destination cannot hold spaces or parentheses.
function markdownDestination(src: string): string {
  if (!/[\s<>()]/.test(src)) return src;
  const escaped = src.replaceAll('\\', '\\\\').replaceAll('<', '\\<').replaceAll('>', '\\>').replaceAll('\n', '%0A').replaceAll('\r', '%0D');
  return `<${escaped}>`;
}

/**
 * Moves a paused, unplayed video a moment in, so it shows a frame of itself
 * and not a black box. An address that names its own start time is left alone.
 */
export function prepareVideoFirstFrame(video: Pick<HTMLVideoElement, 'autoplay' | 'currentTime' | 'duration' | 'paused' | 'played' | 'seeking' | 'src'>): void {
  if (video.autoplay || !video.paused || video.seeking || video.currentTime !== 0 || video.played.length > 0 || !Number.isFinite(video.duration) || video.duration <= 0) return;
  const fragment = video.src.split('#', 2)[1];
  if (fragment && new URLSearchParams(fragment).has('t')) return;
  try {
    video.currentTime = Math.min(0.1, video.duration / 2);
  } catch {
    // A refused seek must leave the Play control usable.
  }
}

/** A sound's place or length, as minutes and seconds. */
export function audioTime(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

const STANDALONE_IMAGE_BLOCKS = new Set(['p', 'li', 'td', 'th', 'blockquote']);
const INLINE_WRAPPERS = new Set(['a', 'strong', 'em']);

const meaningful = (children: readonly ElementContent[]): ElementContent[] => children.filter((child) => !(child.type === 'text' && child.value.trim() === ''));

function soleImage(node: Element): Element | undefined {
  const children = meaningful(node.children);
  const only = children.length === 1 ? children[0] : undefined;
  if (only?.type !== 'element') return undefined;
  if (only.tagName === 'img') return only;
  return INLINE_WRAPPERS.has(only.tagName) ? soleImage(only) : undefined;
}

/**
 * Marks each picture that is all its block holds. Such a picture owns its
 * line, so it can hold a frame of its own while it loads; a picture in a
 * line of text cannot, without pushing the words around.
 */
export function markStandaloneImages(node: Root | Element): void {
  if (node.type === 'element' && STANDALONE_IMAGE_BLOCKS.has(node.tagName)) {
    const image = soleImage(node);
    if (image) image.properties = { ...image.properties, dataStandalone: true };
  }
  for (const child of node.children) if (child.type === 'element') markStandaloneImages(child);
}
