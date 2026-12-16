/**
 * The files a person sends Sprout with a message. Each is kept in the blob
 * store under its conversation, named by its bytes' hash and an extension
 * that says how it is served and read, and goes when its conversation goes.
 * A turn hands each to Claude Code as the model reads it: a picture, a PDF,
 * or a text document. Sprout has no disk of its own to read a file from.
 * A picture a tool returns is kept the same way, so the chat can show what
 * the model looked at.
 */
import { createHash } from 'node:crypto';
import type { SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import type { BlobStore } from '../blob/blob.ts';
import type { AppContext } from '../context.ts';
import { HttpError } from '../http.ts';
import { ATTACHMENT_MAX_BYTES, attachmentKind, attachmentType, type AttachmentKind, type EventBody, type SproutAttachment } from './contract.ts';
import type { TurnReader } from './translate.ts';

/** How each extension is served and read; an id's extension is one of these. */
const SERVED: Readonly<Record<string, { readonly type: string; readonly kind: AttachmentKind }>> = {
  png: { type: 'image/png', kind: 'image' },
  jpg: { type: 'image/jpeg', kind: 'image' },
  gif: { type: 'image/gif', kind: 'image' },
  webp: { type: 'image/webp', kind: 'image' },
  pdf: { type: 'application/pdf', kind: 'pdf' },
  txt: { type: 'text/plain; charset=utf-8', kind: 'text' },
};
const EXTENSION: Readonly<Record<string, string>> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'application/pdf': 'pdf' };

/** The first bytes each kind of picture and a PDF must start with, so a file is what its type says. */
const MAGIC: Readonly<Record<string, readonly (readonly number[])[]>> = {
  png: [[0x89, 0x50, 0x4e, 0x47]],
  jpg: [[0xff, 0xd8, 0xff]],
  gif: [[0x47, 0x49, 0x46, 0x38]],
  webp: [[0x52, 0x49, 0x46, 0x46]],
  pdf: [[0x25, 0x50, 0x44, 0x46]],
};

/** One block of what a person says to Claude Code. */
export type ContentBlockParam = Exclude<SDKUserMessage['message']['content'], string>[number];

const ID = /^[0-9a-f]{64}\.(png|jpg|gif|webp|pdf|txt)$/;
const prefix = (conversationId: string): string => `sprout/${conversationId}/`;
/** Where a file of a conversation is kept: every key under it goes when the conversation does. */
export const keyOf = (conversationId: string, id: string): string => `${prefix(conversationId)}${id}`;

/** How an id is served: its type and kind, or nothing for an id the hub never gave. */
export function servedAs(id: string): { readonly type: string; readonly kind: AttachmentKind } | undefined {
  return ID.test(id) ? SERVED[id.slice(id.lastIndexOf('.') + 1)] : undefined;
}

/** A file a person gives, checked: refused with a reason when the model cannot read it, it is too large, or it is not what its type says; else its id (its bytes' hash and extension) and how it is served. */
export function checkedFile(name: string, type: string, bytes: Uint8Array): { readonly id: string; readonly mimeType: string; readonly served: string; readonly kind: AttachmentKind } {
  const kind = attachmentKind(name, type);
  if (!kind) throw new HttpError(415, `Sprout reads pictures (PNG, JPEG, GIF, WebP), PDFs, and text files; ${name} is none of these`);
  if (bytes.length === 0) throw new HttpError(400, `${name} is empty`);
  if (bytes.length > ATTACHMENT_MAX_BYTES[kind]) throw new HttpError(413, `${name} is larger than ${ATTACHMENT_MAX_BYTES[kind] / 1024 / 1024} MB`);
  const mimeType = kind === 'text' ? 'text/plain' : attachmentType(name, type);
  const ext = EXTENSION[mimeType] ?? 'txt';
  if (kind === 'text' && !isUtf8(bytes)) throw new HttpError(415, `${name} is not text`);
  if (MAGIC[ext] && !MAGIC[ext].some((m) => m.every((b, i) => bytes[i] === b))) throw new HttpError(415, `${name} is not the ${kind === 'pdf' ? 'PDF' : 'picture'} its type says`);
  return { id: `${createHash('sha256').update(bytes).digest('hex')}.${ext}`, mimeType, served: SERVED[ext]!.type, kind };
}

/** Keeps one file a person sends, once it passes checkedFile. */
export async function keepAttachment(blob: BlobStore, conversationId: string, name: string, type: string, bytes: Uint8Array): Promise<SproutAttachment> {
  const f = checkedFile(name, type, bytes);
  // The same bytes keep one copy; a file already there is not written again.
  if ((await blob.size(keyOf(conversationId, f.id))) === undefined) await blob.put(keyOf(conversationId, f.id), bytes, f.served);
  return { id: f.id, name: name.slice(0, 200) || 'file', mimeType: f.mimeType, size: bytes.length };
}

/** A file of the conversation, with how it is served; nothing for an id it does not hold. */
export async function readAttachment(blob: BlobStore, conversationId: string, id: string): Promise<{ readonly bytes: Uint8Array; readonly type: string; readonly kind: AttachmentKind } | undefined> {
  const served = servedAs(id);
  if (!served) return undefined;
  const bytes = await blob.get(keyOf(conversationId, id));
  return bytes ? { bytes, ...served } : undefined;
}

/** A picture a tool returned, named as a file of the conversation is: by its bytes' hash. */
export interface ViewedPicture {
  readonly id: string;
  readonly bytes: Uint8Array;
  readonly type: string;
}

/** Names a picture a tool returned; nothing for a type the chat does not show, or one too large to keep. */
export function viewedPicture(mediaType: string, data: string): ViewedPicture | undefined {
  const ext = EXTENSION[mediaType];
  if (!ext || SERVED[ext]?.kind !== 'image') return undefined;
  const bytes = new Uint8Array(Buffer.from(data, 'base64'));
  if (bytes.length === 0 || bytes.length > ATTACHMENT_MAX_BYTES.image) return undefined;
  return { id: `${createHash('sha256').update(bytes).digest('hex')}.${ext}`, bytes, type: SERVED[ext].type };
}

/**
 * Reads one of Claude Code's messages and keeps the pictures its tools
 * returned before the events that name them are written, so the chat never
 * asks for one not kept yet. A picture that fails to keep is logged, and the
 * turn goes on without it.
 */
export async function readKeepingPictures(ctx: Pick<AppContext, 'blob' | 'log'>, conversationId: string, reader: TurnReader, m: SDKMessage): Promise<EventBody[]> {
  const events = reader.read(m);
  await Promise.all(
    reader.takePictures().map(async (p) => {
      try {
        if ((await ctx.blob.size(keyOf(conversationId, p.id))) === undefined) await ctx.blob.put(keyOf(conversationId, p.id), p.bytes, p.type);
      } catch (error) {
        ctx.log.error('sprout.picture.failed', { conversationId, error });
      }
    }),
  );
  return events;
}

/** Whether the conversation holds every file a message names; a send naming one it does not is refused. */
export async function holdsAttachments(blob: BlobStore, conversationId: string, attachments: readonly SproutAttachment[]): Promise<boolean> {
  const sizes = await Promise.all(attachments.map((a) => (servedAs(a.id) ? blob.size(keyOf(conversationId, a.id)) : undefined)));
  return sizes.every((s, i) => s !== undefined && s === attachments[i]!.size);
}

/** The blocks a turn hands the model before the person's words: each file as the model reads it, then its name for a write that takes a file. A file gone from the store is said to be gone. */
export async function attachmentBlocks(blob: BlobStore, conversationId: string, attachments: readonly SproutAttachment[]): Promise<ContentBlockParam[]> {
  const blocks: ContentBlockParam[] = [];
  for (const a of attachments) {
    const file = await readAttachment(blob, conversationId, a.id);
    if (!file) blocks.push({ type: 'text', text: `(The file ${a.name} is no longer kept.)` });
    else if (file.kind === 'image') blocks.push({ type: 'image', source: { type: 'base64', media_type: imageType(a.id), data: Buffer.from(file.bytes).toString('base64') } });
    else if (file.kind === 'pdf') blocks.push({ type: 'document', title: a.name, source: { type: 'base64', media_type: 'application/pdf', data: Buffer.from(file.bytes).toString('base64') } });
    else blocks.push({ type: 'document', title: a.name, source: { type: 'text', media_type: 'text/plain', data: new TextDecoder().decode(file.bytes) } });
    if (file) blocks.push({ type: 'text', text: `(The person sent ${a.name}. To attach or save it, send chat:${a.id} as its data.)` });
  }
  return blocks;
}

/** Copies a conversation's files to its fork, so the copy's messages and pictures still show. */
export async function copyAttachments(blob: BlobStore, from: string, to: string): Promise<void> {
  for (const key of await blob.list(prefix(from))) {
    const id = key.slice(prefix(from).length);
    const served = servedAs(id);
    const bytes = served ? await blob.get(key) : undefined;
    if (served && bytes) await blob.put(keyOf(to, id), bytes, served.type);
  }
}

/** Deletes the files of conversations that are gone. */
export async function forgetAttachments(blob: BlobStore, conversationIds: readonly string[]): Promise<void> {
  for (const id of conversationIds) {
    const keys = await blob.list(prefix(id));
    await Promise.all(keys.map((k) => blob.delete(k)));
  }
}

function imageType(id: string): 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp' {
  const ext = id.slice(id.lastIndexOf('.') + 1);
  return ext === 'jpg' ? 'image/jpeg' : ext === 'gif' ? 'image/gif' : ext === 'webp' ? 'image/webp' : 'image/png';
}

function isUtf8(bytes: Uint8Array): boolean {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return !bytes.includes(0);
  } catch {
    return false;
  }
}
