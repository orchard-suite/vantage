/**
 * The roadmap surface inside the app (VAN-3036): the hub's roadmap bundle,
 * loaded once, mounted on this element, and taken down when a person
 * leaves the view or the mount changes, so no stream, timer, or listener
 * outlives it. A view of a list hands it the list's picks, so a bulk act
 * works from Schedule, Ranked, and the Timeline (VAN-3168): the surface
 * reads and writes them through one store that keeps no copy of its own.
 */
import { useEffect, useRef, type RefObject } from 'react';
import type { RoadmapMount } from '../../../hub/src/web/list/model.ts';
import type { RoadmapBundle } from '../../../viewer/src/roadmap/entry.ts';
import type { Picks } from '../../../viewer/src/roadmap/pick.ts';
import { csrfToken } from '../lib/api.ts';
import { loadBundle } from '../lib/bundles.ts';
import { useFrame } from '../lib/frame.ts';

interface PickProps {
  readonly picked?: ReadonlySet<string>;
  readonly pick?: (key: string, on: boolean) => void;
}

/** The list's picks as the surface reads them: always the newest set and setter, and a call to each watcher when the set changes. */
function usePicks({ picked, pick }: PickProps): Picks | undefined {
  const now = useRef({ picked, pick });
  now.current = { picked, pick };
  const watchers = useRef(new Set<() => void>());
  const store = useRef<Picks>({
    has: (key) => now.current.picked?.has(key) ?? false,
    set: (key, on) => now.current.pick?.(key, on),
    watch: (changed) => {
      watchers.current.add(changed);
      return () => watchers.current.delete(changed);
    },
  });
  useEffect(() => {
    for (const w of watchers.current) w();
  }, [picked]);
  return pick ? store.current : undefined;
}

/** A page's own bar the roadmap's controls join, so they take one row. */
interface BarProps {
  readonly barAt?: RefObject<HTMLElement | null>;
}

/** Told when the reader switches the look. */
interface LookProps {
  readonly onLook?: (look: string) => void;
}

export function Roadmap({ m, barAt, onLook, ...pickProps }: { readonly m: RoadmapMount } & PickProps & BarProps & LookProps) {
  const at = useRef<HTMLDivElement>(null);
  const version = useFrame().version;
  const picks = usePicks(pickProps);
  const key = JSON.stringify(m);
  const picking = picks !== undefined;
  const looked = useRef(onLook);
  looked.current = onLook;
  useEffect(() => {
    let stop: (() => void) | undefined;
    let gone = false;
    const el = at.current;
    loadBundle<RoadmapBundle>('roadmap', 'vantageRoadmap', version)
      .then((b) => {
        if (gone || !el) return;
        const token = csrfToken();
        const bar = barAt?.current;
        stop = b.mount(el, { ...m, ...(token ? { csrf: token } : {}), ...(picks ? { picks } : {}), ...(bar ? { barAt: bar } : {}), onLook: (id) => looked.current?.(id) });
      })
      .catch((e: unknown) => {
        if (!gone && el) el.textContent = e instanceof Error ? e.message : 'The roadmap did not load.';
      });
    return () => {
      gone = true;
      stop?.();
    };
    // The mount is its options; a change to any of them mounts it again. The picks store never changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, version, picking]);
  return <div className="rm-mount" ref={at} />;
}
