/**
 * A wait that can never end (VAN-3067): items that wait on each other in a
 * loop, or an item that waits on one that was dropped. One finding per
 * loop, named by its first key, and one per wait on a dropped item.
 */
import type { Detector, Finding } from '../detector.ts';
import type { Roadmap } from '../health.ts';

/** Each loop of waits among open items, as its keys in order, starting at its smallest key. */
export function waitLoops(roadmaps: readonly Roadmap[]): string[][] {
  const next = new Map<string, string[]>();
  for (const r of roadmaps) for (const x of r.items) next.set(x.key, x.waitsOn.filter((w) => w.open).map((w) => w.key));
  const loops = new Map<string, string[]>();
  const walk = (path: string[]): void => {
    for (const n of next.get(path[path.length - 1]!) ?? []) {
      const i = path.indexOf(n);
      if (i >= 0) {
        const loop = path.slice(i);
        const start = loop.indexOf([...loop].sort()[0]!);
        const ordered = [...loop.slice(start), ...loop.slice(0, start)];
        loops.set(ordered.join(' '), ordered);
      } else if (path.length < 50) walk([...path, n]);
    }
  };
  for (const k of [...next.keys()].sort()) walk([k]);
  return [...loops.values()];
}

export const waitBroken: Detector = {
  id: 'wait-broken',
  about: 'a wait can never end',
  endsWhenGone: 'reason',
  detect(f) {
    const scopeOf = new Map(f.health.roadmaps.flatMap((r) => r.items.map((x) => [x.key, r.scope] as const)));
    const loops = waitLoops(f.health.roadmaps).map(
      (loop): Finding => ({
        subject: `loop ${loop.join(' ')}`,
        scope: scopeOf.get(loop[0]!) ?? null,
        title: loop.length === 1 ? `${loop[0]} waits on itself, so it can never start` : `${loop.join(', ')} wait on each other`,
        lead: loop.length === 1 ? 'Take out the wait.' : 'None of them can start while the others wait. Take out the wait that is not real.',
        severity: 'high',
        evidence: loop.map((k, i) => ({ line: `${k} waits on ${loop[(i + 1) % loop.length]}`, address: `${k}#links` })),
        facts: { loop: loop.join(',') },
      }),
    );
    const dropped = f.health.roadmaps.flatMap((r) =>
      r.items.flatMap((x) =>
        x.waitsOn
          .filter((w) => w.parked)
          .map(
            (w): Finding => ({
              subject: `${x.key} waits on ${w.key}`,
              scope: r.scope,
              title: `${x.key} waits on ${w.key}, which is ${w.state}`,
              lead: 'What it waits on will never be done. Take the wait off, or point it to what took its place.',
              severity: 'medium',
              evidence: [
                { line: `${x.key} waits on ${w.key}`, address: `${x.key}#links` },
                { line: `${w.key} is ${w.state}`, address: `${w.key}#history` },
              ],
              facts: { state: w.state },
            }),
          ),
      ),
    );
    return [...loops, ...dropped];
  },
};
