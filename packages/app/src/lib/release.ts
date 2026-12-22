/**
 * The release this app came with, and whether the hub runs a newer one. A
 * new release never reloads a page the reader is on: the page keeps its own
 * code, the hub keeps serving that code's files, and the reader is told once
 * that a newer release is ready. The next page they open loads it, or they
 * reload when they choose.
 */
import { useSyncExternalStore } from 'react';

/** The hub release this app came with: the first frame's. */
let built: string | undefined;
/** The newer release the hub answered with, or true when this app's own code could not load and only a reload brings it. */
let ready: string | true | undefined;
const told = new Set<() => void>();

/** Takes in the release of a frame and answers the app's own: only the first one counts, since the app's code is the code that came with it. */
export function builtFor(release: string): string {
  return (built ??= release);
}

/** Starts over as an app with no frame yet, for a test that shares its process with others that took one in. */
export function forgetRelease(): void {
  built = undefined;
  ready = undefined;
}

/** The release this app came with, once its first frame is in. */
export const builtRelease = (): string | undefined => built;

/** A release as numbers, or none for a name that is not one (a build of the hub run from a checkout). */
function parts(v: string): number[] | undefined {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(v);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : undefined;
}

/** Whether release a came after release b. Two copies of the hub answer during a roll out, the older among them, and only a newer one is news. */
export function isNewer(a: string, b: string): boolean {
  const x = parts(a);
  const y = parts(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! > y[i]!;
  return false;
}

function tell(): void {
  for (const f of told) f();
}

/** Hears the release an answer came from: one newer than this app's is ready for the reader. */
export function heard(release: string | null | undefined): void {
  if (!release || !built || ready === true) return;
  if (!isNewer(release, typeof ready === 'string' ? ready : built)) return;
  ready = release;
  tell();
}

/** This app's own code failed to load: only a reload brings it, so the reader is told so. */
export function codeMissed(): void {
  if (ready === true) return;
  ready = true;
  tell();
}

/** Whether a newer release is ready: the reader's next move to another page loads it. */
export const releaseReady = (): boolean => ready !== undefined;

/** The newer release ready for the reader, true when one is ready under an unknown name, or none. */
export function useNewRelease(): string | true | undefined {
  return useSyncExternalStore(
    (f) => {
      told.add(f);
      return () => told.delete(f);
    },
    () => ready,
    () => undefined,
  );
}
