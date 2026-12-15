/**
 * A document's page (VAN-5017): the hub's viewer bundle, loaded once and
 * mounted on a canvas that fills the frame, with its tools floating over
 * it. Leaving the page takes the viewer down, with every stream, timer, and
 * listener it started; while its YAML editor holds a change not yet saved,
 * the app asks before it leaves.
 */
import { useEffect, useRef } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { ViewerBundle } from '../../../viewer/src/main.ts';
import { loadBundle } from '../lib/bundles.ts';
import { useFrame } from '../lib/frame.ts';
import { addLeaveGuard } from '../lib/router.ts';
import type { ViewerMount } from '../../../viewer/src/main.ts';
import { useDiagramCite } from '../frame/comments/diagram-cite.tsx';

const UNSAVED = 'The YAML has changes that are not saved. Leave anyway?';

export function DocView({ view: m }: { readonly view: ViewOf<'doc'> }) {
  const at = useRef<HTMLDivElement>(null);
  const version = useFrame().version;
  // The reader's comments on boxes and slides (VAN-5068): the viewer offers what is selected, and draws the marks.
  const cite = useDiagramCite(m.file);
  const mounted = useRef<ViewerMount | undefined>(undefined);
  const marks = useRef(cite.marks);
  marks.current = cite.marks;
  useEffect(() => mounted.current?.marks(cite.marks), [cite.marks]);
  useEffect(() => {
    let stop: (() => void) | undefined;
    let unguard: (() => void) | undefined;
    let gone = false;
    const el = at.current;
    loadBundle<ViewerBundle>('viewer', 'vantageViewer', version)
      .then((b) => {
        if (gone || !el) return;
        const on = b.mount(el, { file: m.file, ...(m.theme ? { theme: m.theme } : {}), cite: cite.host });
        mounted.current = on;
        on.marks(marks.current);
        stop = on.stop;
        unguard = addLeaveGuard(() => (on.unsaved() ? UNSAVED : null));
      })
      .catch((e: unknown) => {
        if (!gone && el) el.textContent = e instanceof Error ? e.message : 'The viewer did not load.';
      });
    return () => {
      gone = true;
      unguard?.();
      stop?.();
      mounted.current = undefined;
    };
  }, [m.file, m.theme, version, cite.host]);
  return (
    <>
      <div id="vantage" className="vt-doc" data-frame="" data-app="" ref={at} />
      {cite.overlay}
    </>
  );
}
