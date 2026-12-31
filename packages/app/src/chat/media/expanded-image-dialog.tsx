// upstream: t3code timeline.images@81067ae2c3be73c6986eb40c315527df1d700d67
/**
 * A picture opened large over the conversation: it zooms and pans, the
 * arrows step through the pictures beside it, and a draft's picture takes
 * marks in place. Escape, the close button, or a press on the empty area
 * around it closes it; while the person draws, Escape cancels the drawing
 * and nothing else closes it. A picture that will not load says so, and
 * offers the address it came from when it came from another site.
 */
import { memo, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { Button } from '../ui/button.tsx';
import { Dialog, DialogPopup, DialogTitle } from '../ui/dialog.tsx';
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon, DownloadIcon, OpenIcon, PencilIcon } from '../ui/icons.tsx';
import type { EditedImage, ImageAnnotationStatus } from './annotation.ts';
import { ImageAnnotationOverlay } from './annotation-overlay.tsx';
import { closeExpandedImage, expandedImageKey, useExpandedImage, type ExpandedImagePreview } from './expanded-image.ts';
import { ZoomableImage, type ZoomableImageHandle } from './zoomable-image.tsx';

const ROUND = 'rounded-pill border-line2 bg-raise text-ink shadow-2 hover:bg-hover';

export const ExpandedImageDialog = memo(function ExpandedImageDialog({ preview, onClose }: { readonly preview: ExpandedImagePreview; readonly onClose: () => void }) {
  const [imageOffset, setImageOffset] = useState(0);
  const [failedImageSrc, setFailedImageSrc] = useState<string | null>(null);
  const zoomableImageRef = useRef<ZoomableImageHandle>(null);
  // Drawing happens in place over the current picture, so the preview around it never moves.
  const [editing, setEditing] = useState(false);
  const [editStatus, setEditStatus] = useState<ImageAnnotationStatus>({ dirty: false, saving: false });
  // A saved edit replaces the draft's bytes; show them here without opening the preview again.
  const [editedImages, setEditedImages] = useState<Readonly<Record<number, EditedImage>>>({});
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const [returnFocus] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null));
  // The host unmounts the dialog outright, so the dialog never hands focus back itself.
  const close = () => {
    flushSync(onClose);
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  };
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  // Only a press that starts and ends on the empty area closes; a drag across it does not.
  const emptyAreaPressRef = useRef(false);
  const imageCount = preview.images.length;
  const index = imageCount > 0 ? (((preview.index + imageOffset) % imageCount) + imageCount) % imageCount : 0;
  const previewItem = preview.images[index];
  const editedImage = editedImages[index];
  const item = previewItem && editedImage ? { ...previewItem, src: editedImage.src, name: editedImage.file.name, mimeType: editedImage.file.type, ...(previewItem.edit ? { edit: { ...previewItem.edit, file: editedImage.file, name: editedImage.file.name, mimeType: editedImage.file.type } } : {}) } : previewItem;

  const exitEdit = () => {
    // Commit saving: false before focusing, so the draw button is enabled in the page.
    flushSync(() => {
      setEditing(false);
      setEditStatus({ dirty: false, saving: false });
    });
    editButtonRef.current?.focus({ preventScroll: true });
  };
  const cancelEdit = () => {
    if (!editStatus.saving) exitEdit();
  };

  const navigateImage = (direction: -1 | 1) => {
    if (editing) {
      if (editStatus.dirty) return;
      exitEdit();
    }
    setImageOffset((current) => current + direction);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented) return;
    if (!editing && zoomableImageRef.current?.pan(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (imageCount <= 1 || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    event.preventDefault();
    event.stopPropagation();
    navigateImage(event.key === 'ArrowLeft' ? -1 : 1);
  };

  if (!item) return null;
  const failed = item.src === null || failedImageSrc === item.src;

  return (
    <Dialog
      open
      onOpenChange={(open, details) => {
        if (open) return;
        // While drawing, Escape cancels the drawing and nothing else closes the preview.
        if (editing) {
          details.cancel();
          if (details.reason === 'escape-key') cancelEdit();
          return;
        }
        close();
      }}
    >
      <DialogPopup
        showCloseButton={false}
        bottomStickOnMobile={false}
        className="row-span-3 row-start-1 h-full max-h-[92vh] w-[92vw] max-w-[92vw] items-center justify-center overflow-visible rounded-none border-0 bg-transparent shadow-none [--media-height:calc(100vh-160px)] [--media-width:92vw] roomy:[--media-width:calc(92vw-96px)]"
        onKeyDown={onKeyDown}
        initialFocus={closeButtonRef}
        finalFocus={() => returnFocus}
        onPointerDown={(event) => {
          emptyAreaPressRef.current = event.target === event.currentTarget;
        }}
        // A press released on the picture still clicks the popup, their common ancestor.
        onPointerUp={(event) => {
          if (event.target !== event.currentTarget) emptyAreaPressRef.current = false;
        }}
        onClick={(event) => {
          if (emptyAreaPressRef.current && event.target === event.currentTarget && !editing) close();
          emptyAreaPressRef.current = false;
        }}
      >
        <DialogTitle className="sr-only">Expanded image preview</DialogTitle>
        <Button type="button" ref={closeButtonRef} size="icon" variant="outline" className={`absolute end-0 top-0 z-20 ${ROUND}`} onClick={editing ? cancelEdit : close} aria-label={editing ? 'Cancel drawing' : 'Close image preview'}>
          <CloseIcon />
        </Button>
        {imageCount > 1 ? (
          <Button type="button" size="icon" variant="outline" className={`absolute bottom-0 left-0 z-20 roomy:top-1/2 roomy:bottom-auto roomy:-translate-y-1/2 ${ROUND}`} aria-label="Previous media" disabled={editing && editStatus.dirty} onClick={() => navigateImage(-1)}>
            <ChevronLeftIcon />
          </Button>
        ) : null}
        <div className="relative isolate z-10 flex max-h-full max-w-[var(--media-width)] flex-col items-center">
          {failed ? (
            <div role="alert" className="flex h-48 w-[min(var(--media-width),32rem)] flex-col items-center justify-center gap-3 rounded-l border border-line bg-raise p-6 text-center text-ink text-m shadow-3">
              <p className="m-0">{item.originalUrl ? 'This image could not be loaded.' : 'Image unavailable. The file may have been moved or deleted.'}</p>
              {item.originalUrl ? (
                <Button variant="outline" size="sm" render={<a href={item.originalUrl} target="_blank" rel="noopener noreferrer" />}>
                  <OpenIcon />
                  Open original
                </Button>
              ) : null}
            </div>
          ) : (
            <ZoomableImage
              ref={zoomableImageRef}
              key={`${index}:${item.src}`}
              src={item.src ?? ''}
              name={item.name}
              mimeType={item.mimeType}
              onError={() => setFailedImageSrc(item.src)}
              overlay={
                editing && item.edit ? (
                  <ImageAnnotationOverlay
                    target={item.edit}
                    onStatusChange={setEditStatus}
                    onSaved={(edited) => {
                      setEditedImages((current) => ({ ...current, [index]: edited }));
                      exitEdit();
                    }}
                    onExit={exitEdit}
                  />
                ) : undefined
              }
            />
          )}
          <div className="mt-2 flex max-w-[var(--media-width)] items-center justify-center gap-1.5 rounded-pill bg-raise px-2 py-0.5 text-ink text-xs shadow-1 narrow:mx-10">
            <span className="truncate" aria-live="polite" aria-atomic="true">
              {item.name}
              {imageCount > 1 ? ` (${index + 1}/${imageCount})` : ''}
            </span>
            {item.edit ? (
              <Button ref={editButtonRef} aria-label="Draw on image" title="Draw on image" aria-pressed={editing} disabled={editStatus.saving || failed} onClick={() => (editing ? cancelEdit() : setEditing(true))} size="icon-micro" variant={editing ? 'default' : 'ghost'}>
                <PencilIcon />
              </Button>
            ) : null}
            {item.src && !failed && !item.edit ? (
              <Button aria-label="Download image" title="Download image" size="icon-micro" variant="ghost" render={<a href={item.src} download={item.name} />}>
                <DownloadIcon />
              </Button>
            ) : null}
          </div>
        </div>
        {imageCount > 1 ? (
          <Button type="button" size="icon" variant="outline" className={`absolute right-0 bottom-0 z-20 roomy:top-1/2 roomy:bottom-auto roomy:-translate-y-1/2 ${ROUND}`} aria-label="Next media" disabled={editing && editStatus.dirty} onClick={() => navigateImage(1)}>
            <ChevronRightIcon />
          </Button>
        ) : null}
      </DialogPopup>
    </Dialog>
  );
});

/** The picture open over this conversation, drawn as the dialog. */
export function ExpandedImageDialogHost({ conversation }: { readonly conversation: string }) {
  const preview = useExpandedImage(conversation);
  // Leaving the conversation drops its preview.
  useEffect(() => () => closeExpandedImage(), [conversation]);
  if (!preview) return null;
  return <ExpandedImageDialog key={expandedImageKey(preview)} preview={preview} onClose={closeExpandedImage} />;
}
