/**
 * The release this app came with, and whether the hub runs a newer one. A
 * new release never reloads a page the reader is on: the page keeps its own
 * code, the hub keeps serving that code's files, and the reader is told once
 * that a newer release is ready. The next page they open loads it, or they
 * reload when they choose. Until then the page goes on updating from the
 * newer release, as long as the data still has the shape this code was built
 * for. Where a release changed that shape, the page keeps what it shows and
 * says it stopped.
 */
import { useSyncExternalStore } from 'react';
import type { Shapes } from '../../../hub/src/web/shapes.ts';

/** The shapes this code was built for; the build writes them in, and code run from source has none. */
declare const __PAGE_SHAPES__: Shapes | undefined;
const BUILT_FOR = typeof __PAGE_SHAPES__ === 'undefined' ? undefined : __PAGE_SHAPES__;

/** The hub release this app came with: the first frame's. */
let built: string | undefined;
let shapes: Shapes | undefined;
/** The parts shown that a newer release answered in a shape this code does not know, so they no longer update. */
const stopped = new Set<'page' | 'frame'>();
/** The newer release the hub answered with, or true when this app's own code could not load and only a reload brings it. */
let ready: string | true | undefined;
const told = new Set<() => void>();

/** Takes in the release of a frame and answers the app's own: only the first one counts, since the app's code is the code that came with it. */
export function builtFor(release: string, known: Shapes | undefined = BUILT_FOR): string {
  if (built === undefined) shapes = known;
  return (built ??= release);
}

/** Whether this code can draw data a release answered: its own release's, or another's in the shape this code was built for. */
function knows(release: string | null | undefined, shape: string | undefined, own: string | undefined): boolean {
  return !built || !release || release === built || (shape !== undefined && shape === own);
}
export const knowsPage = (release: string | null, model: { readonly shape?: string; readonly view: { readonly kind: string } }): boolean => knows(release, model.shape, shapes?.pages[model.view.kind]);
export const knowsFrame = (f: { readonly version: string; readonly shape?: string }): boolean => knows(f.version, f.shape, shapes?.frame);

/** Notes whether a part shown took in the hub's last answer. An older copy answering mid roll out stops nothing: the next answer mends it. */
export function updated(part: 'page' | 'frame', took: boolean): void {
  if (took ? !stopped.delete(part) : ready === undefined || stopped.has(part)) return;
  if (!took) stopped.add(part);
  tell();
}

/** Starts over as an app with no frame yet, for a test that shares its process with others that took one in. */
export function forgetRelease(): void {
  built = undefined;
  shapes = undefined;
  ready = undefined;
  stopped.clear();
}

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

function hear(f: () => void): () => void {
  told.add(f);
  return () => told.delete(f);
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
  return useSyncExternalStore(hear, () => ready, () => undefined);
}

/** Whether what is shown no longer updates until the reader reloads. */
export const hasStopped = (): boolean => stopped.size > 0;
export function useStopped(): boolean {
  return useSyncExternalStore(hear, hasStopped, () => false);
}
