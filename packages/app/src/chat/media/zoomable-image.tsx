// upstream: t3code timeline.images@81067ae2c3be73c6986eb40c315527df1d700d67
/**
 * A picture fitted to the window that zooms and pans: a click or Enter
 * zooms in or back to fit, a pinch or Ctrl with the wheel zooms about the
 * pointer, and a drag or the arrows pan. An overlay laid over it (marks
 * being drawn) holds it at its fitted size.
 */
import { createContext, type ReactNode, type Ref, useImperativeHandle, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { cn } from '../ui/cn.ts';

const MAX_ZOOM = 8;

function readViewerSize() {
  return { width: window.innerWidth, height: window.innerHeight };
}

let viewerSize: ReturnType<typeof readViewerSize> | null = null;

// Cached so an unchanged size keeps its identity: a new one resets the zoom.
function getViewerSize() {
  const next = readViewerSize();
  if (next.width !== viewerSize?.width || next.height !== viewerSize.height) viewerSize = next;
  return viewerSize;
}

function subscribeViewerSize(onChange: () => void) {
  window.addEventListener('resize', onChange);
  return () => window.removeEventListener('resize', onChange);
}

/** The shown picture's natural size, for an overlay drawn in its pixel space. */
export const ZoomableImageNaturalSize = createContext({ width: 0, height: 0 });

export interface ZoomableImageHandle {
  pan: (key: string) => boolean;
}

export function ZoomableImage({ src, name, mimeType, onError, overlay, box, ref }: { src: string; name: string; mimeType?: string | undefined; onError: () => void; overlay?: ReactNode; box?: { readonly width: number; readonly height: number }; ref?: Ref<ZoomableImageHandle> }) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [naturalSize, setNaturalSize] = useState({ width: 0, height: 0 });
  const windowSize = useSyncExternalStore(subscribeViewerSize, getViewerSize, getViewerSize);
  // The room it fits: what the caller measured, or the window less the dialog's own controls.
  const viewer = box ?? windowSize;
  const [zoomState, setZoom] = useState(1);
  const zoom = overlay ? 1 : zoomState;
  // A resized window refits the picture.
  const [zoomViewerSize, setZoomViewerSize] = useState(viewer);
  if (zoomViewerSize !== viewer) {
    setZoomViewerSize(viewer);
    setZoom(1);
  }
  const dragRef = useRef<{ pointerId: number; x: number; y: number; left: number; top: number } | null>(null);
  const suppressClickRef = useRef(false);
  const [dragging, setDragging] = useState(false);
  // In short windows, move the picture down to make room for the toolbar rather than shrink it as much.
  const toolbarSpace = overlay && viewer.width < 768 ? 128 : 0;
  const availableHeight = viewer.height - 160 - toolbarSpace;
  const toolbarOffset = Math.min(toolbarSpace, Math.max(0, 100 - availableHeight));
  const fittedHeight = Math.min(viewer.height * 0.86, availableHeight + toolbarOffset);
  const maxHeight = Math.max(1, box ? box.height : fittedHeight);
  const maxWidth = box ? box.width : viewer.width * 0.92 - (viewer.width >= 640 ? 96 : 0);
  // A vector scales without loss, and an SVG without width and height reports a tiny default size.
  const fit = Math.min(mimeType === 'image/svg+xml' ? Infinity : 1, maxWidth / (naturalSize.width || 1), maxHeight / (naturalSize.height || 1));
  const width = naturalSize.width * fit * zoom;
  const height = naturalSize.height * fit * zoom;

  useImperativeHandle(
    ref,
    () => ({
      pan(key) {
        const viewport = viewportRef.current;
        if (!viewport || zoom <= 1) return false;
        // A vertical scrollbar alone must not swallow stepping through the gallery.
        if ((key === 'ArrowLeft' || key === 'ArrowRight') && viewport.scrollWidth <= viewport.offsetWidth) return false;
        if (key === 'ArrowLeft') viewport.scrollLeft -= 40;
        else if (key === 'ArrowRight') viewport.scrollLeft += 40;
        else if (key === 'ArrowUp') viewport.scrollTop -= 40;
        else if (key === 'ArrowDown') viewport.scrollTop += 40;
        else return false;
        return true;
      },
    }),
    [zoom],
  );

  const changeZoom = (next: number, point?: { x: number; y: number }) => {
    const viewport = viewportRef.current;
    const clamped = Math.min(MAX_ZOOM, Math.max(1, next));
    if (!viewport || overlay || zoom === clamped) return;
    const bounds = viewport.getBoundingClientRect();
    const x = point ? point.x - bounds.left : viewport.clientWidth / 2;
    const y = point ? point.y - bounds.top : viewport.clientHeight / 2;
    const anchorX = (viewport.scrollLeft + x) / zoom;
    const anchorY = (viewport.scrollTop + y) / zoom;
    const clientX = bounds.left + x;
    const clientY = bounds.top + y;
    // The new size must be laid out before the scroll position can keep the anchor in place.
    flushSync(() => setZoom(clamped));
    const resized = viewport.getBoundingClientRect();
    viewport.scrollLeft = anchorX * clamped - (clientX - resized.left);
    viewport.scrollTop = anchorY * clamped - (clientY - resized.top);
  };

  const attachViewport = (viewport: HTMLDivElement) => {
    viewportRef.current = viewport;
    // A trackpad pinch arrives as a ctrlKey wheel; React's onWheel is passive and cannot stop the page's own zoom.
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey || event.deltaY === 0) return;
      event.preventDefault();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1);
      changeZoom(zoom * Math.exp(-delta * 0.01), { x: event.clientX, y: event.clientY });
    };
    viewport.addEventListener('wheel', wheel, { passive: false });
    return () => {
      viewport.removeEventListener('wheel', wheel);
      viewportRef.current = null;
    };
  };

  return (
    <div className={cn('min-w-0', overlay && 'relative')} style={{ marginTop: toolbarOffset }}>
      <div
        ref={attachViewport}
        role="region"
        aria-label={`${name}, zoomable image`}
        aria-description="Click to zoom in or return to fit. Pinch or Ctrl+scroll to zoom, scroll or drag to pan. Use Enter to toggle zoom, plus or minus to zoom, and 0 to fit."
        tabIndex={0}
        className="max-w-[var(--media-width)] overflow-auto overscroll-contain rounded-l bg-panel shadow-3 outline-none focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-solid focus-visible:-outline-offset-2"
        style={{ width: width || undefined, height: height || undefined, maxHeight, cursor: zoom > 1 ? (dragging ? 'grabbing' : 'grab') : 'zoom-in' }}
        onClick={(event) => {
          // Pointer capture sends a click after a drag; the zoom stays.
          if (suppressClickRef.current || event.detail > 1) return;
          changeZoom(zoom > 1 ? 1 : 2, { x: event.clientX, y: event.clientY });
        }}
        onKeyDown={(event) => {
          if (event.ctrlKey || event.metaKey || event.altKey) return;
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            if (!event.repeat) changeZoom(zoom > 1 ? 1 : 2);
          } else if (event.key === '+' || event.key === '=') {
            event.preventDefault();
            changeZoom(zoom * 1.5);
          } else if (event.key === '-') {
            event.preventDefault();
            changeZoom(zoom / 1.5);
          } else if (event.key === '0') {
            event.preventDefault();
            changeZoom(1);
          }
        }}
        onPointerDown={(event) => {
          if (dragRef.current) return;
          suppressClickRef.current = false;
          if (event.pointerType !== 'mouse' || event.button !== 0 || zoom <= 1) return;
          const viewport = event.currentTarget;
          const bounds = viewport.getBoundingClientRect();
          if (event.clientX - bounds.left >= viewport.clientWidth || event.clientY - bounds.top >= viewport.clientHeight) return;
          dragRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, left: viewport.scrollLeft, top: viewport.scrollTop };
          viewport.setPointerCapture(event.pointerId);
          setDragging(true);
        }}
        onPointerMove={(event) => {
          const drag = dragRef.current;
          if (!drag || drag.pointerId !== event.pointerId) return;
          if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 4) suppressClickRef.current = true;
          event.currentTarget.scrollLeft = drag.left - (event.clientX - drag.x);
          event.currentTarget.scrollTop = drag.top - (event.clientY - drag.y);
        }}
        onPointerUp={(event) => {
          if (dragRef.current?.pointerId !== event.pointerId) return;
          if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
          dragRef.current = null;
          setDragging(false);
        }}
        onLostPointerCapture={(event) => {
          if (dragRef.current?.pointerId !== event.pointerId) return;
          dragRef.current = null;
          setDragging(false);
        }}
      >
        <img
          src={src}
          alt={name}
          draggable={false}
          className="block max-w-none select-none"
          style={naturalSize.width ? { width, height } : { maxWidth: 'var(--media-width)', maxHeight }}
          onLoad={(event) => setNaturalSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
          onError={onError}
        />
      </div>
      <span className="sr-only" aria-live="polite">
        {`${Math.round(zoom * 100)}% zoom`}
      </span>
      {overlay && naturalSize.width ? <ZoomableImageNaturalSize value={naturalSize}>{overlay}</ZoomableImageNaturalSize> : null}
    </div>
  );
}
