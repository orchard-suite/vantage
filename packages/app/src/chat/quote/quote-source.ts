// upstream: t3code apps/web/src/components/chat/AssistantCitationSource.tsx@81067ae2c3be73c6986eb40c315527df1d700d67
/**
 * A quote's source in the timeline: lit while the person writes its
 * comment, and, when they follow its link, scrolled into view and pulsed
 * twice before it fades. Sprout's timeline draws every row, so the source
 * is found in the page rather than through a virtual list.
 */
import { QUOTE_PULSE } from '../../../../render/src/tokens.ts';
import type { Quote } from '../../../../hub/src/sprout/quotes.ts';
import { observeResize } from '../lib/observe-resize.ts';
import { toastManager } from '../ui/toast.tsx';
import { resolveQuoteRange, type QuoteSourceAnchor } from './text-selection.ts';

const QUOTE_HIGHLIGHT_TOTAL_MS = 1.5 * QUOTE_PULSE.pulseMs + QUOTE_PULSE.holdMs + QUOTE_PULSE.fadeMs;
const QUOTE_HIGHLIGHT_OPACITY = '--assistant-citation-highlight-opacity';
const QUOTE_HIGHLIGHT_NAME = 'sprout-quote';
const COMMENT_HIGHLIGHT_NAME = 'sprout-quote-comment';
/** On the root while a comment's quote is lit; its `::highlight` rule matches only under it. */
const COMMENT_HIGHLIGHT_MARKER = 'data-citation-comment-highlights';
/** How far below the top of the timeline the quote lands, at most a third of its height. */
const QUOTE_SCROLL_OFFSET = 120;

const highlights = (): HighlightRegistry | undefined => (typeof CSS !== 'undefined' && typeof Highlight !== 'undefined' ? CSS.highlights : undefined);

/** Lights the quote while its comment is written; tells when its source goes. */
export function observeQuoteCommentSource({ anchor, quote, onUnavailable }: { anchor: QuoteSourceAnchor; quote: Quote; onUnavailable: () => void }): () => void {
  const { source, range, viewport } = anchor;
  const registry = highlights();
  let highlight: Highlight | null = null;
  let stopped = false;
  const observer = new MutationObserver((records) => {
    if (stopped) return;
    validate(records.some((record) => source.contains(record.target)));
  });
  const dispose = () => {
    if (stopped) return;
    stopped = true;
    observer.disconnect();
    if (!highlight) return;
    highlight.delete(range);
    if (highlight.size === 0 && registry?.get(COMMENT_HIGHLIGHT_NAME) === highlight) {
      registry.delete(COMMENT_HIGHLIGHT_NAME);
      document.documentElement.removeAttribute(COMMENT_HIGHLIGHT_MARKER);
    }
  };
  const unavailable = () => {
    if (stopped) return;
    dispose();
    onUnavailable();
  };
  const validate = (sourceChanged: boolean): boolean => {
    if (!source.isConnected || !viewport.contains(source)) {
      unavailable();
      return false;
    }
    if (sourceChanged || range.collapsed || !source.contains(range.startContainer) || !source.contains(range.endContainer)) {
      const repaired = resolveQuoteRange(source, quote);
      if (!repaired) {
        unavailable();
        return false;
      }
      range.setStart(repaired.startContainer, repaired.startOffset);
      range.setEnd(repaired.endContainer, repaired.endOffset);
    }
    return true;
  };

  if (!validate(false)) return dispose;
  if (registry) {
    const existing = registry.get(COMMENT_HIGHLIGHT_NAME);
    highlight = existing ?? new Highlight();
    highlight.add(range);
    if (!existing) {
      registry.set(COMMENT_HIGHLIGHT_NAME, highlight);
      document.documentElement.setAttribute(COMMENT_HIGHLIGHT_MARKER, '');
    }
  }
  observer.observe(viewport, { childList: true, subtree: true, characterData: true });
  return dispose;
}

/** One showing of a quote's source; the rows it watches share it while it lasts. */
export interface QuoteActivation {
  scrolled: boolean;
  dismissed: boolean;
  pulse?: { startedAt: number; reducedMotion: boolean };
}

/**
 * Scrolls a quote's answer into view, then pulses the quoted words. Says so
 * when the words changed and only the answer can be shown.
 */
export function revealQuoteSource({ root, viewport, quote, activation, onScrolled }: { root: HTMLElement; viewport: HTMLElement; quote: Quote; activation: QuoteActivation; onScrolled: () => void }): () => void {
  if (activation.dismissed) return () => {};
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const registry = highlights();
  let highlighted: Highlight | null = null;
  let frame: number | null = null;
  let stopped = false;
  let pulseAnimation: Animation | null = null;
  const clear = () => {
    if (highlighted && registry?.get(QUOTE_HIGHLIGHT_NAME) === highlighted) registry.delete(QUOTE_HIGHLIGHT_NAME);
    highlighted = null;
    delete root.dataset['citationHighlighted'];
  };
  const finish = () => {
    if (stopped) return;
    activation.dismissed = true;
    dispose();
  };
  const show = () => {
    frame = null;
    if (stopped || activation.dismissed || !root.isConnected || !viewport.contains(root)) return clear();
    if (activation.pulse && performance.now() - activation.pulse.startedAt >= QUOTE_HIGHLIGHT_TOTAL_MS) return finish();
    const range = resolveQuoteRange(root, quote);
    const rect = (range ?? root).getBoundingClientRect();
    if (rect.height <= 0 || viewport.clientHeight <= 0) return clear();
    if (!activation.scrolled) {
      const bounds = viewport.getBoundingClientRect();
      const top = Math.max(0, Math.min(viewport.scrollHeight - viewport.clientHeight, viewport.scrollTop + rect.top - bounds.top - Math.min(QUOTE_SCROLL_OFFSET, viewport.clientHeight / 3)));
      activation.scrolled = true;
      if (Math.abs(top - viewport.scrollTop) > 1) viewport.scrollTo({ top, behavior: reducedMotion ? 'auto' : 'smooth' });
      onScrolled();
      // Screen readers follow focus, not scroll; someone already typing is left alone.
      const active = root.ownerDocument.activeElement;
      if (!(active instanceof HTMLElement) || !(active.isContentEditable || active.matches('input, textarea, select'))) root.focus({ preventScroll: true });
      if (!range) toastManager.add({ type: 'warning', title: 'The quoted text has changed', description: 'Showing the answer it came from. The quote is unchanged.' });
    }
    if (!range || !registry) return finish();
    highlighted = new Highlight(range);
    registry.set(QUOTE_HIGHLIGHT_NAME, highlighted);
    root.dataset['citationHighlighted'] = 'true';
    if (pulseAnimation) return;
    const pulse = (activation.pulse ??= { startedAt: performance.now(), reducedMotion });
    const at = (ms: number) => ms / QUOTE_HIGHLIGHT_TOTAL_MS;
    const holdEnd = at(QUOTE_HIGHLIGHT_TOTAL_MS - QUOTE_PULSE.fadeMs);
    const peak = QUOTE_PULSE.peak;
    pulseAnimation = root.animate(
      pulse.reducedMotion
        ? [
            { offset: 0, [QUOTE_HIGHLIGHT_OPACITY]: peak },
            { offset: holdEnd, [QUOTE_HIGHLIGHT_OPACITY]: peak },
            { offset: 1, [QUOTE_HIGHLIGHT_OPACITY]: 0 },
          ]
        : [
            { offset: 0, [QUOTE_HIGHLIGHT_OPACITY]: 0 },
            { offset: at(QUOTE_PULSE.pulseMs * 0.5), [QUOTE_HIGHLIGHT_OPACITY]: peak },
            { offset: at(QUOTE_PULSE.pulseMs), [QUOTE_HIGHLIGHT_OPACITY]: 0 },
            { offset: at(QUOTE_PULSE.pulseMs * 1.5), [QUOTE_HIGHLIGHT_OPACITY]: peak },
            { offset: holdEnd, [QUOTE_HIGHLIGHT_OPACITY]: peak },
            { offset: 1, [QUOTE_HIGHLIGHT_OPACITY]: 0 },
          ],
      { duration: QUOTE_HIGHLIGHT_TOTAL_MS, easing: 'ease-in-out' },
    );
    pulseAnimation.currentTime = Math.max(0, performance.now() - pulse.startedAt);
    void pulseAnimation.finished.then(finish, () => {});
  };
  const schedule = () => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = requestAnimationFrame(show);
  };
  const observer = new MutationObserver((records) => {
    if (records.some((record) => root.contains(record.target))) schedule();
  });
  observer.observe(viewport, { childList: true, characterData: true, subtree: true });
  const stopObservingResize = observeResize([root, viewport], schedule);
  schedule();
  const dispose = () => {
    if (stopped) return;
    stopped = true;
    pulseAnimation?.cancel();
    if (frame !== null) cancelAnimationFrame(frame);
    observer.disconnect();
    stopObservingResize();
    clear();
  };
  return dispose;
}
