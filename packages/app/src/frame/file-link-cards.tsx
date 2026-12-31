/**
 * The card over a link to a file in OneDrive or SharePoint, wherever the
 * hub's words hold one (VANW-1187): the file's name, its type, where it
 * lives, and its preview. The pointer rests on the link, the keyboard comes
 * to it, or a finger presses it, since a finger cannot rest; the card then
 * holds the way on to the file. The store is asked as the reader and only
 * once the card opens, and the preview's key goes when the card does.
 */
import { useCallback, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { HOME_WORDS, KIND_WORDS, kindWord, placeLine } from '../../../hub/src/files/file-model.ts';
import { fileLinkId } from '../../../hub/src/files/link.ts';
import type { FileGlance } from '../../../hub/src/files/store.ts';
import { FileMark, FilePlace } from '../kit/file-marks.tsx';
import { FilePreview, shows } from '../kit/file-preview.tsx';
import { FilesRefusal } from '../kit/files-refusal.tsx';
import { useRestCard } from '../kit/rest-card.ts';
import { Refused, get } from '../lib/api.ts';
import { fileHref, said } from '../views/file-parts.tsx';

interface Link {
  readonly id: string;
  readonly href: string;
}

function Body({ link, glance, error }: { readonly link: Link; readonly glance: FileGlance | undefined; readonly error: unknown }) {
  if (error) return error instanceof Refused && error.status < 500 ? <FilesRefusal words={said(error)} /> : <p role="status">Your files did not answer. The link still opens it.</p>;
  if (!glance) return <p role="status">The preview is coming.</p>;
  if ('closed' in glance) return <p role="status">You cannot open this file, or it is gone. Whoever wrote the link can share it with you.</p>;
  const { file: f } = glance;
  return (
    <>
      <div className="flc-h">
        <FileMark name={f.name} />
        <div className="ff-b">
          <a className="ff-name" href={fileHref(f.id)}>
            {f.name}
          </a>
          <FilePlace f={f}>
            {kindWord(f.name)}, {placeLine(f)}
          </FilePlace>
        </div>
        <a className="btn sm" href={link.href} target="_blank" rel="noopener noreferrer">
          Open in {f.kind ? KIND_WORDS[f.kind] : HOME_WORDS[f.home]}
        </a>
      </div>
      {shows(glance) ? <FilePreview shown={glance} /> : <p>{HOME_WORDS[f.home]} shows no preview of this file.</p>}
    </>
  );
}

export function FileLinkCards({ stores }: { readonly stores: readonly string[] }) {
  const find = useCallback(
    (t: Element) => {
      const el = t.closest?.<HTMLAnchorElement>('a[href]');
      // A link in words being written is text, and one in the card is the way on.
      if (!el || el.closest('.flc,[contenteditable=true]')) return null;
      const id = fileLinkId(el.href, stores);
      return id ? { what: { id, href: el.href }, el } : null;
    },
    [stores],
  );
  const { over, card, open, close } = useRestCard<Link>(find, '.flc');
  const touched = useRef(false);
  useEffect(() => {
    const down = (e: PointerEvent): void => {
      touched.current = e.pointerType === 'touch';
      const t = e.target as Element;
      if (!card.current?.contains(t) && !find(t)) close();
    };
    const press = (e: MouseEvent): void => {
      const found = touched.current && e.detail > 0 ? find(e.target as Element) : null;
      if (!found) return;
      e.preventDefault();
      e.stopPropagation();
      open(found.what, found.el);
    };
    const focus = (e: FocusEvent): void => {
      const t = e.target as Element;
      if (card.current?.contains(t)) return;
      const found = t.matches(':focus-visible') ? find(t) : null;
      if (found) open(found.what, found.el);
      else close();
    };
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || !card.current) return;
      e.stopPropagation();
      close();
    };
    document.addEventListener('pointerdown', down);
    document.addEventListener('click', press, true);
    document.addEventListener('focusin', focus);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('click', press, true);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('keydown', key, true);
    };
  }, [find, card, open, close]);
  const link = over?.what;
  // Nothing of it is kept past the card: a preview's key is asked for fresh each time.
  const { data, error } = useQuery({ queryKey: ['file-glance', link?.id], queryFn: ({ signal }) => get<FileGlance>(`/api/v1/files/${encodeURIComponent(link!.id)}/glance`, signal), enabled: link !== undefined, staleTime: Infinity, gcTime: 0, retry: false, refetchOnWindowFocus: false });
  if (!link) return null;
  return createPortal(
    <div className="flc" ref={card} role="dialog" aria-label="The file this link opens" onClick={(e) => ((e.target as Element).closest('a') ? close() : undefined)}>
      <Body link={link} glance={data} error={error} />
    </div>,
    document.body,
  );
}
