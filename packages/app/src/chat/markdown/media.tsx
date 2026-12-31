// upstream: t3code markdown.media@7c6d78336c9655ac43953bbe0d82c0fa165269a2
/**
 * A picture, a video, or a sound in an answer. One the hub serves is drawn
 * in place: a picture holds its frame while it loads, a video plays with
 * the browser's own controls, and a sound is a small player on the line. A
 * file on another site stays a link, and an address the page cannot load
 * says so in words.
 */
import { createContext, use, useEffect, useRef, useState } from 'react';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';
import { OpenIcon, PauseIcon, PlayIcon, RefreshIcon, WarningIcon } from '../ui/icons.tsx';
import { MiddleTruncate } from '../ui/middle-truncate.tsx';
import { Spinner } from '../ui/spinner.tsx';
import { ImageExpandContext, markdownImageGallery, markdownImageItems } from '../media/expanded-image.ts';
import { WebLink } from '../../kit/web-link.tsx';
import { audioTime, classifyMarkdownMediaSource, markdownImageCopy, mediaFileName, mediaKindFromPath, prepareVideoFirstFrame, type MarkdownMediaKind } from './media.logic.ts';

const MEDIA_MAX_WIDTH = 'max-w-[min(100%,30rem)]';
const MEDIA_BOUNDS = cn('max-h-[30rem]', MEDIA_MAX_WIDTH);
const MEDIA_FRAME = 'rounded-m border border-line';
const UNAVAILABLE: Record<MarkdownMediaKind, string> = { image: 'Image unavailable', video: 'Video unavailable', audio: 'Audio unavailable' };

/** True inside a link, where a picture cannot be a link of its own. */
export const MarkdownLinkContext = createContext(false);
/** Whether the answer is still being written. */
export const ChatMarkdownStreamingContext = createContext(false);

/** Whether an element has come near the part of the page shown, so a file loads only once it may be seen. */
function useNearView<Target extends Element>(): { readonly target: React.RefObject<Target | null>; readonly near: boolean } {
  const target = useRef<Target>(null);
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const element = target.current;
    if (!element || near) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setNear(true);
      },
      { rootMargin: '200px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [near]);
  return { target, near };
}

function UnavailableLabel({ kind, alt }: { readonly kind: MarkdownMediaKind; readonly alt: string }) {
  return (
    <span data-thread-find-ignore="" className="inline-flex items-center gap-1.5">
      <WarningIcon className="size-3.5 shrink-0" />
      {[UNAVAILABLE[kind], alt.trim()].filter(Boolean).join(' · ')}
    </span>
  );
}

function MediaUnavailable({ kind, alt, copyMarkdown }: { readonly kind: MarkdownMediaKind; readonly alt: string; readonly copyMarkdown: string }) {
  return (
    <span data-markdown-copy={copyMarkdown} className="inline-block rounded-s border border-line bg-sunken px-2 py-1 text-xs text-muted">
      <UnavailableLabel kind={kind} alt={alt} />
    </span>
  );
}

/**
 * A picture alone on its line holds a frame until it has loaded, so the
 * text under it does not jump; a picture in a line of text draws as it
 * arrives. One that fails says so with its own words.
 */
function MarkdownPicture({ src, alt, copyMarkdown, standalone }: { readonly src: string; readonly alt: string; readonly copyMarkdown: string; readonly standalone: boolean }) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const expand = use(ImageExpandContext);
  const insideLink = use(MarkdownLinkContext);
  const item = { src, name: alt.trim() || mediaFileName(src) || 'Image' };
  // A picture the browser already holds is complete before `onLoad` can fire.
  const markLoadedIfComplete = (image: HTMLImageElement | null) => {
    if (image?.complete && image.naturalWidth > 0) setLoaded(true);
    if (!image) return;
    // The answer's gallery reads its pictures from the page, each by the element that shows it.
    markdownImageItems.set(image, item);
    return () => void markdownImageItems.delete(image);
  };
  // Inside a link, a press follows the link; elsewhere it opens the picture large among the answer's others.
  const open = expand && !insideLink ? { role: 'button', tabIndex: 0, 'aria-label': `Expand ${item.name}`, onClick: (event: React.MouseEvent<HTMLImageElement>) => expand(markdownImageGallery(event.currentTarget, item)), onKeyDown: (event: React.KeyboardEvent<HTMLImageElement>) => { if (event.key !== 'Enter' && event.key !== ' ') return; event.preventDefault(); expand(markdownImageGallery(event.currentTarget, item)); } } : {};
  const events = {
    onLoad: () => {
      setLoaded(true);
      setFailed(false);
    },
    onError: () => {
      setFailed(true);
      setLoaded(false);
    },
  };

  if (!failed && (!standalone || loaded)) {
    return <img ref={markLoadedIfComplete} src={src} alt={alt} data-markdown-copy={copyMarkdown} decoding="async" loading="lazy" className={cn('inline-block h-auto w-auto object-contain', MEDIA_BOUNDS, MEDIA_FRAME, open.onClick && 'cursor-zoom-in')} {...events} {...open} />;
  }
  if (!standalone) return <MediaUnavailable kind="image" alt={alt} copyMarkdown={copyMarkdown} />;
  return (
    <span data-markdown-copy={copyMarkdown} className={cn('relative inline-block aspect-video w-full overflow-hidden bg-sunken', MEDIA_MAX_WIDTH, MEDIA_FRAME)} {...(failed ? { role: 'alert' as const } : { role: 'status' as const, 'aria-label': 'Loading image' })}>
      {failed ? (
        <span className="flex size-full items-center justify-center p-2 text-center text-xs text-muted">
          <UnavailableLabel kind="image" alt={alt} />
        </span>
      ) : (
        <img ref={markLoadedIfComplete} src={src} alt={alt} decoding="async" loading="lazy" draggable={false} className="invisible absolute inset-0 size-full" {...events} />
      )}
    </span>
  );
}

/** A video with the browser's own controls. It asks for its file only near the part of the page shown, and stops when the page is hidden. */
function MarkdownVideo({ src, label, copyMarkdown }: { readonly src: string; readonly label: string; readonly copyMarkdown: string }) {
  const { target, near } = useNearView<HTMLSpanElement>();
  const video = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    const pauseWhenHidden = () => {
      // A video shown full screen can still be seen while its page is hidden.
      if (document.hidden && !document.fullscreenElement?.contains(element)) element.pause();
    };
    document.addEventListener('visibilitychange', pauseWhenHidden);
    return () => {
      document.removeEventListener('visibilitychange', pauseWhenHidden);
      element.pause();
    };
  }, [attempt, failed]);

  return (
    <span ref={target} className={cn('relative inline-block w-full align-middle', MEDIA_MAX_WIDTH)} data-markdown-copy={copyMarkdown}>
      {failed ? (
        <span role="alert" className="flex aspect-video max-h-full w-full flex-col items-center justify-center gap-3 rounded-m border border-line bg-sunken p-4 text-center text-sm text-muted">
          <UnavailableLabel kind="video" alt={label} />
          <span className="flex flex-wrap items-center justify-center gap-2">
            <Button
              type="button"
              size="compact"
              variant="secondary"
              onClick={() => {
                setFailed(false);
                setAttempt((current) => current + 1);
              }}
            >
              <RefreshIcon />
              Retry video
            </Button>
            <Button size="compact" variant="secondary" render={<a href={src} target="_blank" rel="noopener noreferrer" />}>
              <OpenIcon />
              Open in browser
            </Button>
          </span>
        </span>
      ) : (
        <video
          key={attempt}
          ref={video}
          src={src}
          aria-label={label.trim() || 'Video preview'}
          controls
          playsInline
          preload={near ? 'metadata' : 'none'}
          className={cn('aspect-video max-h-full w-full bg-sunken object-contain', MEDIA_BOUNDS, MEDIA_FRAME)}
          onLoadedMetadata={(event) => prepareVideoFirstFrame(event.currentTarget)}
          onError={() => setFailed(true)}
        />
      )}
    </span>
  );
}

/** A sound as a small player on the line: play or pause, its name, and how far along it is. */
function MarkdownAudio({ src, name, copyMarkdown }: { readonly src: string; readonly name: string; readonly copyMarkdown: string }) {
  const { target, near } = useNearView<HTMLSpanElement>();
  const audio = useRef<HTMLAudioElement>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [ready, setReady] = useState(false);
  const [duration, setDuration] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const loading = !failed && !ready;
  const actionLabel = failed ? `Audio unavailable. Retry ${name}` : loading ? `Loading ${name}` : playing ? `Pause ${name}` : `Play ${name}`;
  const readDuration = (element: HTMLAudioElement) => setDuration(Number.isFinite(element.duration) ? element.duration : 0);

  useEffect(() => {
    const element = audio.current;
    return () => element?.pause();
  }, [near, attempt, failed]);

  const press = () => {
    if (failed) {
      setFailed(false);
      setReady(false);
      setAttempt((current) => current + 1);
      return;
    }
    const element = audio.current;
    if (!element) return;
    if (!element.paused) element.pause();
    else
      void element.play().catch((error: unknown) => {
        // A play cut short by a pause is no failure.
        if (!(error instanceof DOMException && error.name === 'AbortError')) setFailed(true);
      });
  };

  return (
    <span
      ref={target}
      data-markdown-copy={copyMarkdown}
      data-state={failed ? 'failed' : undefined}
      title={failed ? 'Audio unavailable. Retry playback.' : name}
      className={cn('relative isolate inline-flex max-w-full items-center gap-1.5 overflow-hidden rounded-s border border-line bg-raise py-0.5 ps-0.5 pe-2 align-middle text-xs', failed && 'border-bad-line text-bad-ink')}
    >
      <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 -z-10 bg-accent-soft" style={{ width: `${duration > 0 ? Math.min(100, (elapsed / duration) * 100) : 0}%` }} />
      <Button type="button" variant="ghost" size="icon-micro" aria-label={actionLabel} disabled={loading} onClick={press}>
        {failed ? <WarningIcon /> : loading ? near ? <Spinner /> : <PlayIcon /> : playing ? <PauseIcon /> : <PlayIcon />}
      </Button>
      <MiddleTruncate value={name} showTitle={false} className="max-w-72" />
      <span dir="ltr" className="shrink-0 text-faint">
        {failed ? 'Unavailable' : loading ? '...' : duration > 0 ? (elapsed > 0 || playing ? `${audioTime(elapsed)} / ${audioTime(duration)}` : audioTime(duration)) : audioTime(elapsed)}
      </span>
      {near && !failed ? (
        <audio
          key={attempt}
          ref={audio}
          hidden
          preload="metadata"
          src={src}
          aria-label={name}
          onLoadedMetadata={(event) => {
            setReady(true);
            readDuration(event.currentTarget);
          }}
          onLoadedData={() => setReady(true)}
          onCanPlay={() => setReady(true)}
          onDurationChange={(event) => readDuration(event.currentTarget)}
          onTimeUpdate={(event) => setElapsed(event.currentTarget.currentTime)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onError={() => {
            setPlaying(false);
            setFailed(true);
          }}
        />
      ) : null}
    </span>
  );
}

export function MarkdownMedia({
  src,
  alt,
  title,
  standalone,
  origin,
}: {
  /** The address as the answer wrote it. */
  readonly src: string;
  readonly alt: string;
  readonly title: string | undefined;
  /** The picture is all its block holds. */
  readonly standalone: boolean;
  /** The hub's own address. */
  readonly origin: string;
}) {
  const insideLink = use(MarkdownLinkContext);
  const isStreaming = use(ChatMarkdownStreamingContext);
  const copyMarkdown = markdownImageCopy(alt, src, title);
  const source = classifyMarkdownMediaSource(src, origin);
  const kind = mediaKindFromPath(src) ?? 'image';

  if (source.kind === 'outside') {
    const label = alt.trim() || 'Picture';
    // Inside a link the words are that link's; a link cannot hold another.
    if (insideLink) return <span data-markdown-copy={copyMarkdown}>{label}</span>;
    return (
      <WebLink href={source.href} pending={isStreaming} data-markdown-copy={copyMarkdown}>
        {label}
      </WebLink>
    );
  }
  if (source.kind === 'blocked') return <MediaUnavailable kind={kind} alt={alt} copyMarkdown={copyMarkdown} />;
  if (kind === 'audio') return <MarkdownAudio key={source.url} src={source.url} name={mediaFileName(src) || alt.trim() || 'Audio'} copyMarkdown={copyMarkdown} />;
  if (kind === 'video') return <MarkdownVideo key={source.url} src={source.url} label={alt} copyMarkdown={copyMarkdown} />;
  return <MarkdownPicture key={source.url} src={source.url} alt={alt} copyMarkdown={copyMarkdown} standalone={standalone} />;
}
