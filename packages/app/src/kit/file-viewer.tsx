/**
 * The files on a thing, opened over its page (VAN-3113): the file at full
 * size, a strip of every file beside it, and arrows that step through them.
 * A picture zooms and pans, a PDF opens in the browser's own reader, a page
 * opens in a frame where nothing in it runs, and Markdown and text read as
 * they are, with a button that copies the file as it was written. A file the
 * browser cannot draw is not here: its link downloads.
 *
 * `useFileViewer` takes over a plain click on any link to one of the files,
 * wherever on the page it stands: in the list, beside the line it proves, or
 * inside written text. A click with a modifier is still the browser's.
 */
import { useQuery } from '@tanstack/react-query';
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode, type Ref } from 'react';
import { PLAIN } from '../../../render/src/theme.ts';
import { downloadOf, type PreviewKind } from '../../../hub/src/tracking/file-preview.ts';
import { ChatMarkdown } from '../chat/markdown/chat-markdown.tsx';
import { useCopy } from '../chat/lib/use-copy.ts';
import { ZoomableImage, type ZoomableImageHandle } from '../chat/media/zoomable-image.tsx';
import { Button } from '../chat/ui/button.tsx';
import { cn } from '../chat/ui/cn.ts';
import { Dialog, DialogPopup, DialogTitle } from '../chat/ui/dialog.tsx';
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, CloseIcon, CopyIcon, DownloadIcon, FileIcon, OpenIcon } from '../chat/ui/icons.tsx';
import { hubFetch } from '../lib/door.ts';
import { Alert } from './alert.tsx';

/** A file the viewer shows: its name, where it opens in place, and what draws it. */
export interface ViewedFile {
  readonly name: string;
  readonly href: string;
  readonly preview: PreviewKind;
}

/** Text a frame or a reader column is held to, so it reads as a page and not as a wall. */
const SHEET = 'h-full w-full overflow-auto overscroll-contain rounded-m border border-line bg-raise';

function Unshown({ href, name }: { readonly href: string; readonly name: string }) {
  return (
    <Alert
      tone="bad"
      live
      closable={false}
      act={
        <a className="link" href={downloadOf(href)} download={name}>
          Download it
        </a>
      }
    >
      This file could not be shown here.
    </Alert>
  );
}

function Picture({ file, handle }: { readonly file: ViewedFile; readonly handle: Ref<ZoomableImageHandle> }) {
  const room = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ readonly width: number; readonly height: number }>();
  const [failed, setFailed] = useState(false);
  useLayoutEffect(() => {
    const el = room.current;
    if (!el) return;
    const read = (): void => setBox((was) => (was && was.width === el.clientWidth && was.height === el.clientHeight ? was : { width: el.clientWidth, height: el.clientHeight }));
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return (
    <div ref={room} className="flex h-full w-full items-center justify-center overflow-hidden [--media-width:100%] [&_[role=region]]:shadow-none">
      {failed ? <Unshown href={file.href} name={file.name} /> : box ? <ZoomableImage ref={handle} src={file.href} name={file.name} mimeType={/\.svg$/i.test(file.name) ? 'image/svg+xml' : undefined} box={box} onError={() => setFailed(true)} /> : null}
    </div>
  );
}

/** A written file's text, read once for the page that shows it and the button that copies it. */
const useFileText = (file: ViewedFile) =>
  useQuery({
    queryKey: ['file-text', file.href],
    queryFn: async ({ signal }) => {
      const r = await hubFetch(file.href, { signal });
      if (!r.ok) throw new Error(`the file answered ${r.status}`);
      return r.text();
    },
    staleTime: Infinity,
    retry: false,
  });

/** Copies the whole file as it was written: Markdown keeps its marks. It waits for the text, so the copy starts inside the click. */
function CopyFile({ file }: { readonly file: ViewedFile }) {
  const text = useFileText(file).data;
  const [refused, setRefused] = useState(false);
  const { copy, copied } = useCopy(() => setRefused(true));
  const press = (): void => {
    if (!text) return;
    setRefused(false);
    copy(text);
  };
  return (
    <Button size="sm" variant="outline" disabled={!text} onClick={press}>
      {copied ? <CheckIcon className="text-accent-ink" /> : <CopyIcon />}
      <span aria-live="polite">{refused ? 'Could not copy' : copied ? 'Copied' : 'Copy'}</span>
    </Button>
  );
}

function Written({ file }: { readonly file: ViewedFile }) {
  const text = useFileText(file);
  if (text.isError) return <Unshown href={file.href} name={file.name} />;
  if (text.data === undefined) return <p className="m-0 text-m text-muted">Opening the file.</p>;
  return (
    <div className={SHEET} tabIndex={0} role="region" aria-label={file.name}>
      {file.preview === 'markdown' ? <ChatMarkdown text={text.data} className="mx-auto max-w-3xl p-6 text-m" /> : <pre className="m-0 p-4 font-mono text-s whitespace-pre-wrap [overflow-wrap:anywhere]">{text.data}</pre>}
    </div>
  );
}

function Shown({ file, handle }: { readonly file: ViewedFile; readonly handle: Ref<ZoomableImageHandle> }) {
  switch (file.preview) {
    case 'image':
      return <Picture file={file} handle={handle} />;
    case 'pdf':
      return <iframe className={SHEET} title={file.name} src={file.href} />;
    case 'page':
      // The page may paint no color of its own, so its frame is white in every theme.
      return <iframe className={SHEET} style={{ background: PLAIN.paper, colorScheme: 'light' }} title={file.name} src={file.href} sandbox="allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer" />;
    case 'markdown':
    case 'text':
      return <Written file={file} />;
  }
}

const extension = (name: string): string => (name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).slice(0, 4).toUpperCase() : 'FILE');

function Thumb({ file, n, of, on, go }: { readonly file: ViewedFile; readonly n: number; readonly of: number; readonly on: boolean; readonly go: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [failed, setFailed] = useState(false);
  useLayoutEffect(() => {
    if (on) ref.current?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [on]);
  return (
    <button
      ref={ref}
      type="button"
      aria-label={`${file.name}, ${n} of ${of}`}
      aria-current={on || undefined}
      title={file.name}
      onClick={go}
      className={cn('flex h-14 w-20 shrink-0 cursor-pointer flex-col items-center justify-center gap-1 overflow-hidden rounded-s border bg-panel p-0 text-muted text-xs', on ? 'border-accent outline-2 outline-accent outline-solid' : 'border-line hover:border-line2')}
    >
      {file.preview === 'image' && !failed ? (
        <img src={file.href} alt="" loading="lazy" decoding="async" draggable={false} className="size-full object-cover object-top" onError={() => setFailed(true)} />
      ) : (
        <>
          <FileIcon className="size-4" />
          {extension(file.name)}
        </>
      )}
    </button>
  );
}

function FileViewer({ files, start, onClose }: { readonly files: readonly ViewedFile[]; readonly start: number; readonly onClose: () => void }) {
  const [at, setAt] = useState(start);
  const picture = useRef<ZoomableImageHandle>(null);
  const close = useRef<HTMLButtonElement>(null);
  const index = Math.min(at, files.length - 1);
  const file = files[index];
  if (!file) return null;
  const many = files.length > 1;
  const step = (by: -1 | 1): void => setAt((index + by + files.length) % files.length);
  const keys = (e: KeyboardEvent): void => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    // A picture zoomed in takes the arrows to pan.
    const panned = picture.current?.pan(e.key) ?? false;
    if (!panned && (!many || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight'))) return;
    e.preventDefault();
    if (!panned) step(e.key === 'ArrowLeft' ? -1 : 1);
  };
  const arrow = (by: -1 | 1) => (
    <Button size="icon" variant="outline" className={cn('self-center', by < 0 ? '[grid-area:prev]' : '[grid-area:next]')} aria-label={by < 0 ? 'Previous file' : 'Next file'} onClick={() => step(by)}>
      {by < 0 ? <ChevronLeftIcon /> : <ChevronRightIcon />}
    </Button>
  );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogPopup
        showCloseButton={false}
        initialFocus={close}
        onKeyDown={keys}
        className={cn(
          'row-span-3 row-start-1 grid h-full max-w-none grid-rows-[auto_minmax(0,1fr)_auto] gap-3 overflow-hidden p-3 narrow:rounded-none',
          many ? "grid-cols-[auto_minmax(0,1fr)_auto] [grid-template-areas:'head_head_head'_'file_file_file'_'prev_strip_next'] roomy:[grid-template-areas:'head_head_head'_'prev_file_next'_'strip_strip_strip']" : "grid-cols-1 [grid-template-areas:'head'_'file']",
        )}
      >
        <header className="flex min-w-0 items-center gap-2 [grid-area:head]">
          <DialogTitle className="min-w-0 flex-1 truncate text-m" aria-live="polite">
            {file.name}
            {many ? <span className="ms-2 font-normal text-muted">{`${index + 1} of ${files.length}`}</span> : null}
          </DialogTitle>
          <Button size="sm" variant="ghost" aria-label="Open in a new tab" title="Open in a new tab" render={<a href={file.href} target="_blank" rel="noopener" />}>
            <OpenIcon />
          </Button>
          {file.preview === 'markdown' || file.preview === 'text' ? <CopyFile key={file.href} file={file} /> : null}
          <Button size="sm" variant="outline" render={<a href={downloadOf(file.href)} download={file.name} />}>
            <DownloadIcon />
            Download
          </Button>
          <Button ref={close} size="icon-sm" variant="ghost" aria-label="Close" onClick={onClose}>
            <CloseIcon />
          </Button>
        </header>
        <div className="flex min-h-0 min-w-0 items-center justify-center [grid-area:file]">
          <Shown key={file.href} file={file} handle={picture} />
        </div>
        {many ? (
          <>
            {arrow(-1)}
            {arrow(1)}
            <nav aria-label="Files" className="flex min-w-0 overflow-x-auto overscroll-contain p-1 [grid-area:strip]">
              <div className="mx-auto flex gap-2">
                {files.map((f, i) => (
                  <Thumb key={f.href} file={f} n={i + 1} of={files.length} on={i === index} go={() => setAt(i)} />
                ))}
              </div>
            </nav>
          </>
        ) : null}
      </DialogPopup>
    </Dialog>
  );
}

/**
 * The viewer over a set of files: `onClick` goes on the element that holds
 * their links, and `viewer` is drawn beside that element, never inside it.
 */
export function useFileViewer(files: readonly ViewedFile[]): { readonly onClick: (e: MouseEvent) => void; readonly viewer: ReactNode } {
  const [open, setOpen] = useState<number>();
  const onClick = (e: MouseEvent): void => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const href = e.target instanceof Element ? e.target.closest('a[href]')?.getAttribute('href') : undefined;
    const i = files.findIndex((f) => f.href === href);
    if (i < 0) return;
    e.preventDefault();
    setOpen(i);
  };
  return { onClick, viewer: open === undefined ? null : <FileViewer files={files} start={open} onClose={() => setOpen(undefined)} /> };
}
