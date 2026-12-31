/**
 * A document's page (VAN-5017): the hub's viewer bundle, loaded once and
 * mounted on a canvas that fills the frame, with its tools floating over
 * it. Leaving the page takes the viewer down, with every stream, timer, and
 * listener it started; while its YAML editor holds a change not yet saved,
 * the app asks before it leaves.
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { ViewerBundle } from '../../../viewer/src/main.ts';
import { loadBundle } from '../lib/bundles.ts';
import { useFrame } from '../lib/frame.ts';
import { addLeaveGuard } from '../lib/router.ts';
import type { ViewerMount } from '../../../viewer/src/main.ts';
import type { PageEditing } from '../../../viewer/src/page-edit.ts';
import { DocThreads } from '../frame/comments/doc-threads.tsx';
import { documentOn, sharedKey, shown } from '../frame/comments/shared.ts';
import { useDiagramCite } from '../frame/comments/diagram-cite.tsx';
import { CopiesLine, useCopies } from './deck-copy.tsx';
import { KeepingMark, useKeeping } from './page-keeping.tsx';
import { PageFields, useFacts } from './page-fields.tsx';
import { ClaimsLine } from './claims-line.tsx';
import { TemplateLine } from './template-line.tsx';

const UNSAVED = 'The YAML has changes that are not saved. Leave anyway?';
const UNSAVED_PAGE = 'The page has changes that are not saved. Leave anyway?';

/** The rich editor and its parts come only for a person who edits a page. */
const PageEditor = lazy(() => import('../page-edit/page-editor.tsx'));

export function DocView({ view: m }: { readonly view: ViewOf<'doc'> }) {
  const at = useRef<HTMLDivElement>(null);
  const version = useFrame().version;
  // The reader's comments on boxes and slides (VAN-5068): the viewer offers what is selected, and draws the marks.
  const cite = useDiagramCite(m.file);
  const mounted = useRef<ViewerMount | undefined>(undefined);
  // The threads everyone reads (VAN-3048) stand in the viewer's Comments panel; it says what is on show and when they moved.
  const [talk] = useState(() => document.createElement('div'));
  const client = useQueryClient();
  // The files the reader made from it, said under its title, and whether the page is right, said after it; the viewer places the elements, this page fills them.
  const [under] = useState(() => document.createElement('div'));
  const [stamp] = useState(() => document.createElement('div'));
  const { copies, read } = useCopies(m.file);
  const moved = useRef(read);
  const keeping = useKeeping(m.file);
  // The page the reader is on, and what it says about itself.
  const [page, setPage] = useState<string>();
  const facts = useFacts(m.file);
  moved.current = () => {
    read();
    keeping.read();
    facts.read();
  };
  // A version this page saved itself is never someone else's.
  const saved = useCallback((version: string) => mounted.current?.saved(version), []);
  // The page being edited (VAN-3046): the viewer gives its place, and the editor says whether it holds a change.
  const [editing, setEditing] = useState<PageEditing>();
  const dirty = useRef(false);
  const onDirty = useCallback((on: boolean): void => void (dirty.current = on), []);
  const edit = useMemo(() => ({ open: (p: PageEditing) => setEditing({ ...p, done: () => (setEditing(undefined), p.done()) }) }), []);
  const marks = useRef(cite.marks);
  marks.current = cite.marks;
  const lit = useRef(cite.lit);
  lit.current = cite.lit;
  useEffect(() => mounted.current?.marks(cite.marks), [cite.marks]);
  useEffect(() => mounted.current?.light(cite.lit), [cite.lit]);
  useEffect(() => {
    let stop: (() => void) | undefined;
    let unguard: (() => void) | undefined;
    let gone = false;
    const el = at.current;
    loadBundle<ViewerBundle>('viewer', 'vantageViewer', version)
      .then((b) => {
        if (gone || !el) return;
        const on = b.mount(el, { file: m.file, ...(m.theme ? { theme: m.theme } : {}), cite: cite.host, edit, under: { el: under, moved: () => moved.current() }, stamp, page: setPage, threads: { el: talk, shown: shown.set, changed: (all) => client.setQueryData(sharedKey(documentOn(m.file)), all) } });
        mounted.current = on;
        on.marks(marks.current);
        on.light(lit.current);
        stop = on.stop;
        unguard = addLeaveGuard(() => (dirty.current ? UNSAVED_PAGE : on.unsaved() ? UNSAVED : null));
      })
      .catch((e: unknown) => {
        if (!gone && el) el.textContent = e instanceof Error ? e.message : 'The viewer did not load.';
      });
    return () => {
      gone = true;
      shown.set(undefined);
      unguard?.();
      stop?.();
      mounted.current = undefined;
      setEditing(undefined);
    };
  }, [m.file, m.theme, version, cite.host, under, talk, client, edit, stamp]);
  return (
    <>
      <div id="vantage" className="vt-doc" data-frame="" data-app="" ref={at} />
      {cite.overlay}
      {createPortal(facts.facts?.archived ? null : <KeepingMark key={m.file} document={m.file} {...keeping} />, stamp)}
      {editing
        ? createPortal(
            <Suspense fallback={<p className="pe-wait">Opening the page</p>}>
              <PageEditor page={editing} onDirty={onDirty} onSaved={saved} />
            </Suspense>,
            editing.el,
          )
        : null}
      {createPortal(<DocThreads file={m.file} />, talk)}
      {createPortal(
        <>
          <PageFields key={`facts ${m.file}`} document={m.file} view={page} stamp={stamp} {...facts} saved={(version) => (saved(version), keeping.read())} />
          {m.template ? <TemplateLine key={m.template.id} standing={m.template} /> : null}
          {m.claims ? <ClaimsLine c={m.claims} /> : null}
          <CopiesLine key={m.file} copies={copies} read={read} />
        </>,
        under,
      )}
    </>
  );
}
