/**
 * The card a person writes a comment in (VAN-5068): their words and up to
 * four pictures, added by paste, by dropping a file, by the picker, or on a
 * phone by the camera. Each picture is kept in their own store the moment
 * it is added, so Save only names it. Enter saves, Shift with Enter starts
 * a new line, and Escape cancels.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { COMMENT_MAX_LENGTH, slidePartName, type CommentPicture, type SlideAnchor } from '../../../../hub/src/page-comments/contract.ts';
import { Button } from '../../chat/ui/button.tsx';
import { Icon } from '../../kit/icon.tsx';
import { PictureButton, PictureRow, usePictures } from './pictures.tsx';

export interface CommentWords {
  readonly body: string;
  readonly pictures: readonly CommentPicture[];
}

/** The slide's parts a comment is on: small pictures of them, the slide, and their names. */
export function SlidePartHead({ a, children }: { readonly a: SlideAnchor; readonly children?: ReactNode }) {
  const n = a.parts?.length ?? 0;
  return (
    <div className="flex items-center gap-2.5">
      {children}
      <span className="min-w-0">
        <span className="block text-s text-muted">{`Slide ${a.slide + 1}${n > 1 ? `, ${n} parts` : ''}`}</span>
        <b className="line-clamp-2 text-m font-medium" dir="auto">
          {slidePartName(a)}
        </b>
      </span>
    </div>
  );
}

/** Pictures the viewer drew of the parts, placed as they are. */
export function Crops({ of }: { readonly of: readonly SVGSVGElement[] }) {
  const at = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => at.current?.replaceChildren(...of), [of]);
  return <span ref={at} aria-hidden className="flex shrink-0 gap-[5px]" />;
}

export function CommentCard({ quote, head, start, saveLabel = 'Comment', pictureLabel = 'Picture', onSave, onCancel, onRemove }: { readonly quote: string; /** What the comment is on, drawn in place of its words. */ readonly head?: ReactNode; readonly start?: CommentWords | undefined; readonly saveLabel?: string; /** What adding a picture is called: a phone's camera, or a file. */ readonly pictureLabel?: string; readonly onSave: (w: CommentWords) => void; readonly onCancel: () => void; readonly onRemove?: (() => void) | undefined }) {
  const [body, setBody] = useState(start?.body ?? '');
  const pics = usePictures('A comment', start?.pictures);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => box.current?.focus(), []);

  const tooLong = body.length > COMMENT_MAX_LENGTH;
  const empty = !body.trim() && !pics.all.length;
  const save = (): void => {
    if (!tooLong && !empty && !pics.adding) onSave({ body: body.trim(), pictures: pics.all });
  };

  return (
    <div
      className={`grid gap-2 rounded-m p-1 ${pics.over}`}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
          e.preventDefault();
          onCancel();
        }
      }}
      {...pics.target}
    >
      {head ?? (
        <p className="m-0 line-clamp-2 border-l-2 border-accent ps-2 text-s text-muted" dir="auto">
          {quote}
        </p>
      )}
      <textarea
        ref={box}
        aria-label="Your comment"
        aria-description="Enter saves the comment; Shift with Enter starts a new line. Paste or drop a picture to add it."
        aria-invalid={tooLong || undefined}
        placeholder={head ? 'What should change?' : 'What is wrong, or what should it say?'}
        rows={3}
        dir="auto"
        className="field-sizing-content block max-h-48 min-h-18 w-full resize-none rounded-s border border-line bg-raise px-2 py-1.5 font-sans text-m text-ink outline-none placeholder:text-faint focus:border-accent"
        value={body}
        onChange={(e) => {
          pics.quiet();
          setBody(e.currentTarget.value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.altKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            save();
          }
        }}
      />
      <PictureRow pics={pics} on="this comment" />
      {tooLong ? (
        <p role="status" className="m-0 text-xs text-bad-ink">
          A comment holds up to {COMMENT_MAX_LENGTH.toLocaleString()} characters.
        </p>
      ) : null}
      <div className="flex items-center gap-1.5">
        <PictureButton pics={pics} label={pictureLabel} />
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
        <Button type="button" size="xs" disabled={tooLong || empty || pics.adding > 0} onClick={save}>
          {saveLabel}
        </Button>
      </div>
    </div>
  );
}
