/**
 * Label values against their kind: a declared name, its type, a choice it
 * offers, a size it keeps. A goal's `current` is set only by a measure and
 * its `attested` only by an attestation (VAN-3105),
 * and its `reads` names a counted fact in the form a measure reads
 * (VAN-3085).
 */
import { tooLong } from '@vantage/model/too-long';
import type { KindLabel } from '@vantage/model';
import { badRequest } from '../http.ts';
import { isGoal, parseReads } from './goal.ts';
import { CONFIDENCE_LABELS } from './goal-owner.ts';
import type { KindDef } from './kinds.ts';
import { checkLabels, severalOf } from './label-check.ts';
import { labelTakes } from './label-guide.ts';
import { LABEL_TEXT_MAX, LIST_SEPARATOR, type LabelValue } from './state.ts';
export { checkLabels, HORIZON_WORKED } from './label-check.ts';

/** What a call that leaves out a label may send for it: its first choice, or a value of its type. */
const sample = (l: KindLabel): string => (l.type === 'choice' ? l.choices![0]! : l.type === 'date' ? '2026-03-01' : l.type === 'text' ? '"..."' : String(l.min ?? 1));

/** Refuses a new item that leaves out labels its kind requires, naming each at once with what it takes and how to send them. `what` opens the sentence: `a new shop/work item`. */
export function needsLabels(def: Pick<KindDef, 'labels'>, labels: Readonly<Record<string, unknown>>, what: string): void {
  const left = def.labels.filter((l) => l.required && (labels[l.name] ?? '') === '');
  if (left.length) throw badRequest(`${what} needs its ${left.map((l) => `${l.name}: ${labelTakes(l)}`).join('; and its ')}; send ${left.length === 1 ? 'it' : 'them'} in labels: { ${left.map((l) => `${l.name}: ${sample(l)}`).join(', ')} }`);
}

/** Labels with every choice the kind requires: work that is brought in or that the hub writes never fails for want of a label, and takes `want` where the choice offers it, else the last one. A required label of another type, or a choice that holds several, has no value to make up, so it stays unset for whoever triages the item. */
export function withRequired(def: Pick<KindDef, 'labels'>, labels: Readonly<Record<string, LabelValue>>, want?: string): Record<string, LabelValue> {
  const left = def.labels.filter((l) => l.required && l.type === 'choice' && !l.several && labels[l.name] === undefined);
  return { ...labels, ...Object.fromEntries(left.map((l) => [l.name, want !== undefined && l.choices!.includes(want) ? want : l.choices!.at(-1)!])) };
}

/** What ends a text label cut to fit. */
export const CUT_MARK = ' … (cut)';

/** Label values as a writer that must not fail keeps them: each checked alone, a text over the limit cut to fit with a mark, a choice written in another case as the kind spells it, one the kind refuses left out. */
export interface FitLabels {
  readonly labels: Record<string, LabelValue>;
  readonly cut: readonly string[];
  readonly refused: readonly { readonly name: string; readonly value: LabelValue; readonly why: string }[];
}

/** A choice as the label spells it, whatever case the value came in; each one where the label holds several. */
function spelled(l: KindLabel | undefined, value: LabelValue): LabelValue {
  if (l?.type !== 'choice' || typeof value !== 'string') return value;
  const one = (v: string): string => (l.choices!.includes(v) ? v : (l.choices!.find((c) => c.toLowerCase() === v.toLowerCase()) ?? v));
  return l.several ? severalOf(value).map(one).join(LIST_SEPARATOR) : one(value);
}

export function fitLabels(def: KindDef, labels: Readonly<Record<string, LabelValue>>): FitLabels {
  const out: Record<string, LabelValue> = {};
  const cut: string[] = [];
  const refused: { name: string; value: LabelValue; why: string }[] = [];
  for (const [name, value] of Object.entries(labels)) {
    const label = def.labels.find((l) => l.name === name);
    const long = typeof value === 'string' && value.length > LABEL_TEXT_MAX && label?.type === 'text';
    const kept = long ? `${value.slice(0, LABEL_TEXT_MAX - CUT_MARK.length).trimEnd()}${CUT_MARK}` : spelled(label, value);
    try {
      const v = checkLabels(def, { [name]: kept })[name];
      if (v === null || v === undefined) continue;
      out[name] = v;
      if (long) cut.push(name);
    } catch (err) {
      refused.push({ name, value, why: (err as Error).message });
    }
  }
  return { labels: out, cut, refused };
}

/** Refuses a change to a goal's labels that only a measure or an attestation makes, or a `reads` that names no counted fact. */
export function goalLabels(def: Pick<KindDef, 'base' | 'root'>, key: string, changed: Readonly<Record<string, LabelValue | null>>): void {
  if (!isGoal(def)) return;
  if ('attested' in changed) throw badRequest(`${key}'s attested points are set only by its owner's attestation, with a note naming the work it covers: POST /items/${key}/attest {"points": 15, "note": "..."}`);
  if (CONFIDENCE_LABELS.some((k) => k in changed)) throw badRequest(`${key}'s confidence is its owner's own word, said on the goal's page: POST /items/${key}/confidence {"level": "medium", "note": "what is in the way"}`);
  if ('current' in changed) throw badRequest(`${key}'s current value is set by a measure, with a note: vantage_item {"actions":[{"item":"${key}","measure":42,"note":"why it moved"}]}`);
  if (typeof changed['reads'] === 'string') parseReads(changed['reads']);
}

/** Labels as they stand once a change lands: a null takes one away. */
export function mergeLabels(before: Readonly<Record<string, LabelValue>>, change: Readonly<Record<string, LabelValue | null>>): Record<string, LabelValue> {
  const out: Record<string, LabelValue> = { ...before };
  for (const [k, v] of Object.entries(change)) {
    if (v === null) delete out[k];
    else out[k] = v;
  }
  return out;
}
