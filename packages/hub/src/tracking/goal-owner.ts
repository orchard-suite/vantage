/**
 * What only a goal's owner says about it, as the fold keeps it in the
 * goal's labels: the points they attest on top of the record (VAN-3105),
 * and how sure they are of it (VAN-3161 point 3). Pure, so the fold, the
 * verbs, and the pages agree.
 */
import type { LabelValue } from './state.ts';

/** A goal's attested points after one more attestation, held from 0 to 100. */
export function attestedAfter(was: LabelValue | undefined, points: number): number {
  const sum = (typeof was === 'number' ? was : 0) + points;
  return Math.round(Math.min(100, Math.max(0, sum)) * 100) / 100;
}

/** How sure a goal's owner is of it, the surest first. */
export const CONFIDENCES = ['high', 'medium', 'low'] as const;
export type Confidence = (typeof CONFIDENCES)[number];

/** The labels a confidence event sets: the level, and when its owner said it. */
export const CONFIDENCE_LABELS = ['confidence', 'confidence_at'] as const;

/** A goal's labels after its owner says how sure they are. */
export const confidenceLabels = (level: Confidence, at: string): Record<(typeof CONFIDENCE_LABELS)[number], string> => ({ confidence: level, 'confidence_at': at });

/** A goal's confidence as its owner last said it. */
export interface ConfidenceMark {
  readonly level: Confidence;
  /** When it was said. */
  readonly at: string;
  /** Why, in the owner's words. */
  readonly note?: string;
}

/** The confidence a goal's labels hold, or nothing when its owner never said. */
export function confidenceOf(labels: Readonly<Record<string, LabelValue>>): ConfidenceMark | undefined {
  const level = CONFIDENCES.find((c) => c === labels['confidence']);
  const at = labels['confidence_at'];
  return level && typeof at === 'string' ? { level, at } : undefined;
}

/** Confidence in words: "confidence medium, set 2026-12-09: the vendor slipped a week". */
export function confidenceText(c: ConfidenceMark): string {
  const why = c.note?.split('\n')[0];
  return `confidence ${c.level}, set ${c.at.slice(0, 10)}${why ? `: ${why}` : ''}`;
}
