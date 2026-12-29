// upstream: t3code apps/web/src/components/chat/composerAttachmentFiles.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * Which files the box takes, and which paste is a paste of files. Sprout
 * reads pictures, PDFs, and text (the hub's `attachmentKind`); a picture of
 * a type the model cannot see is refused by name, never sent as a file.
 * T3's HEIC, DNG, SVG, and video paths have no form here: the hub keeps
 * only what the model reads.
 */
import { attachmentKind, attachmentType } from '../../../../hub/src/sprout/contract.ts';

export type ComposerAttachmentFileKind = 'image' | 'file' | 'unsupported-image' | 'unsupported';

/** How the box takes a file: as a picture, as a file the model reads, or not at all. */
export function classifyComposerAttachmentFile(file: Pick<File, 'name' | 'type'>): ComposerAttachmentFileKind {
  const kind = attachmentKind(file.name, file.type);
  if (kind === 'image') return 'image';
  if (kind) return 'file';
  return file.type.toLowerCase().startsWith('image/') ? 'unsupported-image' : 'unsupported';
}

/** A file whose browser gave no type, given the type its name says, so the hub and the strip read it alike. */
export function normalizeComposerFileMimeType(file: File): File {
  const type = attachmentType(file.name, file.type);
  if (type === file.type || type === '') return file;
  return new File([file], file.name, { type, lastModified: file.lastModified });
}

/** A file's name, type, and size: two files alike in all three may be one file dropped twice, which only their bytes say (`composerFilesHaveSameBytes`). */
export function composerFileDedupKey(file: Pick<File, 'name' | 'type' | 'size'>): string {
  return `${file.type}\u0000${file.size}\u0000${file.name}`;
}

/** Whether two files hold the same bytes; one that cannot be read is like no other. */
export async function composerFilesHaveSameBytes(left: File, right: File): Promise<boolean> {
  if (left === right) return true;
  if (left.size !== right.size) return false;
  const read = await Promise.all([left.arrayBuffer(), right.arrayBuffer()]).catch(() => null);
  if (!read) return false;
  const [a, b] = [new Uint8Array(read[0]), new Uint8Array(read[1])];
  return a.every((byte, i) => byte === b[i]);
}

/**
 * A browser's Copy Image puts only an <img> in text/html; a chat message puts its text
 * beside the <img>; rich text sources (Word, Pages) put only the text there.
 */
export function clipboardHtmlImageContent(html: string): 'only-image' | 'image-and-text' | 'none' {
  if (html.length === 0) return 'none';
  const body = new DOMParser().parseFromString(html, 'text/html').body;
  if (body.querySelector('img') === null) return 'none';
  return (body.textContent ?? '').trim().length === 0 ? 'only-image' : 'image-and-text';
}

function isPastedImageFile(file: File): boolean {
  const kind = classifyComposerAttachmentFile(file);
  return kind === 'image' || kind === 'unsupported-image';
}

/**
 * macOS Universal Clipboard fetches a photo from the phone on demand, so a first paste can offer
 * only an image the browser cannot read yet: an item with no file, or an empty file.
 */
export function clipboardImageNotReady(input: { readonly types: ReadonlyArray<string>; readonly files: ReadonlyArray<File>; readonly unreadyImages: number }): boolean {
  // Text, HTML and links beside the image paste as usual.
  if (input.types.some((type) => type !== 'Files')) return false;
  if (input.files.length === 0) return input.unreadyImages > 0;
  return input.files.every((file) => file.size === 0 && classifyComposerAttachmentFile(file) === 'image');
}

/** The images of a message copied with its text: they attach while the text pastes as text. */
export function imagesToAttachBesidePastedText(input: { readonly files: ReadonlyArray<File>; readonly plainText: string; readonly bypassAutoAttachment?: boolean; readonly htmlHasImageAndText: boolean }): File[] {
  if (input.bypassAutoAttachment || input.plainText.length === 0 || !input.htmlHasImageAndText) return [];
  return input.files.filter(isPastedImageFile);
}

/** Whether a paste is a paste of files, which the box attaches, rather than of words, which it types. */
export function shouldHandleComposerAttachmentPaste(input: { readonly files: ReadonlyArray<File>; readonly plainText: string; readonly bypassAutoAttachment?: boolean; readonly htmlIsOnlyImage?: boolean }): boolean {
  // Paste as Text keeps the text even when the source also put an image of it on the clipboard.
  if (input.bypassAutoAttachment && input.plainText.length > 0) return false;
  const hasImage = input.files.some(isPastedImageFile);
  if (input.plainText.length === 0) return hasImage || input.files.some((file) => classifyComposerAttachmentFile(file) === 'file');
  // Rich text sources (Word, Pages) add a picture of the text. Copy Image adds the image URL as
  // text beside an <img>, and a Finder copy adds the file names.
  const lines = input.plainText.split(/\r?\n/).filter((line) => line.length > 0);
  if (lines.length === 0) return hasImage;
  const names = new Set(input.files.map((file) => file.name));
  if (lines.every((line) => names.has(line))) return true;
  return hasImage && input.htmlIsOnlyImage === true;
}
