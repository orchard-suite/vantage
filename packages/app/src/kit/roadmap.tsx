/**
 * The roadmap surface inside the app (VAN-3036): the hub's roadmap bundle,
 * loaded once, mounted on this element, and taken down when a person
 * leaves the view or the mount changes, so no stream, timer, or listener
 * outlives it.
 */
import { useEffect, useRef } from 'react';
import type { RoadmapMount } from '../../../hub/src/web/list/model.ts';
import type { RoadmapBundle } from '../../../viewer/src/roadmap/entry.ts';
import { csrfToken } from '../lib/api.ts';
import { useFrame } from '../lib/frame.ts';

let loading: Promise<RoadmapBundle> | undefined;

const loaded = (): RoadmapBundle | undefined => (window as unknown as { vantageRoadmap?: RoadmapBundle }).vantageRoadmap;

/** The bundle, loaded once for the life of the page; one already on the page is used as it is. */
function bundle(version: string): Promise<RoadmapBundle> {
  const have = loaded();
  if (have) return Promise.resolve(have);
  loading ??= new Promise<RoadmapBundle>((ok, fail) => {
    const s = document.createElement('script');
    s.src = `/roadmap.js?v=${encodeURIComponent(version)}`;
    s.onload = () => {
      const b = loaded();
      if (b) ok(b);
      else fail(new Error('The roadmap did not load.'));
    };
    s.onerror = () => {
      loading = undefined;
      fail(new Error('The roadmap did not load.'));
    };
    document.head.appendChild(s);
  });
  return loading;
}

export function Roadmap({ m }: { readonly m: RoadmapMount }) {
  const at = useRef<HTMLDivElement>(null);
  const version = useFrame().version;
  const key = JSON.stringify(m);
  useEffect(() => {
    let stop: (() => void) | undefined;
    let gone = false;
    const el = at.current;
    bundle(version)
      .then((b) => {
        if (gone || !el) return;
        const token = csrfToken();
        stop = b.mount(el, { ...m, ...(token ? { csrf: token } : {}) });
      })
      .catch((e: unknown) => {
        if (!gone && el) el.textContent = e instanceof Error ? e.message : 'The roadmap did not load.';
      });
    return () => {
      gone = true;
      stop?.();
    };
    // The mount is its options; a change to any of them mounts it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, version]);
  return <div className="rm-mount" ref={at} />;
}
