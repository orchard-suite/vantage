// upstream: t3code apps/web/src/components/chat/AssistantSelectionToolbar.tsx@7d506d4d63e9dedb4fa6feee44b38ed2ed41436b
/**
 * The actions over a selection in one of Sprout's answers: Cite puts the
 * selected words in the message box as a quote, and Ask in side chat puts
 * them, unsent, in a new side chat's box. Tab from the selection
 * reaches the actions; Escape puts them away. Sprout reads nothing aloud,
 * so T3's Read from here is not here.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { QUOTE_MAX_TEXT_LENGTH, type Quote } from '../../../../hub/src/sprout/quotes.ts';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';
import { ChatIcon, QuoteIcon } from '../ui/icons.tsx';
import { LAYER, SURFACE } from '../ui/layers.ts';
import { isSelectionRectVisible, observeSelectionActions, resolveSelectionToolbarMaxWidth, resolveSelectionToolbarPosition } from './selection-actions.ts';
import { captureQuoteSelection, type QuoteSourceAnchor } from './text-selection.ts';

type Placement = Pick<Parameters<typeof resolveSelectionToolbarPosition>[0], 'bounds' | 'selection' | 'anchorLeft'>;

/** Whether any selected text in the range shows inside the viewport and every box that clips it. */
function selectionShows(range: Range, viewport: HTMLElement, viewportRect: DOMRect): boolean {
  const common = range.commonAncestorContainer;
  const walker = document.createTreeWalker(common, NodeFilter.SHOW_TEXT);
  for (let node = common.nodeType === Node.TEXT_NODE ? common : walker.nextNode(); node; node = walker.nextNode()) {
    if (!range.intersectsNode(node)) continue;
    if (node.parentElement && getComputedStyle(node.parentElement).userSelect === 'none') continue;
    const fragment = document.createRange();
    fragment.selectNodeContents(node);
    if (node === range.startContainer) fragment.setStart(node, range.startOffset);
    if (node === range.endContainer) fragment.setEnd(node, range.endOffset);
    if (!fragment.toString().trim()) continue;
    const lines = Array.from(fragment.getClientRects());
    if (!lines.some((line) => isSelectionRectVisible(line, [viewportRect]))) continue;
    const clips: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>[] = [viewportRect];
    for (let element = node.parentElement; element && element !== viewport; element = element.parentElement) {
      const style = getComputedStyle(element);
      const clipX = style.overflowX !== 'visible';
      const clipY = style.overflowY !== 'visible';
      if (!clipX && !clipY) continue;
      const bounds = element.getBoundingClientRect();
      const left = bounds.left + element.clientLeft;
      const top = bounds.top + element.clientTop;
      clips.push({ left: clipX ? left : -Infinity, right: clipX ? left + element.clientWidth : Infinity, top: clipY ? top : -Infinity, bottom: clipY ? top + element.clientHeight : Infinity });
    }
    if (lines.some((line) => isSelectionRectVisible(line, clips))) return true;
  }
  return false;
}

export function QuoteSelectionToolbar({ viewport, onCite, onAskInSideChat }: { readonly viewport: HTMLElement | null; readonly onCite?: ((quote: Quote, sourceAnchor: QuoteSourceAnchor) => boolean) | undefined; readonly onAskInSideChat?: ((quote: Quote) => boolean) | undefined }) {
  const [selection, setSelection] = useState<{ quote: Quote; placement: Placement; sourceAnchor: QuoteSourceAnchor } | null>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<ReturnType<typeof observeSelectionActions> | null>(null);

  // Placed beside the selection before paint; its size follows the actions shown.
  useLayoutEffect(() => {
    const toolbar = toolbarRef.current;
    if (!toolbar || !selection) return;
    const window_ = { width: window.innerWidth, height: window.innerHeight };
    // Set before measuring: a narrow timeline wraps the actions, which changes the height.
    toolbar.style.left = '0px';
    toolbar.style.maxWidth = `${resolveSelectionToolbarMaxWidth({ bounds: selection.placement.bounds, viewport: window_ })}px`;
    const position = resolveSelectionToolbarPosition({ ...selection.placement, size: { width: toolbar.offsetWidth, height: toolbar.offsetHeight }, viewport: window_ });
    toolbar.style.left = `${position.x}px`;
    toolbar.style.top = `${position.y}px`;
  });

  useEffect(() => {
    if (!viewport || !onCite) return;
    const clear = () => setSelection(null);
    const update = () => {
      const captured = captureQuoteSelection(viewport, window.getSelection());
      const messageId = captured?.source.dataset['assistantCitationSource'];
      const conversationId = captured?.source.dataset['assistantCitationConversation'];
      if (!captured || !messageId || !conversationId) return clear();
      const rect = captured.range.getBoundingClientRect();
      const viewportRect = viewport.getBoundingClientRect();
      if (!isSelectionRectVisible(rect, [viewportRect]) || !selectionShows(captured.range, viewport, viewportRect)) return clear();
      setSelection({
        sourceAnchor: { source: captured.source, range: captured.range, viewport },
        quote: { version: 1, conversationId, messageId, ...captured.selector },
        // The answer's own edge, so every selection in it shows the actions in one column.
        placement: { bounds: viewportRect, selection: rect, anchorLeft: captured.source.getBoundingClientRect().left },
      });
    };
    const actions = observeSelectionActions({ element: viewport, getActionElement: () => toolbarRef.current, restoreAfterScroll: true, immediateMultiClick: true, onSelection: update, onDismiss: clear });
    actionsRef.current = actions;
    const focusActions = (event: KeyboardEvent) => {
      const toolbar = toolbarRef.current;
      if (event.key !== 'Tab' || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || event.isComposing || event.defaultPrevented || !toolbar || toolbar.contains(event.target as Node)) return;
      const action = toolbar.querySelector<HTMLButtonElement>('button:enabled');
      if (!action) return;
      event.preventDefault();
      event.stopPropagation();
      action.focus({ preventScroll: true });
    };
    document.addEventListener('keydown', focusActions, true);
    document.addEventListener('selectionchange', actions.selectionChanged);
    return () => {
      document.removeEventListener('keydown', focusActions, true);
      document.removeEventListener('selectionchange', actions.selectionChanged);
      actions.dispose();
      actionsRef.current = null;
    };
  }, [viewport, onCite]);

  if (!selection || !onCite) return null;
  const tooLong = selection.quote.text.length > QUOTE_MAX_TEXT_LENGTH;
  const dismiss = () => {
    actionsRef.current?.cancel();
    setSelection(null);
  };
  const cite = () => {
    if (tooLong || !onCite(selection.quote, selection.sourceAnchor)) return;
    window.getSelection()?.removeAllRanges();
    dismiss();
  };
  const askInSideChat = () => {
    if (tooLong || !onAskInSideChat?.(selection.quote)) return;
    window.getSelection()?.removeAllRanges();
    dismiss();
  };
  return createPortal(
    <div
      ref={toolbarRef}
      role="toolbar"
      aria-label="Selection actions"
      className={cn(LAYER.popup, SURFACE, 'fixed flex flex-wrap gap-0.5 rounded-l p-1')}
      onPointerDown={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          dismiss();
        }
      }}
    >
      <Button type="button" size="sm" variant="ghost" disabled={tooLong} aria-label={tooLong ? 'Selection is too long to cite' : 'Cite selection in the message box'} onClick={cite}>
        <QuoteIcon />
        {tooLong ? 'Shorten selection' : 'Cite'}
      </Button>
      {onAskInSideChat ? (
        <Button type="button" size="sm" variant="ghost" disabled={tooLong} onClick={askInSideChat}>
          <ChatIcon />
          Ask in side chat
        </Button>
      ) : null}
    </div>,
    document.body,
  );
}
