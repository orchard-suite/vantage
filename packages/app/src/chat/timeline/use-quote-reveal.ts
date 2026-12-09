// upstream: t3code apps/web/src/components/chat/useAssistantCitationTarget.ts@81067ae2c3be73c6986eb40c315527df1d700d67
/**
 * Shows the source of the quote the address names: opens the turn that
 * folds it, scrolls its answer into view, and pulses the quoted words.
 * The reader's own move (a wheel, a scroll key, a press) stops a scroll
 * still on its way, and Escape puts the highlight away.
 */
import { useEffect, useRef, type RefObject } from 'react';
import { isPageQuote, type AnswerQuote } from '../../../../hub/src/sprout/quotes.ts';
import type { QuoteRequest } from '../quote/quote-link.ts';
import { revealQuoteSource, type QuoteActivation } from '../quote/quote-source.ts';
import type { Conversation } from '../state/conversation.ts';
import { toastManager } from '../ui/toast.tsx';

const QUOTE_SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);

/** The turn a quoted answer belongs to, or null when the conversation holds no such answer. */
export function quotedTurn(conversation: Conversation | undefined, quote: AnswerQuote): string | null {
  const entry = conversation?.entries.find((e) => e.id === quote.messageId);
  return entry?.kind === 'text' ? entry.turn : null;
}

function sourceOf(viewport: HTMLElement, quote: AnswerQuote): HTMLElement | null {
  return [...viewport.querySelectorAll<HTMLElement>('[data-assistant-citation-source]')].find((element) => element.dataset['assistantCitationSource'] === quote.messageId && element.dataset['assistantCitationConversation'] === quote.conversationId) ?? null;
}

export function useQuoteReveal({ request, conversationId, conversation, loading, scroller, openTurn, releaseFollow }: { request: QuoteRequest | null; conversationId: string | null; conversation: Conversation | undefined; loading: boolean; scroller: RefObject<HTMLElement | null>; openTurn: (turn: string) => void; releaseFollow: () => void }): void {
  const activations = useRef(new Map<string, QuoteActivation>());
  const quoted = request && !isPageQuote(request.quote) ? { key: request.key, quote: request.quote } : null;
  const current = quoted && quoted.quote.conversationId === conversationId ? quoted : null;
  const activation = current ? (activations.current.get(current.key) ?? { scrolled: false, dismissed: false }) : null;
  if (current && activation) activations.current.set(current.key, activation);

  // The reader's own move stops a scroll still to come; Escape drops the highlight too.
  useEffect(() => {
    if (!activation) return;
    const viewport = scroller.current;
    const dismiss = (onlyPending: boolean) => {
      if (activation.dismissed || (onlyPending && activation.scrolled)) return;
      activation.dismissed = true;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') dismiss(false);
      else if (QUOTE_SCROLL_KEYS.has(event.key) && event.target instanceof Node && viewport?.contains(event.target)) dismiss(true);
    };
    const onWheel = (event: WheelEvent) => {
      if (event.deltaY !== 0) dismiss(true);
    };
    const onNavigation = () => dismiss(true);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onNavigation, true);
    viewport?.addEventListener('wheel', onWheel, { passive: true });
    viewport?.addEventListener('touchmove', onNavigation, { passive: true });
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onNavigation, true);
      viewport?.removeEventListener('wheel', onWheel);
      viewport?.removeEventListener('touchmove', onNavigation);
    };
  }, [activation, scroller]);

  useEffect(() => {
    const viewport = scroller.current;
    if (!current || !activation || activation.dismissed || !viewport || loading || conversation === undefined) return;
    const root = sourceOf(viewport, current.quote);
    if (!root) {
      const turn = quotedTurn(conversation, current.quote);
      if (turn === null) {
        activation.dismissed = true;
        toastManager.add({ type: 'warning', title: 'Could not open the quoted answer', description: 'The answer is no longer in this conversation.' });
        return;
      }
      // Its answer sits in a folded turn: the fold opens, and the next draw finds it.
      openTurn(turn);
      return;
    }
    if (!activation.scrolled) releaseFollow();
    return revealQuoteSource({ root, viewport, quote: current.quote, activation, onScrolled: () => {} });
  });
}
