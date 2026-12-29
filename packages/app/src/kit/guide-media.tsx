/**
 * What a page of a guide shows beside its words: a film of the thing done,
 * a deck's slides, and a diagram. A picture stands among the words; it opens
 * large on a press, and the arrows go through the page's others. A film never starts by itself and loads
 * when it is first played; its still stands in for it until then.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { GuideBlock } from '../../../hub/src/web/guide-model.ts';
import { usePageTheme } from '../chat/media/page-theme.ts';
import { useFileViewer, type ViewedFile } from './file-viewer.tsx';
import { Look, Practice, Quiz, Yours } from './guide-do.tsx';
import { Icon } from './icon.tsx';

type Of<K extends GuideBlock['kind']> = Extract<GuideBlock, { readonly kind: K }>;

export const clockOf = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** A film with its play button over it and, on a page, its bar under it. */
export function Film({ film, bar = true }: { readonly film: Of<'film'>; readonly bar?: boolean }) {
  const at = useRef<HTMLVideoElement>(null);
  const [on, setOn] = useState(false);
  const [now, setNow] = useState(0);
  const [long, setLong] = useState(film.seconds ?? 0);
  const toggle = (): void => {
    const v = at.current;
    if (!v) return;
    if (v.paused) void v.play().catch(() => undefined);
    else v.pause();
  };
  return (
    <div className="g-film">
      <div className="g-screen" onClick={toggle}>
        <video ref={at} src={film.src} poster={film.still} preload={film.still ? 'none' : 'metadata'} playsInline muted aria-label={film.says} onPlay={() => setOn(true)} onPause={() => setOn(false)} onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)} onLoadedMetadata={(e) => setLong(e.currentTarget.duration)} />
        <button type="button" className={`g-play${on ? ' on' : ''}`} aria-label={`${on ? 'Pause' : 'Play'}: ${film.says}`} onClick={(e) => { e.stopPropagation(); toggle(); }}>
          <svg width="24" height="24" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path d={on ? 'M5 3.5h2v9H5ZM9 3.5h2v9H9Z' : 'M5.5 3.5v9l7-4.5Z'} />
          </svg>
        </button>
      </div>
      {bar ? (
        <div className="g-bar">
          <span>{clockOf(now)}</span>
          <input type="range" min={0} max={long || 1} step={0.1} value={Math.min(now, long || 1)} aria-label="Where the film is" style={{ '--at': `${long ? (now / long) * 100 : 0}%` } as React.CSSProperties} onChange={(e) => { const t = Number(e.target.value); if (at.current) at.current.currentTime = t; setNow(t); }} />
          <span>{clockOf(long)}</span>
        </div>
      ) : null}
    </div>
  );
}

/** An HTML slide is written at this size, in CSS pixels. */
const SLIDE = { width: 1920, height: 1080 } as const;

/** A slide's own page, which runs nothing, scaled to the width it is given. */
function LiveSlide({ src, title }: { readonly src: string; readonly title: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  useLayoutEffect(() => {
    const at = box.current;
    if (!at) return;
    const fit = (): void => setScale(at.clientWidth / SLIDE.width);
    const watch = new ResizeObserver(fit);
    watch.observe(at);
    fit();
    return () => watch.disconnect();
  }, []);
  return (
    <div ref={box} className="g-slide live">
      <iframe src={src} title={title} sandbox="" referrerPolicy="no-referrer" tabIndex={-1} style={{ width: SLIDE.width, height: SLIDE.height, transform: `scale(${scale})` }} />
    </div>
  );
}

/** A deck's slides, one at a time, and the same slide over the whole window when it presents. */
export function Slides({ deck }: { readonly deck: Of<'deck'> }) {
  const [n, setN] = useState(0);
  const [shown, setShown] = useState(false);
  const over = useRef<HTMLDialogElement>(null);
  const last = deck.slides.length - 1;
  const go = (by: number): void => setN((x) => Math.min(last, Math.max(0, x + by)));
  const slide = deck.slides[n];
  useEffect(() => {
    if (shown) over.current?.showModal();
  }, [shown]);
  const keys = (e: KeyboardEvent): void => {
    if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && shown)) go(1);
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') go(-1);
    else return;
    e.preventDefault();
  };
  if (!slide) return null;
  const says = `Slide ${n + 1}: ${slide.title}`;
  const drawn = slide.src ? <LiveSlide src={slide.src} title={says} /> : <div className="g-slide" role="img" aria-label={says} dangerouslySetInnerHTML={{ __html: slide.svg ?? '' }} />;
  const bar = (
    <div className="g-bar">
      {last > 0 ? (
        <>
          <button type="button" aria-label="The slide before" disabled={n === 0} onClick={() => go(-1)}>
            <Icon name="left" size={14} />
          </button>
          <span aria-live="polite">{`Slide ${n + 1} of ${deck.slides.length}`}</span>
          <button type="button" aria-label="The next slide" disabled={n === last} onClick={() => go(1)}>
            <Icon name="right" size={14} />
          </button>
        </>
      ) : null}
      <span className="sp" />
      <button type="button" className="g-present" onClick={() => (shown ? over.current?.close() : setShown(true))}>
        {shown ? 'Close' : 'Present'}
      </button>
    </div>
  );
  return (
    <div className="g-film" role="group" aria-label={deck.title} onKeyDown={keys}>
      {shown ? (
        <dialog ref={over} className="g-over" aria-label={deck.title} onClose={() => setShown(false)}>
          {drawn}
          {bar}
        </dialog>
      ) : (
        <>
          {drawn}
          {bar}
        </>
      )}
    </div>
  );
}

/** A diagram, drawn for the light or the dark the reader has on. */
export function Drawing({ d }: { readonly d: Of<'diagram'> }) {
  const dark = usePageTheme().appearance === 'dark';
  return <div className="g-draw" role="img" aria-label={d.says} dangerouslySetInnerHTML={{ __html: dark ? d.dark : d.light }} />;
}

const PICTURE = /<a class="g-pic" href="([^"]*)"[^>]*><img [^>]*?alt="([^"]*)"/g;
const plain = (s: string): string => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
/** Every picture a page holds, in order, for the viewer a press opens. */
const picturesOf = (blocks: readonly GuideBlock[]): ViewedFile[] =>
  blocks.flatMap((b) => (b.kind === 'html' ? [...b.html.matchAll(PICTURE)].map((m) => ({ name: plain(m[2]!), href: plain(m[1]!), preview: 'image' as const })) : b.kind === 'look' ? [{ name: b.says, href: b.src, preview: 'image' as const }] : []));

interface BlocksProps {
  readonly blocks: readonly GuideBlock[];
  /** What stands where the basics end. */
  readonly basics: ReactNode;
  /** What the reader's organization adds, in its own box. */
  readonly note: (html: string) => ReactNode;
  /** Hears each practice the reader does to its end, by name. */
  readonly onDone: (practice: string) => void;
}

/** A page's parts in order: its words with their pictures, and what stands between them. */
export function Blocks({ blocks, basics, note, onDone }: BlocksProps) {
  const { onClick, viewer } = useFileViewer(useMemo(() => picturesOf(blocks), [blocks]));
  const drawn = (b: Exclude<GuideBlock, { readonly kind: 'html' }>): ReactNode => {
    switch (b.kind) {
      case 'film':
        return <Film film={b} />;
      case 'deck':
        return <Slides deck={b} />;
      case 'diagram':
        return <Drawing d={b} />;
      case 'practice':
        return <Practice practice={b} onDone={() => onDone(b.name)} />;
      case 'yours':
        return <Yours yours={b} />;
      case 'look':
        return <Look look={b} />;
      case 'quiz':
        return <Quiz quiz={b} />;
      case 'note':
        return note(b.html);
      case 'basics':
        return basics;
    }
  };
  return (
    <>
      {blocks.map((b, i) =>
        b.kind === 'html' ? (
          <div key={i} className="g-words" onClick={onClick} dangerouslySetInnerHTML={{ __html: b.html }} />
        ) : (
          <div key={i} className={b.kind === 'practice' || b.kind === 'look' || b.kind === 'yours' ? 'gx-at' : undefined} {...(b.kind === 'look' ? { onClick } : {})}>
            {drawn(b)}
          </div>
        ),
      )}
      {viewer}
    </>
  );
}
