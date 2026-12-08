// upstream: t3code composer.attachments@5860bfcc94085d5f1496f85ad251960f8606aa6e
// upstream: t3code apps/web/src/components/chat/ComposerAttachmentStrip.tsx@5860bfcc94085d5f1496f85ad251960f8606aa6e
// upstream: t3code apps/web/src/components/chat/ComposerImageThumbnail.tsx@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * The files in the box, above the words: each picture as a tile that opens
 * large among the others, each other file as a line with its size, and each
 * with its own remove button. A draft's picture takes marks in the preview.
 * The same tiles show the files of a sent message. T3's snapshots, videos,
 * and upload progress have no form here: a file goes up only when its
 * message is sent.
 */
import { memo, use, useState } from 'react';
import { ExpandedImageDialog } from '../media/expanded-image-dialog.tsx';
import { ImageExpandContext, type ExpandedImageItem, type ExpandedImagePreview } from '../media/expanded-image.ts';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';
import { CloseIcon, RecordIcon } from '../ui/icons.tsx';

/** One file as a tile or a line shows it. */
export interface ShownFile {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly kind: 'image' | 'file';
  /** Where its picture, or the file itself, is read from; none while it has no address. */
  readonly src: string | null;
  /** A draft's own bytes, which drawing on the picture replaces. */
  readonly file?: File | undefined;
}

const UNITS = ['B', 'KB', 'MB'] as const;

/** A size as a person reads it: 812 B, 14 KB, 2.4 MB. */
export function formatFileSize(bytes: number): string {
  let n = bytes;
  let unit = 0;
  while (n >= 1024 && unit < UNITS.length - 1) {
    n /= 1024;
    unit++;
  }
  return `${unit === 0 || n >= 10 ? Math.round(n) : n.toFixed(1)} ${UNITS[unit]}`;
}

/** A picture's tile: opens it full size, and falls back to its name when it cannot be drawn. */
const PictureTile = memo(function PictureTile({ file, onOpen }: { readonly file: ShownFile; readonly onOpen: (file: ShownFile) => void }) {
  const [failed, setFailed] = useState<string | null>(null);
  const drawn = file.src !== null && failed !== file.src;
  return (
    <button type="button" className="size-full cursor-zoom-in" aria-label={`Preview ${file.name}`} disabled={file.src === null} onClick={() => onOpen(file)}>
      {drawn ? <img src={file.src ?? undefined} alt={file.name} className="size-full object-cover" onError={() => setFailed(file.src)} /> : <span className="flex size-full items-center justify-center px-1 text-center text-muted text-xs break-all">{file.name}</span>}
    </button>
  );
});

/** A set's pictures as the preview steps through them; a draft's take marks when `onReplace` stores them. */
export function picturePreview(pictures: readonly ShownFile[], selected: string, onReplace?: (id: string, file: File) => string | null): ExpandedImagePreview {
  const images = pictures.map((picture): ExpandedImageItem => {
    const { file } = picture;
    const edit =
      file && onReplace
        ? {
            file,
            name: picture.name,
            mimeType: file.type,
            save: async (edited: File) => {
              const src = onReplace(picture.id, edited);
              return src ? { src, file: edited } : null;
            },
          }
        : undefined;
    return { src: picture.src, name: picture.name, mimeType: file?.type, edit };
  });
  return { images, index: Math.max(0, pictures.findIndex((picture) => picture.id === selected)) };
}

/** The tiles and lines of a set of files; `onRemove` gives each its remove button. */
export function AttachmentTiles({ files, onRemove, onReplace, className }: { readonly files: readonly ShownFile[]; readonly onRemove?: (id: string) => void; readonly onReplace?: (id: string, file: File) => string | null; readonly className?: string | undefined }) {
  const given = use(ImageExpandContext);
  const [local, setLocal] = useState<ExpandedImagePreview | null>(null);
  if (files.length === 0) return null;
  const pictures = files.filter((f) => f.kind === 'image');
  const open = (file: ShownFile) => (given ?? setLocal)(picturePreview(pictures, file.id, onReplace));
  const others = files.filter((f) => f.kind === 'file');
  return (
    <div className={cn('flex flex-col gap-2', className)} data-chat-attachments="true">
      {pictures.length ? (
        <div className="flex flex-wrap gap-2">
          {pictures.map((file) => (
            <div key={file.id} className="group/attachment relative size-16 shrink-0 overflow-hidden rounded-l border border-line2 bg-raise" data-chat-attachment="image">
              <PictureTile file={file} onOpen={open} />
              {onRemove ? (
                <Button type="button" variant="outline" size="icon-micro" className="absolute end-1 top-1" aria-label={`Remove ${file.name}`} onClick={() => onRemove(file.id)}>
                  <CloseIcon />
                </Button>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
      {others.length ? (
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {others.map((file) => (
            <li key={file.id} className="flex min-w-0 items-center gap-2 text-ink text-s" data-chat-attachment="file">
              <RecordIcon className="size-3.5 shrink-0 text-muted" />
              {file.src ? (
                <a href={file.src} download={file.name} className="min-w-0 flex-1 truncate text-start hover:underline">
                  {file.name}
                </a>
              ) : (
                <span className="min-w-0 flex-1 truncate">{file.name}</span>
              )}
              <span className="shrink-0 text-muted text-xs tabular-nums">{formatFileSize(file.size)}</span>
              {onRemove ? (
                <Button type="button" variant="ghost-muted" size="icon-micro" aria-label={`Remove ${file.name}`} onClick={() => onRemove(file.id)}>
                  <CloseIcon />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {local ? <ExpandedImageDialog preview={local} onClose={() => setLocal(null)} /> : null}
    </div>
  );
}
