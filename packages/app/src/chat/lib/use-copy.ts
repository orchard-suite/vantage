// upstream: t3code kit.controls@7c6d78336c9655ac43953bbe0d82c0fa165269a2
/**
 * Copies to the clipboard and says so for a moment. Text can carry other
 * forms beside it, such as HTML, so a mail or a document pastes a real
 * table where a plain field pastes its text. A picture is handed to the
 * clipboard while it is still being made, so the copy starts inside the
 * click. `copied` is true for two seconds after a copy lands, or for
 * `copiedMs`, then false again. A browser that refuses the copy calls
 * `onError` with why.
 */
import { useEffect, useRef, useState } from 'react';
import { useStableCallback } from './use-stable-callback.ts';

const COPIED_MS = 2000;
const NO_CLIPBOARD = 'This browser does not let a page copy.';

type Flavors = Readonly<Record<string, string>>;

/** The copy a page could make before it had a clipboard: select a hidden field and ask the browser to copy it. */
function writeTextWithExecCommand(value: string, flavors?: Flavors, requireHtml = false): boolean {
  if (typeof document === 'undefined' || typeof document.execCommand !== 'function') return false;

  const textarea = document.createElement('textarea');
  textarea.value = value;
  textarea.setAttribute('readonly', '');
  textarea.setAttribute('aria-hidden', 'true');
  textarea.style.position = 'fixed';
  textarea.style.top = '0';
  textarea.style.left = '0';
  textarea.style.opacity = '0';
  textarea.style.fontSize = '16px';

  const previouslyFocused = document.activeElement;
  let copiedHtml = false;
  const copy = (event: ClipboardEvent) => {
    if (!flavors || !event.clipboardData) return;
    event.clipboardData.setData('text/plain', value);
    for (const [type, data] of Object.entries(flavors)) event.clipboardData.setData(type, data);
    event.preventDefault();
    copiedHtml = Boolean(flavors['text/html']);
  };
  document.body.appendChild(textarea);
  textarea.addEventListener('copy', copy);
  try {
    textarea.focus({ preventScroll: true });
    textarea.select();
    textarea.setSelectionRange(0, value.length);
    return document.execCommand('copy') && (!requireHtml || copiedHtml);
  } catch {
    return false;
  } finally {
    textarea.removeEventListener('copy', copy);
    textarea.remove();
    if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus();
  }
}

/**
 * Puts text on the clipboard, with any other forms beside it. Resolves to
 * false when there was nothing to copy. `requireHtml` fails the copy when
 * its HTML form cannot go with it, instead of leaving only the text.
 */
export async function writeTextToClipboard(value: string, flavors?: Flavors, options?: { readonly requireHtml?: boolean }): Promise<boolean> {
  if (typeof window === 'undefined') throw new Error(NO_CLIPBOARD);
  if (!value) return false;
  const extra = flavors ? Object.fromEntries(Object.entries(flavors).filter(([type]) => type !== 'text/plain')) : undefined;

  const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
  if (!clipboard?.writeText) {
    if (writeTextWithExecCommand(value, extra, options?.requireHtml)) return true;
    throw new Error(NO_CLIPBOARD);
  }

  if (extra && typeof ClipboardItem !== 'undefined' && typeof clipboard.write === 'function') {
    try {
      await clipboard.write([
        new ClipboardItem({
          'text/plain': new Blob([value], { type: 'text/plain' }),
          ...Object.fromEntries(Object.entries(extra).map(([type, data]) => [type, new Blob([data], { type })])),
        }),
      ]);
      return true;
    } catch {
      // Some browsers take HTML and refuse a form of their neighbour's making.
      const html = extra['text/html'];
      if (html) {
        try {
          await clipboard.write([new ClipboardItem({ 'text/plain': new Blob([value], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) })]);
          return true;
        } catch {
          // The text alone is tried below.
        }
      }
    }
  }
  if (options?.requireHtml) {
    if (writeTextWithExecCommand(value, extra, true)) return true;
    throw new Error('This browser did not take the HTML form of the copy.');
  }
  await clipboard.writeText(value);
  return true;
}

/** Takes a maker, so the write starts inside the click while the picture is still being made. */
export async function writePngToClipboard(png: () => Promise<Blob>): Promise<boolean> {
  const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
  if (typeof clipboard?.write !== 'function' || typeof ClipboardItem === 'undefined') throw new Error(NO_CLIPBOARD);
  const image = png();
  // The clipboard can refuse before it reads the picture; its own refusal then reports the copy.
  void image.catch(() => undefined);
  // Safari refuses a clipboard write that starts after an await, so it is handed the promise.
  await clipboard.write([new ClipboardItem({ 'image/png': image })]);
  return true;
}

/** Copies in several forms, and tells `onError` which one failed. */
export function useCopyToClipboard<Context = void>({ copiedMs = COPIED_MS, onError }: { readonly copiedMs?: number; readonly onError?: (error: Error, context: Context) => void } = {}): {
  copyToClipboard: (value: string, context: Context, flavors?: Flavors, options?: { readonly requireHtml?: boolean }) => void;
  copyPngToClipboard: (png: () => Promise<Blob>, context: Context) => void;
  copied: boolean;
} {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
  const settle = (write: Promise<boolean>, context: Context): void => {
    write.then(
      (didCopy) => {
        if (!didCopy) return;
        if (timer.current !== null) clearTimeout(timer.current);
        setCopied(true);
        timer.current = setTimeout(() => setCopied(false), copiedMs);
      },
      (error: unknown) => onError?.(error instanceof Error ? error : new Error(String(error)), context),
    );
  };
  const copyToClipboard = useStableCallback((value: string, context: Context, flavors?: Flavors, options?: { readonly requireHtml?: boolean }): void => settle(writeTextToClipboard(value, flavors, options), context));
  const copyPngToClipboard = useStableCallback((png: () => Promise<Blob>, context: Context): void => settle(writePngToClipboard(png), context));
  return { copyToClipboard, copyPngToClipboard, copied };
}

/** Copies text, the one form most buttons need. */
export function useCopy(onError?: (error: Error) => void, copiedMs: number = COPIED_MS): { copy: (text: string) => void; copied: boolean } {
  const { copyToClipboard, copied } = useCopyToClipboard<void>({ copiedMs, ...(onError ? { onError } : {}) });
  return { copy: (text) => copyToClipboard(text, undefined), copied };
}
