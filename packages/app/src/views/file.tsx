/**
 * One of a person's own files, at /files/:id (VAN-5028 points 9 and 12).
 * What the hub knows draws at once and works: the name, where it lives,
 * what Sprout changed with Undo, and the work that names it. The store's
 * preview comes after, in its own box; it is a fresh key to the file each
 * time and is never kept. The title drags into the chat's box as a mention.
 */
import { useEffect, useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { FileView as Shown } from '../../../hub/src/files/store.ts';
import { HOME_WORDS, KIND_WORDS, kindWord, type FileChange, type FileRow, type NamedIn } from '../../../hub/src/files/file-model.ts';
import { atText, rowTime } from '../../../hub/src/day.ts';
import { mentionSource } from '../chat/composer/menu-items.ts';
import { dock } from '../frame/dock-store.ts';
import { FileMark, FilePlace } from '../kit/file-marks.tsx';
import { PageHeader } from '../kit/marks.tsx';
import { Time } from '../kit/time.tsx';
import { useActs } from '../lib/acts.tsx';
import { Refused, get } from '../lib/api.ts';
import { UndoAct, carryFile, said, undoLine, useFilesLive, useUndo } from './file-parts.tsx';
import { FilesRefusal } from './files.tsx';

type Preview = { readonly state: 'coming' } | { readonly state: 'here'; readonly shown: Shown } | { readonly state: 'failed' | 'refused'; readonly why: string };

/** How the store shows the file, asked for fresh each time this page opens. */
function usePreview(id: string): { readonly p: Preview; readonly again: () => void } {
  const [p, setP] = useState<Preview>({ state: 'coming' });
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    const stop = new AbortController();
    setP({ state: 'coming' });
    get<Shown>(`/api/v1/files/${encodeURIComponent(id)}/view`, stop.signal).then(
      (shown) => setP({ state: 'here', shown }),
      (e: unknown) => stop.signal.aborted || setP({ state: e instanceof Refused && e.status < 500 ? 'refused' : 'failed', why: said(e) }),
    );
    return () => stop.abort();
  }, [id, turn]);
  return { p, again: () => setTurn((n) => n + 1) };
}

function PreviewBox({ p, f, again }: { readonly p: Preview; readonly f: FileRow | undefined; readonly again: () => void }) {
  const store = f ? HOME_WORDS[f.home] : 'OneDrive';
  if (p.state === 'here' && p.shown.preview) return <iframe className="ff-frame" title={`${p.shown.file.name}, as ${store} shows it`} src={p.shown.preview} sandbox="allow-scripts allow-same-origin allow-popups allow-forms" referrerPolicy="no-referrer" />;
  if (p.state === 'here' && (p.shown.file.kind || /\.pdf$/i.test(p.shown.file.name))) return <iframe className="ff-frame" title={`${p.shown.file.name}, as a PDF copy`} src={p.shown.pdf} />;
  return (
    <div className="ff-frame ff-wait" role="status">
      {p.state === 'coming' ? (
        <p>The preview is coming from {store}.</p>
      ) : p.state === 'here' ? (
        <p>{store} shows no preview of this file. Open it in its app.</p>
      ) : p.state === 'refused' ? (
        <FilesRefusal words={p.why} />
      ) : (
        <>
          <p>{store} did not answer. The rest of this page still works.</p>
          <button type="button" className="btn sm" onClick={again}>
            Try again
          </button>
        </>
      )}
    </div>
  );
}

/** One change Sprout made to this file: what, when and in which chat, and its Undo. */
function Change({ change }: { readonly change: FileChange }) {
  const { change: c, undo } = useUndo(change);
  if (!c) return null;
  const from = c.from ?? c.chat;
  return (
    <li className="ff-row">
      <div className="ff-b">
        <b className="ff-name">{c.what}</b>
        <span className="ff-place">
          <span>
            {undoLine(c) ?? (
              <>
                <Time at={c.at}>{rowTime(c.at)}</Time>
                {from ? (
                  <>
                    , {c.from ? 'from ' : ''}
                    <a href={from.href}>{from.title}</a>
                  </>
                ) : null}
              </>
            )}
          </span>
        </span>
      </div>
      {c.undo?.state === 'refused' ? null : <UndoAct c={c} undo={undo} />}
    </li>
  );
}

function Beside({ changes, namedIn }: { readonly changes: readonly FileChange[]; readonly namedIn: readonly NamedIn[] }) {
  if (!changes.length && !namedIn.length) return null;
  return (
    <aside className="ff-side" aria-label="What Vantage knows of this file">
      {changes.length ? (
        <section className="lgrp" aria-labelledby="ff-changes">
          <h2 className="lgrp-h" id="ff-changes">
            Changed by Sprout
          </h2>
          <ul className="ff-rows">
            {changes.map((c) => (
              <Change key={c.id} change={c} />
            ))}
          </ul>
        </section>
      ) : null}
      {namedIn.length ? (
        <section className="lgrp" aria-labelledby="ff-named">
          <h2 className="lgrp-h" id="ff-named">
            Named in
          </h2>
          <ul className="ff-rows">
            {namedIn.map((n) => (
              <li key={n.href} className="ff-row">
                <a href={n.href}>{n.key ? `${n.key} (${n.title})` : n.title}</a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </aside>
  );
}

const lower = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);

export function FileView({ view: m }: { readonly view: ViewOf<'file'> }) {
  const { refresh } = useActs();
  const { p, again } = usePreview(m.id);
  useFilesLive();
  const f = p.state === 'here' ? p.shown.file : m.here.file;
  // A file the hub meets here for the first time: once the store named it, the page has its name and its place in Recent.
  const met = p.state === 'here' && !m.here.file;
  useEffect(() => {
    if (met) void refresh();
  }, [met]); // eslint-disable-line react-hooks/exhaustive-deps
  const place = f && (f.home === 'onedrive' && !f.folder ? lower(f.place) : `${lower(f.place)}${f.folder ? `, ${f.folder}` : ''}`);
  return (
    <div className="ff-page">
      <PageHeader
        {...(f ? { lead: <FileMark name={f.name} /> } : { tile: { form: 'icon' as const, icon: 'page' as const } })}
        title={
          f ? (
            <span className="ff-title" draggable onDragStart={(e) => carryFile(e, f)} title="Drag into the chat to ask Sprout about this file">
              {f.name}
            </span>
          ) : p.state === 'coming' ? (
            'A file'
          ) : (
            'This file could not be shown'
          )
        }
        sub={[
          f ? (
            <FilePlace key="at" f={f}>
              {kindWord(f.name)}, {place}
              {f.modified ? (
                <>
                  , changed <Time at={f.modified}>{atText(f.modified)}</Time>
                </>
              ) : null}
            </FilePlace>
          ) : null,
        ]}
        actions={
          <>
            <button type="button" className="btn" onClick={() => dock.handOver(mentionSource(f?.address ?? m.address))} title="Puts this file in Sprout's open conversation, for you to ask about.">
              Ask Sprout
            </button>
            {f?.open ? (
              <a className="btn primary" href={f.open} target="_blank" rel="noopener noreferrer">
                Open in {f.kind ? KIND_WORDS[f.kind] : HOME_WORDS[f.home]}
              </a>
            ) : null}
          </>
        }
      />
      <div className="ff-cols">
        <PreviewBox p={p} f={f} again={again} />
        <Beside changes={m.here.changes} namedIn={m.here.namedIn} />
      </div>
    </div>
  );
}
