/**
 * The card a person writes a comment in (VAN-5068): their words and up to
 * four pictures, added by paste, by dropping a file, by the picker, or on a
 * phone by the camera. Each picture is kept in their own store the moment
 * it is added, so Save only names it. Enter saves, Shift with Enter starts
 * a new line, and Escape cancels.
 */
import { useEffect, useRef, useState } from 'react';
import { COMMENT_MAX_LENGTH, PICTURES_PER_COMMENT, type CommentPicture } from '../../../../hub/src/page-comments/contract.ts';
import { ATTACHMENT_IMAGE_TYPES } from '../../../../hub/src/sprout/contract.ts';
import { Button } from '../../chat/ui/button.tsx';
import { Icon } from '../../kit/icon.tsx';
import { keepPicture, pictureUrl } from './model.ts';

export interface CommentWords {
  readonly body: string;
  readonly pictures: readonly CommentPicture[];
}

export function CommentCard({ quote, start, saveLabel = 'Comment', pictureLabel = 'Picture', onSave, onCancel, onRemove }: { readonly quote: string; readonly start?: CommentWords | undefined; readonly saveLabel?: string; /** What adding a picture is called: a phone's camera, or a file. */ readonly pictureLabel?: string; readonly onSave: (w: CommentWords) => void; readonly onCancel: () => void; readonly onRemove?: (() => void) | undefined }) {
  const [body, setBody] = useState(start?.body ?? '');
  const [pictures, setPictures] = useState<readonly CommentPicture[]>(start?.pictures ?? []);
  const [adding, setAdding] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => box.current?.focus(), []);

  const add = async (files: readonly File[]): Promise<void> => {
    const pics = files.filter((f) => ATTACHMENT_IMAGE_TYPES.includes(f.type));
    if (files.length && !pics.length) return setProblem('A comment takes pictures: PNG, JPEG, GIF, or WebP.');
    const room = PICTURES_PER_COMMENT - pictures.length - adding;
    if (pics.length > room) setProblem(`A comment holds up to ${PICTURES_PER_COMMENT} pictures.`);
    const take = pics.slice(0, Math.max(0, room));
    if (!take.length) return;
    setAdding((n) => n + take.length);
    for (const f of take) {
      try {
        const kept = await keepPicture(f);
        setPictures((all) => (all.some((p) => p.id === kept.id) ? all : [...all, kept]));
      } catch (e) {
        setProblem(e instanceof Error ? e.message : 'That picture could not be added.');
      } finally {
        setAdding((n) => n - 1);
      }
    }
  };

  const tooLong = body.length > COMMENT_MAX_LENGTH;
  const empty = !body.trim() && !pictures.length;
  const save = (): void => {
    if (!tooLong && !empty && !adding) onSave({ body: body.trim(), pictures });
  };

  return (
    <div
      className={`grid gap-2 rounded-m p-1 ${over ? 'outline-2 outline-accent outline-dashed' : ''}`}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
          e.preventDefault();
          onCancel();
        }
      }}
      onDragOver={(e) => {
        if (![...e.dataTransfer.items].some((i) => i.kind === 'file')) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setOver(false);
        void add([...e.dataTransfer.files]);
      }}
    >
      <p className="m-0 line-clamp-2 border-l-2 border-accent ps-2 text-s text-muted" dir="auto">
        {quote}
      </p>
      <textarea
        ref={box}
        aria-label="Your comment"
        aria-description="Enter saves the comment; Shift with Enter starts a new line. Paste or drop a picture to add it."
        aria-invalid={tooLong || undefined}
        placeholder="What is wrong, or what should it say?"
        rows={3}
        dir="auto"
        className="field-sizing-content block max-h-48 min-h-18 w-full resize-none rounded-s border border-line bg-raise px-2 py-1.5 font-sans text-m text-ink outline-none placeholder:text-faint focus:border-accent"
        value={body}
        onChange={(e) => {
          setProblem(null);
          setBody(e.currentTarget.value);
        }}
        onPaste={(e) => {
          const files = [...e.clipboardData.files];
          if (!files.length) return;
          e.preventDefault();
          void add(files);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.altKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            save();
          }
        }}
      />
      {pictures.length || adding ? (
        <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label="Pictures on this comment">
          {pictures.map((p) => (
            <li key={p.id} className="relative">
              <img src={pictureUrl(p)} alt={p.name} className="block size-14 rounded-s border border-line object-cover" />
              <button type="button" className="absolute -end-1.5 -top-1.5 grid size-5 place-items-center rounded-pill border border-line bg-raise text-muted hover:text-ink" aria-label={`Remove ${p.name}`} onClick={() => setPictures((all) => all.filter((x) => x.id !== p.id))}>
                <Icon name="close" size={10} />
              </button>
            </li>
          ))}
          {Array.from({ length: adding }, (_, i) => (
            <li key={`adding-${i}`} className="grid size-14 place-items-center rounded-s border border-dashed border-line2 text-xs text-faint" aria-label="Adding a picture">
              Adding
            </li>
          ))}
        </ul>
      ) : null}
      {problem || tooLong ? (
        <p role="status" className="m-0 text-xs text-bad-ink">
          {tooLong ? `A comment holds up to ${COMMENT_MAX_LENGTH.toLocaleString()} characters.` : problem}
        </p>
      ) : null}
      <div className="flex items-center gap-1.5">
        <input ref={picker} type="file" accept={ATTACHMENT_IMAGE_TYPES.join(',')} multiple hidden onChange={(e) => void add([...(e.currentTarget.files ?? [])]).finally(() => picker.current && (picker.current.value = ''))} />
        <Button type="button" size="xs" variant="ghost-muted" aria-label="Add a picture" title="Add a picture, or paste or drop one" disabled={pictures.length + adding >= PICTURES_PER_COMMENT} onClick={() => picker.current?.click()}>
          <Icon name="camera" size={14} />
          {pictureLabel}
        </Button>
        {onRemove ? (
          <Button type="button" size="xs" variant="ghost-destructive" onClick={onRemove}>
            <Icon name="trash" size={14} />
            Remove
          </Button>
        ) : null}
        <span className="flex-1" />
        <Button type="button" size="xs" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="button" size="xs" disabled={tooLong || empty || adding > 0} onClick={save}>
          {saveLabel}
        </Button>
      </div>
    </div>
  );
}
