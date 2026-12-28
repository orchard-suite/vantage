/**
 * Pictures a person adds to something they write (VAN-5068): a comment on
 * a page, or an answer on a card (VAN-3065). Added by paste, by dropping a
 * file, by the picker, or on a phone by the camera. Each is kept in the
 * person's own store the moment it is added, so sending only names it.
 */
import { useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import { PICTURES_PER_COMMENT, type CommentPicture } from '../../../../hub/src/page-comments/contract.ts';
import { ATTACHMENT_IMAGE_TYPES } from '../../../../hub/src/sprout/contract.ts';
import { Button } from '../../chat/ui/button.tsx';
import { Icon } from '../../kit/icon.tsx';
import { keepPicture, pictureUrl } from './model.ts';

export interface Pictures {
  readonly all: readonly CommentPicture[];
  /** How many are on their way to the person's store; what they go with waits for them. */
  readonly adding: number;
  readonly problem: string | null;
  readonly add: (files: readonly File[]) => Promise<void>;
  readonly remove: (id: string) => void;
  /** Lets go of them all, once what they went with is sent. */
  readonly clear: () => void;
  readonly quiet: () => void;
  /** Put on the part of the page that takes a pasted or dropped picture. */
  readonly target: { readonly onPaste: (e: ClipboardEvent) => void; readonly onDragOver: (e: DragEvent) => void; readonly onDragLeave: () => void; readonly onDrop: (e: DragEvent) => void };
  /** The look of that part while a file is held over it. */
  readonly over: string;
}

/** The pictures of one thing being written; `what` names it where a picture is refused, as `A comment`. */
export function usePictures(what: string, start: readonly CommentPicture[] = []): Pictures {
  const [all, setAll] = useState(start);
  const [adding, setAdding] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const add = async (files: readonly File[]): Promise<void> => {
    const pics = files.filter((f) => ATTACHMENT_IMAGE_TYPES.includes(f.type));
    if (files.length && !pics.length) return setProblem(`${what} takes pictures: PNG, JPEG, GIF, or WebP.`);
    const room = PICTURES_PER_COMMENT - all.length - adding;
    setProblem(pics.length > room ? `${what} holds up to ${PICTURES_PER_COMMENT} pictures.` : null);
    const take = pics.slice(0, Math.max(0, room));
    if (!take.length) return;
    setAdding((n) => n + take.length);
    for (const f of take) {
      try {
        const kept = await keepPicture(f);
        setAll((old) => (old.some((p) => p.id === kept.id) ? old : [...old, kept]));
      } catch (e) {
        setProblem(e instanceof Error ? e.message : 'That picture could not be added.');
      } finally {
        setAdding((n) => n - 1);
      }
    }
  };
  return {
    all,
    adding,
    problem,
    add,
    remove: (id) => setAll((old) => old.filter((x) => x.id !== id)),
    clear: () => setAll([]),
    quiet: () => setProblem(null),
    target: {
      onPaste: (e) => {
        const files = [...e.clipboardData.files];
        if (!files.length) return;
        e.preventDefault();
        void add(files);
      },
      onDragOver: (e) => {
        if (![...e.dataTransfer.items].some((i) => i.kind === 'file')) return;
        e.preventDefault();
        setOver(true);
      },
      onDragLeave: () => setOver(false),
      onDrop: (e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setOver(false);
        void add([...e.dataTransfer.files]);
      },
    },
    over: over ? 'outline-2 outline-accent outline-dashed' : '',
  };
}

/** The pictures added so far, each with its own way out, and why one was not. */
export function PictureRow({ pics, on }: { readonly pics: Pictures; readonly on: string }) {
  return (
    <>
      {pics.all.length || pics.adding ? (
        <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label={`Pictures on ${on}`}>
          {pics.all.map((p) => (
            <li key={p.id} className="relative">
              <img src={pictureUrl(p)} alt={p.name} className="block size-14 rounded-s border border-line object-cover" />
              <button type="button" className="absolute -end-1.5 -top-1.5 grid size-5 place-items-center rounded-pill border border-line bg-raise text-muted hover:text-ink" aria-label={`Remove ${p.name}`} onClick={() => pics.remove(p.id)}>
                <Icon name="close" size={10} />
              </button>
            </li>
          ))}
          {Array.from({ length: pics.adding }, (_, i) => (
            <li key={`adding-${i}`} className="grid size-14 place-items-center rounded-s border border-dashed border-line2 text-xs text-faint" aria-label="Adding a picture">
              Adding
            </li>
          ))}
        </ul>
      ) : null}
      {pics.problem ? (
        <p role="status" className="m-0 text-xs text-bad-ink">
          {pics.problem}
        </p>
      ) : null}
    </>
  );
}

/** The button that picks a picture, or on a phone takes one. */
export function PictureButton({ pics, label = 'Picture' }: { readonly pics: Pictures; readonly label?: string }) {
  const picker = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={picker} type="file" accept={ATTACHMENT_IMAGE_TYPES.join(',')} multiple hidden onChange={(e) => void pics.add([...(e.currentTarget.files ?? [])]).finally(() => picker.current && (picker.current.value = ''))} />
      <Button type="button" size="xs" variant="ghost-muted" aria-label="Add a picture" title="Add a picture, or paste or drop one" disabled={pics.all.length + pics.adding >= PICTURES_PER_COMMENT} onClick={() => picker.current?.click()}>
        <Icon name="camera" size={14} />
        {label}
      </Button>
    </>
  );
}
