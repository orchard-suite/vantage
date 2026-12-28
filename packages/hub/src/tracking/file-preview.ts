/**
 * How a browser shows a file on an item (VAN-3113): in place when it can
 * draw it, and as a download when it cannot. The hub and the app both ask
 * here, so a link never promises a preview its address refuses. It imports
 * nothing a page cannot run.
 */
import { ATTACHMENT_MAX_BYTES, attachmentKind, attachmentType } from '../sprout/attachment-kinds.ts';

/** What a preview draws: a picture, a PDF, an HTML page, Markdown as it reads, or plain text. */
export type PreviewKind = 'image' | 'pdf' | 'page' | 'markdown' | 'text';

interface StoredFile {
  readonly name: string;
  readonly contentType: string;
  readonly size: number;
}

/** How a file is shown in place, or nothing when it only downloads. Text past the limit downloads: a page would hold all of it at once. */
export function previewOf(f: StoredFile): PreviewKind | undefined {
  const type = attachmentType(f.name, f.contentType);
  if (type.startsWith('image/')) return 'image';
  const kind = attachmentKind(f.name, type);
  if (kind === 'pdf') return 'pdf';
  if (kind !== 'text') return undefined;
  if (type === 'text/html' || /\.html?$/i.test(f.name)) return 'page';
  if (f.size > ATTACHMENT_MAX_BYTES.text) return undefined;
  return type === 'text/markdown' || /\.(md|markdown)$/i.test(f.name) ? 'markdown' : 'text';
}

/** The type a preview is served as. Text is always plain, so a browser never reads it as anything that runs. */
export function previewType(kind: PreviewKind, f: Pick<StoredFile, 'name' | 'contentType'>): string {
  if (kind === 'image') return attachmentType(f.name, f.contentType);
  if (kind === 'pdf') return 'application/pdf';
  return kind === 'page' ? 'text/html; charset=utf-8' : 'text/plain; charset=utf-8';
}

/** Where an item's file downloads. */
export const fileHref = (key: string, id: string): string => `/api/v1/items/${encodeURIComponent(key)}/files/${encodeURIComponent(id)}`;

/** Where an item's file opens in place. */
export const fileViewHref = (key: string, id: string): string => `${fileHref(key, id)}/view`;

/** The download beside a preview's address. */
export const downloadOf = (view: string): string => view.replace(/\/view$/, '');

/** A file as its link needs it: where it opens, and how it is shown there when it is. */
export function fileLink(key: string, f: StoredFile & { readonly id: string }): { readonly href: string; readonly preview?: PreviewKind } {
  const preview = previewOf(f);
  return preview ? { href: fileViewHref(key, f.id), preview } : { href: fileHref(key, f.id) };
}
