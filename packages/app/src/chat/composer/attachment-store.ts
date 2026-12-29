/**
 * The files in each draft, by draft key, until they are sent. They live in
 * this page only: a file is the person's own bytes, read on send, and a
 * reload asks for it again. The words of the draft are kept by the draft
 * store. Each picture has a preview address for as long as it is in a draft
 * or on its way; whoever ends that releases it.
 */
import { useSyncExternalStore } from 'react';
import { ATTACHMENT_MAX_BYTES, ATTACHMENTS_PER_MESSAGE, attachmentKind } from '../../../../hub/src/sprout/contract.ts';
import type { ShownFile } from './attachment-strip.tsx';
import { classifyComposerAttachmentFile, composerFileDedupKey, composerFilesHaveSameBytes, normalizeComposerFileMimeType } from './attachment-files.ts';

export interface DraftFile {
  readonly id: string;
  readonly file: File;
  readonly kind: 'image' | 'file';
  /** The picture's preview address; none for a file that is not a picture. */
  readonly preview: string | null;
}

export interface AttachmentStore {
  files(key: string): readonly DraftFile[];
  /** Adds what the box can send; answers why each other file was left out. An exact repeat of a file in the draft leaves again once its bytes are read. */
  add(key: string, files: readonly File[]): { readonly added: number; readonly refused: readonly string[] };
  remove(key: string, id: string): void;
  /** Swaps a draft picture's bytes for new ones, as drawing on it does; answers its new preview address. */
  replace(key: string, id: string, file: File): string | null;
  /** Takes the draft's files out for a send: their previews stay until the send releases them. */
  take(key: string): readonly DraftFile[];
  /** Puts files back after a send that failed, ahead of any added since. */
  restore(key: string, files: readonly DraftFile[]): void;
  subscribe(listener: () => void): () => void;
}

const NONE: readonly DraftFile[] = [];
const MB = 1024 * 1024;

const previewOf = (file: File): string | null => (typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : null);

/** Lets go of the previews of files no longer shown. */
export function releaseDraftFiles(files: readonly DraftFile[]): void {
  for (const f of files) if (f.preview && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(f.preview);
}

/** Why a file cannot go, or nothing when it can. */
export function refusal(file: File): string | undefined {
  const kind = classifyComposerAttachmentFile(file);
  if (kind === 'unsupported-image') return `${file.name}: send PNG, JPEG, GIF, or WebP pictures.`;
  if (kind === 'unsupported') return `${file.name}: send pictures, PDFs, or text files.`;
  const limit = ATTACHMENT_MAX_BYTES[attachmentKind(file.name, file.type) ?? 'text'];
  if (file.size === 0) return `${file.name} is empty.`;
  if (file.size > limit) return `${file.name} is larger than ${limit / MB} MB.`;
  return undefined;
}

export function createAttachmentStore(): AttachmentStore {
  const byKey = new Map<string, readonly DraftFile[]>();
  const listeners = new Set<() => void>();
  let next = 0;
  const set = (key: string, files: readonly DraftFile[]): void => {
    if (files.length) byKey.set(key, files);
    else byKey.delete(key);
    for (const l of listeners) l();
  };
  const remove = (key: string, id: string): void => {
    const have = byKey.get(key) ?? NONE;
    const gone = have.filter((f) => f.id === id);
    if (!gone.length) return;
    releaseDraftFiles(gone);
    set(key, have.filter((f) => f.id !== id));
  };
  /** Takes a repeat out, while the file it repeats is still in the draft beside it. */
  const dropRepeat = async (key: string, repeat: DraftFile, of: readonly DraftFile[]): Promise<void> => {
    for (const first of of) {
      if (!(await composerFilesHaveSameBytes(first.file, repeat.file))) continue;
      const have = byKey.get(key) ?? NONE;
      if (!have.includes(first) || !have.includes(repeat)) continue;
      remove(key, repeat.id);
      return;
    }
  };
  return {
    files: (key) => byKey.get(key) ?? NONE,
    add(key, incoming) {
      const have = byKey.get(key) ?? NONE;
      const refused: string[] = [];
      const added: DraftFile[] = [];
      for (const raw of incoming) {
        const file = normalizeComposerFileMimeType(raw);
        const why = refusal(file);
        if (why) {
          refused.push(why);
          continue;
        }
        if (have.length + added.length >= ATTACHMENTS_PER_MESSAGE) {
          refused.push(`A message takes at most ${ATTACHMENTS_PER_MESSAGE} files.`);
          break;
        }
        const kind = classifyComposerAttachmentFile(file) === 'image' ? 'image' : 'file';
        added.push({ id: `file-${++next}`, file, kind, preview: kind === 'image' ? previewOf(file) : null });
      }
      const all = [...have, ...added];
      if (added.length) set(key, all);
      for (const [i, f] of added.entries()) {
        const alike = all.slice(0, have.length + i).filter((x) => composerFileDedupKey(x.file) === composerFileDedupKey(f.file));
        if (alike.length) void dropRepeat(key, f, alike);
      }
      return { added: added.length, refused };
    },
    remove,
    replace(key, id, file) {
      const have = byKey.get(key) ?? NONE;
      const was = have.find((f) => f.id === id);
      if (!was) return null;
      const preview = was.kind === 'image' ? previewOf(file) : null;
      releaseDraftFiles([was]);
      set(key, have.map((f) => (f.id === id ? { ...f, file, preview } : f)));
      return preview;
    },
    take(key) {
      const have = byKey.get(key) ?? NONE;
      if (have.length) set(key, NONE);
      return have;
    },
    restore(key, files) {
      if (files.length) set(key, [...files, ...(byKey.get(key) ?? NONE)].slice(0, ATTACHMENTS_PER_MESSAGE));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** Draft files as the strip and a message on its way show them. */
export function shownDraftFiles(files: readonly DraftFile[]): ShownFile[] {
  return files.map((f) => ({ id: f.id, name: f.file.name, size: f.file.size, kind: f.kind, src: f.preview, file: f.file }));
}

/** This page's draft files. */
export const draftFiles: AttachmentStore = createAttachmentStore();

/** A draft's files, drawn again when they change. */
export function useDraftFiles(key: string, store: AttachmentStore = draftFiles): readonly DraftFile[] {
  return useSyncExternalStore(
    store.subscribe,
    () => store.files(key),
    () => NONE,
  );
}
