/**
 * A document's page (VAN-5017): the hub's viewer bundle, loaded once and
 * mounted on a canvas that fills the frame, with its tools floating over
 * it. Leaving the page takes the viewer down, with every stream, timer, and
 * listener it started; while its YAML editor holds a change not yet saved,
 * the app asks before it leaves.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { ViewerBundle } from '../../../viewer/src/main.ts';
import type { NotesHost } from '../../../viewer/src/notes.ts';
import { loadBundle } from '../lib/bundles.ts';
import { useFrame } from '../lib/frame.ts';
import { addLeaveGuard } from '../lib/router.ts';
import type { ViewerMount } from '../../../viewer/src/main.ts';
import { shown } from '../frame/comments/shared.ts';
import { useDiagramCite } from '../frame/comments/diagram-cite.tsx';
import { CopiesLine, useCopies } from './deck-copy.tsx';
import { DocNotes, type Beside } from './doc-notes.tsx';

const UNSAVED = 'The YAML has changes that are not saved. Leave anyway?';

export function DocView({ view: m }: { readonly view: ViewOf<'doc'> }) {
  const at = useRef<HTMLDivElement>(null);
  const version = useFrame().version;
  // The reader's comments on boxes and slides (VAN-5068): the viewer offers what is selected, and draws the marks.
  const cite = useDiagramCite(m.file);
  const mounted = useRef<ViewerMount | undefined>(undefined);
  // The files the reader made from the document, said under its title; the viewer places the element, this page fills it.
  const [under] = useState(() => document.createElement('div'));
  const { copies, read } = useCopies(m.file);
  const moved = useRef(read);
  moved.current = read;
  // Its notes, in the panel beside it: the viewer says what is shown and picked, and this page draws them.
  const [said] = useState(() => document.createElement('div'));
  const [beside, setBeside] = useState<Beside>();
  const notes = useMemo((): NotesHost => ({ el: said, changed: (state, acts) => (shown.set({ view: state.view, views: state.views, node: state.node }), setBeside({ state, acts })) }), [said]);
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
        const on = b.mount(el, { file: m.file, ...(m.theme ? { theme: m.theme } : {}), cite: cite.host, under: { el: under, moved: () => moved.current() }, notes });
        mounted.current = on;
        on.marks(marks.current);
        on.light(lit.current);
        stop = on.stop;
        unguard = addLeaveGuard(() => (on.unsaved() ? UNSAVED : null));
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
    };
  }, [m.file, m.theme, version, cite.host, under, notes]);
  return (
    <>
      <div id="vantage" className="vt-doc" data-frame="" data-app="" ref={at} />
      {cite.overlay}
      {createPortal(<CopiesLine key={m.file} copies={copies} read={read} />, under)}
      {beside ? createPortal(<DocNotes key={m.file} at={beside} since={m.since} />, said) : null}
    </>
  );
}
