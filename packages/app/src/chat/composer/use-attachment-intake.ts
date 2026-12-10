// upstream: t3code apps/web/src/components/chat/useComposerAttachmentIntake.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * How files come into the box: a paste of files or pictures, files dropped
 * on it, and the attach button's picker. A paste of words too long for the
 * message comes in as a text file. A file the box cannot send is named in a
 * notice, and the rest come in. A Word, Excel, or PowerPoint file goes to
 * the person's own store instead, and comes into the box as its mention, so
 * Sprout reads and changes it where it lives (VAN-5028 point 9). T3's
 * question attachments and its image
 * compression have no form here: a question takes words, and the hub takes
 * a picture up to the model's own limit.
 */
import { useEffect, useRef, useState, type ChangeEvent, type ClipboardEvent, type DragEvent } from 'react';
import { ATTACHMENT_IMAGE_TYPES, MESSAGE_MAX_CHARS } from '../../../../hub/src/sprout/contract.ts';
import { sendBytes } from '../../lib/api.ts';
import { useStableCallback } from '../lib/use-stable-callback.ts';
import { mentionSource } from './menu-items.ts';
import { toastManager } from '../ui/toast.tsx';
import { clipboardHtmlImageContent, clipboardImageNotReady, imagesToAttachBesidePastedText, shouldHandleComposerAttachmentPaste } from './attachment-files.ts';
import { draftFiles, type AttachmentStore } from './attachment-store.ts';
import { isMac } from './dispatch.ts';
import { isPasteAsTextShortcut, nextPastedTextFileName, pastedTextDisposition, wouldTextPasteExceedLimit } from './text-paste.ts';

/** What the picker offers: pictures the model sees, PDFs, text, and office files for the person's own store. */
export const ATTACH_ACCEPT = [...ATTACHMENT_IMAGE_TYPES, 'application/pdf', 'text/*', '.docx', '.xlsx', '.pptx', '.md', '.csv', '.json', '.yaml', '.yml', '.toml', '.xml', '.log', '.ts', '.tsx', '.js', '.py', '.go', '.rs', '.sql', '.sh', '.tf'].join(',');

export interface AttachmentIntakeInput {
  readonly draftKey: string;
  /** The words in the box now, for whether a paste still fits. */
  readonly promptLength: number;
  /** The box takes no files now: it answers a question. */
  readonly disabled: boolean;
  readonly store?: AttachmentStore;
  /** Puts a mention at the end of the box; false when the box takes none now. */
  readonly mention?: (text: string) => boolean;
}

/** An office file goes to the person's own store, never into the message. */
export const isOfficeFile = (f: File): boolean => /\.(docx|xlsx|pptx)$/i.test(f.name);

/** Saves an office file to the top of the person's own store, and answers the words that mention it. */
export async function storeOfficeFile(f: File): Promise<string> {
  const r = await sendBytes<{ file: { address: string } }>(`/api/v1/files?name=${encodeURIComponent(f.name)}`, f);
  return mentionSource(r.file.address);
}

/** A drag carries files: the browser names them by type, or by its items' kind. */
const hasFiles = (data: DataTransfer): boolean => Array.from(data.types).includes('Files') || Array.from(data.items).some((item) => item.kind === 'file');

export function useComposerAttachmentIntake({ draftKey, promptLength, disabled, store = draftFiles, mention }: AttachmentIntakeInput) {
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  // Mod+Shift+V says the next paste is words, whatever else the clipboard holds.
  const pasteAsText = useRef(false);

  const add = useStableCallback((all: readonly File[]): void => {
    const files = mention ? all.filter((f) => !isOfficeFile(f)) : all;
    for (const f of mention ? all.filter(isOfficeFile) : []) {
      storeOfficeFile(f).then(
        (words) => void (mention?.(`${words} `) || toastManager.add({ type: 'info', title: `${f.name} is in your files`, description: `Mention it as ${words}.` })),
        (e: unknown) => toastManager.add({ type: 'warning', title: `${f.name} was not saved to your files`, description: e instanceof Error && e.message ? e.message : 'That did not work.' }),
      );
    }
    if (files.length === 0) return;
    const { refused } = store.add(draftKey, files);
    if (refused.length) toastManager.add({ type: 'warning', title: refused.length === 1 ? 'A file was left out' : `${refused.length} files were left out`, description: refused.join('\n') });
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      pasteAsText.current = isPasteAsTextShortcut(event, isMac());
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  /** A paste the box takes as files, before the editor sees it; words go on to the editor. */
  const onPasteCapture = useStableCallback((event: ClipboardEvent<HTMLElement>): void => {
    const bypass = pasteAsText.current;
    pasteAsText.current = false;
    if (disabled) return;
    const data = event.clipboardData;
    const files = Array.from(data.files);
    const plainText = data.getData('text/plain');
    const html = clipboardHtmlImageContent(data.getData('text/html'));
    const claim = (): void => {
      event.preventDefault();
      event.stopPropagation();
    };
    const unreadyImages = Array.from(data.items).filter((item) => item.kind === 'file' && item.type.startsWith('image/') && item.getAsFile() === null).length;
    if (clipboardImageNotReady({ types: Array.from(data.types), files, unreadyImages })) {
      claim();
      toastManager.add({ type: 'info', title: 'The picture is still on its way', description: 'Your phone is still sending it. Paste again in a moment.' });
      return;
    }
    if (shouldHandleComposerAttachmentPaste({ files, plainText, bypassAutoAttachment: bypass, htmlIsOnlyImage: html === 'only-image' })) {
      claim();
      add(files);
      return;
    }
    add(imagesToAttachBesidePastedText({ files, plainText, bypassAutoAttachment: bypass, htmlHasImageAndText: html === 'image-and-text' }));
    const tooLong = wouldTextPasteExceedLimit({ valueLength: promptLength, selection: { start: promptLength, end: promptLength }, textLength: plainText.length, maxLength: MESSAGE_MAX_CHARS });
    if (pastedTextDisposition({ text: plainText, canAttach: true, bypassAutoAttachment: bypass, wouldExceedInputLimit: tooLong }) === 'attachment') {
      claim();
      const name = nextPastedTextFileName(store.files(draftKey).map((f) => f.file.name));
      add([new File([plainText], name, { type: 'text/plain' })]);
    }
  });

  const dropProps = {
    onDragEnterCapture: (event: DragEvent<HTMLElement>): void => {
      if (disabled || !hasFiles(event.dataTransfer)) return;
      event.preventDefault();
      setDragging(true);
    },
    onDragOverCapture: (event: DragEvent<HTMLElement>): void => {
      if (disabled || !hasFiles(event.dataTransfer)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      setDragging(true);
    },
    onDragLeaveCapture: (event: DragEvent<HTMLElement>): void => {
      if (!hasFiles(event.dataTransfer)) return;
      const next = event.relatedTarget;
      if (next instanceof Node && event.currentTarget.contains(next)) return;
      setDragging(false);
    },
    onDropCapture: (event: DragEvent<HTMLElement>): void => {
      if (!hasFiles(event.dataTransfer)) return;
      // Claimed even when the box takes none, so the browser never opens the file in place of the page.
      event.preventDefault();
      event.stopPropagation();
      setDragging(false);
      if (!disabled) add(Array.from(event.dataTransfer.files));
    },
  };

  // Escape can cancel a drag with no dragleave; the window's dragend clears the highlight.
  useEffect(() => {
    if (!dragging) return;
    const end = (): void => setDragging(false);
    window.addEventListener('dragend', end);
    window.addEventListener('drop', end);
    return () => {
      window.removeEventListener('dragend', end);
      window.removeEventListener('drop', end);
    };
  }, [dragging]);

  const pickerProps = {
    ref: picker,
    type: 'file' as const,
    multiple: true,
    hidden: true,
    accept: ATTACH_ACCEPT,
    'aria-hidden': true,
    tabIndex: -1,
    onChange: (event: ChangeEvent<HTMLInputElement>): void => {
      add(Array.from(event.currentTarget.files ?? []));
      event.currentTarget.value = '';
    },
  };

  return { add, dragging, onPasteCapture, dropProps, pickerProps, openPicker: () => picker.current?.click() };
}
