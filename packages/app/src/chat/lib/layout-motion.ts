/**
 * How the chat eases a change of layout: for as long as the hub's motion
 * token says, and not at all for a reader who asked for less motion.
 */
export interface LayoutMotion {
  readonly active: boolean;
  readonly durationMs: number;
}

/** The token a layout change takes its time from. */
const DURATION = '--d-3';

export function layoutMotion(): LayoutMotion {
  if (typeof document === 'undefined' || typeof window === 'undefined') return { active: false, durationMs: 0 };
  const raw = getComputedStyle(document.documentElement).getPropertyValue(DURATION).trim();
  const amount = Number.parseFloat(raw);
  const durationMs = !Number.isFinite(amount) ? 0 : raw.endsWith('ms') ? amount : amount * 1000;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  return { active: durationMs > 0 && !reduced, durationMs };
}
