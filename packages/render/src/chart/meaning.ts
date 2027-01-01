/**
 * What a value means, and the color a chart says it in (VAN-5045 point 5):
 * good is green, worth a look is amber, bad is red, and a value that only
 * informs is blue. Every chart takes its colors from here, so none picks
 * one of its own. A value's meaning is the first of: what the chart's own
 * view says, what its field says, and the words below. A value with none
 * of them stays in the series colors, which hold no green, amber, or red.
 * Pure.
 */
import { LIGHT_PAINT, type Light, type Paint } from './scene.ts';

/** A value's color, and its light where the color is one. */
export interface Meaning {
  readonly paint: Paint;
  readonly light?: Light;
}

/** What a light means, as the colors a light is drawn in. */
export const meant = (light: Light): Meaning => ({ paint: LIGHT_PAINT[light], light });

/**
 * Words that mean the same thing in every chart. A yes, a no, an open, or a
 * closed is never here: whether it is good depends on what was asked, which
 * only the field or the chart's own view can say.
 */
const WORDS: Readonly<Record<Light, readonly string[]>> = {
  ok: ['success', 'successes', 'successful', 'succeeded', 'pass', 'passed', 'passes', 'passing', 'healthy', 'ok', 'good', 'green', 'on track', 'compliant', 'in compliance'],
  look: ['warning', 'warnings', 'warn', 'at risk', 'degraded', 'look', 'needs attention', 'amber', 'yellow'],
  off: ['fail', 'fails', 'failed', 'failing', 'failure', 'failures', 'unsuccessful', 'error', 'errors', 'errored', 'unhealthy', 'bad', 'red', 'broken', 'critical', 'off track', 'timed out', 'not compliant', 'non compliant', 'noncompliant', 'out of compliance'],
  info: [],
};
const BY_WORD: ReadonlyMap<string, Light> = new Map((Object.keys(WORDS) as Light[]).flatMap((light) => WORDS[light].map((w) => [w, light] as const)));

/** What a word means wherever it is charted, however it is written (`Off track`, `off_track`); nothing where it could go either way. */
export function wordMeaning(word: string): Meaning | undefined {
  const light = BY_WORD.get(word.trim().toLowerCase().replace(/[\s_-]+/g, ' '));
  return light && meant(light);
}

/** How far each repeat of one meaning in a chart fades toward the panel, so two bad values side by side still read apart. */
const FADE = [100, 62, 38] as const;

/** Each value's meaning as its chart draws it: a second value of one meaning is a lighter shade of the first. */
export function shaded(list: readonly (Meaning | undefined)[]): (Meaning | undefined)[] {
  const seen = new Map<Paint, number>();
  return list.map((m) => {
    if (!m?.light) return m;
    const n = seen.get(m.paint) ?? 0;
    seen.set(m.paint, n + 1);
    const keep = FADE[Math.min(n, FADE.length - 1)]!;
    return keep === 100 ? m : { ...m, paint: `color-mix(in srgb,${m.paint} ${keep}%,var(--panel))` };
  });
}
