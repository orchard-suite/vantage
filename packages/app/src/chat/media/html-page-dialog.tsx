// upstream: t3code apps/web/src/components/chat/HtmlRenderDialog.tsx@81067ae2c3be73c6986eb40c315527df1d700d67
/**
 * A page Sprout drew, full screen: as wide as a page is written for, as
 * tall as its page so only the card scrolls, and zoomed in steps. The
 * zoom divides the page's width, so the page reflows to fill the card at
 * every step. Escape closes it, even from inside the page.
 */
import { useRef, useState } from 'react';
import { PAGE_FRAME } from '../../../../render/src/tokens.ts';
import { Button } from '../ui/button.tsx';
import { Dialog, DialogPopup, DialogTitle } from '../ui/dialog.tsx';
import { CloseIcon, MinusIcon, PlusIcon } from '../ui/icons.tsx';
import { htmlPageFrameHeight } from '../../../../hub/src/sprout/page.ts';
import { HtmlPageDocument, type PageSource } from './html-page-frame.tsx';

const ROUND = 'rounded-pill border-line2 bg-raise text-ink shadow-2 hover:bg-hover';

export function HtmlPageDialog({ page, onClose }: { readonly page: PageSource; readonly onClose: () => void }) {
  const { title } = page;
  const [zoom, setZoom] = useState(1);
  const [contentHeight, setContentHeight] = useState<number>();
  const frameRef = useRef<HTMLIFrameElement>(null);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogPopup showCloseButton={false} bottomStickOnMobile={false} className="row-span-3 row-start-1 h-full max-h-[92vh] w-[92vw] max-w-[92vw] items-center justify-center overflow-visible rounded-none border-0 bg-transparent shadow-none" initialFocus={frameRef}>
        <DialogTitle className="sr-only">{`${title}, full screen`}</DialogTitle>
        {/* As wide as the widest a page is written for: pages stretch badly beyond it. */}
        <div className="relative w-[min(92vw,1176px)]">
          <Button aria-label="Close" size="icon-sm" variant="outline" className={`absolute -top-10 right-0 z-20 ${ROUND}`} onClick={onClose}>
            <CloseIcon />
          </Button>
          <div className="max-h-[min(86vh,calc(100vh-160px))] overflow-y-auto overscroll-contain rounded-l bg-panel p-4 shadow-3 ring-1 ring-line">
            <div style={{ zoom, height: htmlPageFrameHeight(contentHeight) }}>
              <HtmlPageDocument frameRef={frameRef} page={page} className="block size-full border-0 outline-none" onContentHeight={setContentHeight} onEscape={onClose} />
            </div>
          </div>
          <div className="mt-2 flex min-w-0 items-center justify-center gap-3 text-xs">
            <span className="truncate rounded-pill bg-raise px-2 py-0.5 text-ink shadow-1">{title}</span>
            <div className="flex shrink-0 items-center gap-1">
              <Button aria-label="Zoom out" size="icon-sm" variant="outline" className={ROUND} disabled={zoom <= PAGE_FRAME.zoomMin} onClick={() => setZoom((value) => value - PAGE_FRAME.zoomStep)}>
                <MinusIcon />
              </Button>
              <Button aria-label="Reset zoom" size="sm" variant="outline" className={ROUND} onClick={() => setZoom(1)}>
                {Math.round(zoom * 100)}%
              </Button>
              <Button aria-label="Zoom in" size="icon-sm" variant="outline" className={ROUND} disabled={zoom >= PAGE_FRAME.zoomMax} onClick={() => setZoom((value) => value + PAGE_FRAME.zoomStep)}>
                <PlusIcon />
              </Button>
            </div>
          </div>
        </div>
      </DialogPopup>
    </Dialog>
  );
}
