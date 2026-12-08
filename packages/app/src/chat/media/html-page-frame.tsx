// upstream: t3code apps/web/src/components/chat/HtmlRenderFrame.tsx@81067ae2c3be73c6986eb40c315527df1d700d67
/**
 * A page Sprout drew, in the conversation: the hub serves it from the call
 * that drew it, and it runs sandboxed in a frame as
 * tall as the page, so it never scrolls inside the conversation, and
 * opens full screen on a press. A frame drawn again opens at the height
 * its page last reported. The page reaches nothing of the hub's or the
 * conversation's: it has no origin of its own, and only its links leave
 * it, in a new tab.
 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import { pagePath } from '../../../../hub/src/sprout/contract.ts';
import { htmlPageFrameHeight, isHtmlPageEscape, pageThemeFragment, pageThemeMessage, readHtmlPageContentHeight } from '../../../../hub/src/sprout/page.ts';
import { Button } from '../ui/button.tsx';
import { ExpandIcon } from '../ui/icons.tsx';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { HtmlPageDialog } from './html-page-dialog.tsx';
import { usePageTheme } from './page-theme.ts';

/** What a page may do in its frame: run its scripts, and open its links in a tab of their own. */
export const PAGE_SANDBOX = 'allow-scripts allow-popups allow-popups-to-escape-sandbox';

const MAX_MEASURED = 200;
// The height each page last reported, so a frame drawn again opens at it before its page loads.
const measured = new Map<string, number>();

function remember(id: string, height: number): void {
  measured.delete(id);
  measured.set(id, height);
  if (measured.size > MAX_MEASURED) {
    const oldest = measured.keys().next().value;
    if (oldest !== undefined) measured.delete(oldest);
  }
}

/** Where a page is read from: the call that drew it. */
export interface PageSource {
  readonly conversationId: string;
  readonly call: string;
  readonly title: string;
}

/**
 * The page in its frame, and what it tells the frame: its height, and an
 * Escape it did not use. It loads once, in the theme of the moment, and
 * hears of each change of theme after.
 */
export function HtmlPageDocument({ page, className, onContentHeight, onEscape, frameRef }: { readonly page: PageSource; readonly className?: string; readonly onContentHeight: (height: number) => void; readonly onEscape?: () => void; readonly frameRef?: RefObject<HTMLIFrameElement | null> }) {
  const theme = usePageTheme();
  const [src] = useState(() => `${pagePath(page.conversationId, page.call)}${pageThemeFragment(theme)}`);
  const own = useRef<HTMLIFrameElement>(null);
  const ref = frameRef ?? own;
  const heard = useRef({ onContentHeight, onEscape });
  heard.current = { onContentHeight, onEscape };
  useEffect(() => {
    const listen = (event: MessageEvent): void => {
      if (event.source === null || event.source !== ref.current?.contentWindow) return;
      const height = readHtmlPageContentHeight(event.data);
      if (height !== undefined) heard.current.onContentHeight(height);
      else if (isHtmlPageEscape(event.data)) heard.current.onEscape?.();
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, [ref]);
  useEffect(() => {
    ref.current?.contentWindow?.postMessage(pageThemeMessage(theme), '*');
  }, [ref, theme]);
  return <iframe ref={ref} title={page.title} src={src} sandbox={PAGE_SANDBOX} referrerPolicy="no-referrer" className={className} />;
}

export function HtmlPageFrame({ page }: { readonly page: PageSource }) {
  const id = `${page.conversationId}:${page.call}`;
  const [contentHeight, setContentHeight] = useState(() => measured.get(id));
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="group/html-render relative overflow-hidden rounded-l border border-line" style={{ height: htmlPageFrameHeight(contentHeight) + 2 }} data-html-page={page.call}>
      <HtmlPageDocument
        page={page}
        className="block size-full border-0"
        onContentHeight={(height) => {
          remember(id, height);
          setContentHeight(height);
        }}
      />
      <div className="absolute end-2 top-2 flex gap-1 opacity-0 transition-opacity duration-(--d-2) focus-within:opacity-100 group-hover/html-render:opacity-100 pointer-coarse:opacity-100">
        <SharedTooltipTrigger side="left" label="Open full screen" render={<Button aria-label="Open full screen" size="icon-xs" variant="glass" onClick={() => setExpanded(true)} />}>
          <ExpandIcon className="size-3.5" />
        </SharedTooltipTrigger>
      </div>
      {expanded ? <HtmlPageDialog page={page} onClose={() => setExpanded(false)} /> : null}
    </div>
  );
}
