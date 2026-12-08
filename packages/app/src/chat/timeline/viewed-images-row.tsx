// upstream: t3code timeline.images@81067ae2c3be73c6986eb40c315527df1d700d67
/**
 * The pictures a group of steps' tools returned, under the group, so they
 * stay in view while it is closed. Each opens large, and the arrows step
 * through the others. T3 reads a picture from the agent's disk; Sprout
 * keeps the ones its tools returned as files of the conversation.
 */
import { use, useState } from 'react';
import { attachmentPath } from '../../../../hub/src/sprout/contract.ts';
import { ExpandedImageDialog } from '../media/expanded-image-dialog.tsx';
import { ImageExpandContext, type ExpandedImageItem, type ExpandedImagePreview } from '../media/expanded-image.ts';
import type { TimelineRowOf } from './rows.ts';

export function ViewedImagesTimelineRow({ row, conversationId }: { readonly row: TimelineRowOf<'viewed-images'>; readonly conversationId: string | null }) {
  const given = use(ImageExpandContext);
  const [local, setLocal] = useState<ExpandedImagePreview | null>(null);
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  if (!conversationId) return null;
  const items = row.images.map((id, index): ExpandedImageItem => ({ src: attachmentPath(conversationId, id), name: `Picture ${index + 1}` }));
  return (
    <div className="flex flex-wrap items-start gap-2 px-0.5" data-image-gallery>
      {items.map((item, index) => (
        <button key={row.images[index]} type="button" aria-label={`Preview ${item.name}`} className="cursor-zoom-in overflow-hidden rounded-l border border-line2 bg-raise p-0 font-sans" onClick={() => (given ?? setLocal)({ images: items, index })}>
          {failed.has(item.src ?? '') ? (
            <span className="flex size-16 items-center justify-center text-muted text-xs">{item.name}</span>
          ) : (
            <img src={item.src ?? undefined} alt={item.name} loading="lazy" className="block max-h-40 max-w-full object-contain" onError={() => setFailed((was) => new Set(was).add(item.src ?? ''))} />
          )}
        </button>
      ))}
      {local ? <ExpandedImageDialog preview={local} onClose={() => setLocal(null)} /> : null}
    </div>
  );
}
