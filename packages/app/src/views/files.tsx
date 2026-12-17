/**
 * A person's own files beside the chat (VAN-5028 points 8, 9, and 12).
 * The find page searches the store by name and words; a file's page shows
 * the file: the store's preview, else the hub's PDF copy, and always a way
 * to open it in its app. A file's row and its page drag into the chat's
 * box as a mention, so Sprout reads it at its address.
 */
import { Alert } from '../kit/alert.tsx';
import { useEffect, useState, type DragEvent, type FormEvent } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { FileRow, FileView as Shown } from '../../../hub/src/files/store.ts';
import { COMPOSER_MENTION_DRAG_TYPE } from '../chat/composer/mention-drag.ts';
import { mentionSource } from '../chat/composer/menu-items.ts';
import { Icon } from '../kit/icon.tsx';
import { PageHeader } from '../kit/marks.tsx';
import { get } from '../lib/api.ts';
import { navigate } from '../lib/router.ts';

const KIND_WORDS = { word: 'Word', excel: 'Excel', powerpoint: 'PowerPoint' } as const;

/** A file carried to the chat's box lands there as its mention. */
function carryFile(e: DragEvent, f: Pick<FileRow, 'address' | 'name' | 'id'>): void {
  e.dataTransfer.setData(COMPOSER_MENTION_DRAG_TYPE, mentionSource(f.address));
  e.dataTransfer.setData('text/uri-list', new URL(`/files/${encodeURIComponent(f.id)}`, location.origin).href);
  e.dataTransfer.setData('text/plain', f.name);
  e.dataTransfer.effectAllowed = 'copy';
}

const said = (e: unknown): string => (e instanceof Error && e.message ? e.message : 'That did not work.');

function FileLine({ f }: { readonly f: FileRow }) {
  return (
    <li className="fl-row" draggable onDragStart={(e) => carryFile(e, f)}>
      <a className="fl-open" href={`/files/${encodeURIComponent(f.id)}`}>
        <Icon name={f.kind ? 'page' : 'clip'} />
        <b>{f.name}</b>
      </a>
      <span className="fl-meta">
        {f.kind ? <span>{KIND_WORDS[f.kind]}</span> : null}
        {f.modified ? <time dateTime={f.modified}>{new Date(f.modified).toLocaleDateString()}</time> : null}
      </span>
    </li>
  );
}

export function FilesView({ view: m }: { readonly view: ViewOf<'files'> }) {
  const [q, setQ] = useState(m.q);
  const [found, setFound] = useState<{ readonly files: readonly FileRow[] } | { readonly error: string } | null>(null);
  useEffect(() => {
    if (!m.q.trim()) return setFound(null);
    let live = true;
    setFound(null);
    get<{ files: FileRow[] }>(`/api/v1/files?q=${encodeURIComponent(m.q)}`).then(
      (r) => live && setFound({ files: r.files }),
      (e: unknown) => live && setFound({ error: said(e) }),
    );
    return () => {
      live = false;
    };
  }, [m.q]);
  const ask = (e: FormEvent): void => {
    e.preventDefault();
    if (q.trim()) navigate(`/files?q=${encodeURIComponent(q.trim())}`);
  };
  return (
    <div className="st-body">
      <PageHeader tile={{ form: 'icon', icon: 'page' }} title="Your files" sub={['Find a file in your own store by its name or its words. Drag one into the chat to ask Sprout about it.']} />
      <form className="fl-find" role="search" onSubmit={ask}>
        <Icon name="search" />
        <input type="search" aria-label="Find a file" placeholder="A word of its name or its text" value={q} maxLength={200} onChange={(e) => setQ(e.target.value)} />
        <button type="submit" className="btn">
          Find
        </button>
      </form>
      {!m.q.trim() ? null : found === null ? (
        <p className="none-here" aria-live="polite">
          Looking in your store.
        </p>
      ) : 'error' in found ? (
        <Alert tone="bad" closable={false}>{found.error}</Alert>
      ) : found.files.length ? (
        <ul className="fl-list" aria-label="Files found">
          {found.files.map((f) => (
            <FileLine key={f.id} f={f} />
          ))}
        </ul>
      ) : (
        <p className="none-here">No file in your store holds “{m.q}”. A file made a moment ago can take a minute to be found.</p>
      )}
    </div>
  );
}

export function FileView({ view: m }: { readonly view: ViewOf<'file'> }) {
  const [shown, setShown] = useState<Shown | { readonly error: string } | null>(null);
  useEffect(() => {
    let live = true;
    setShown(null);
    // Asked fresh each time: the preview is a key to the file, and it is never kept.
    get<Shown>(`/api/v1/files/${encodeURIComponent(m.id)}/view`).then(
      (v) => live && setShown(v),
      (e: unknown) => live && setShown({ error: said(e) }),
    );
    return () => {
      live = false;
    };
  }, [m.id]);
  if (shown === null) {
    return (
      <div className="st-body wide">
        <p className="none-here" aria-live="polite">
          Opening the file from your store.
        </p>
      </div>
    );
  }
  if ('error' in shown) {
    return (
      <div className="st-body wide">
        <PageHeader tile={{ form: 'icon', icon: 'page' }} title="This file could not be shown" />
        <Alert tone="bad" closable={false}>{shown.error}</Alert>
      </div>
    );
  }
  const f = shown.file;
  return (
    <div className="st-body wide fl-shown">
      <PageHeader
        tile={{ form: 'icon', icon: 'page' }}
        title={f.name}
        sub={[f.kind ? KIND_WORDS[f.kind] : null, f.modified ? `Changed ${new Date(f.modified).toLocaleString()}` : null]}
        actions={
          <>
            <span className="fl-carry btn" draggable onDragStart={(e) => carryFile(e, f)} title="Drag into the chat to ask Sprout about this file">
              <Icon name="grip" />
              {m.address}
            </span>
            {f.open ? (
              <a className="btn primary" href={f.open} target="_blank" rel="noopener noreferrer">
                <Icon name="open" />
                Open in its app
              </a>
            ) : null}
          </>
        }
      />
      {shown.preview ? (
        <iframe className="fl-frame" title={`${f.name}, as your store shows it`} src={shown.preview} sandbox="allow-scripts allow-same-origin allow-popups allow-forms" referrerPolicy="no-referrer" />
      ) : f.kind ? (
        <object className="fl-frame" data={shown.pdf} type="application/pdf" aria-label={`${f.name}, as a PDF copy`}>
          <p className="none-here">This browser shows no PDF here. Open the file in its app.</p>
        </object>
      ) : (
        <p className="none-here">Your store shows no preview of this file. Open it in its app.</p>
      )}
    </div>
  );
}
