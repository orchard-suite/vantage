/**
 * Label values against their kind: a declared name, its type, a choice it
 * offers, a size it keeps. A goal's `current` is set only by a measure and
 * its `attested` only by an attestation (VAN-3105),
 * and its `reads` names a counted fact in the form a measure reads
 * (VAN-3085).
 */
import type { KindLabel } from '@vantage/model';
import { tooLong } from '@vantage/model/too-long';
import { badRequest } from '../http.ts';
import { isGoal, parseReads } from './goal.ts';
import { CONFIDENCE_LABELS } from './goal-owner.ts';
import { onScale, type KindDef } from './kinds.ts';
import { sizeValue } from './size-scale.ts';
import { valuesWithHints } from './label-guide.ts';
import { LABEL_TEXT_MAX, type LabelValue } from './state.ts';

/** Why a write may not set the horizon: the hub works it out from plans (VAN-3211). */
export const HORIZON_WORKED = 'horizon is worked out, never set (VAN-3211): work in a running plan is now, in a draft plan is next, and in no plan is later. To move work nearer, put it in a plan: {"item": "<KEY>", "plan": "<plan name or key>"}; to move it back, take it out: {"plan": null}';

/** Checks label values against the kind: a declared name, its type, a choice it offers, a size it keeps. `null` removes one. */
export function checkLabels(def: KindDef, labels: Readonly<Record<string, unknown>>): Record<string, LabelValue | null> {
  const out: Record<string, LabelValue | null> = {};
  for (const [name, value] of Object.entries(labels)) {
    if (name === 'horizon') throw badRequest(HORIZON_WORKED);
    const l = def.labels.find((x) => x.name === name);
    if (!l) throw badRequest(`${def.name} has no label ${name}; its labels: ${def.labels.map((x) => `${x.name} (${x.type})`).join(', ') || 'none'}`);
    if (value === null) {
      if (l.required) throw badRequest(`${name} is never cleared, only changed: ${valuesWithHints(l)}`);
      out[name] = null;
      continue;
    }
    switch (l.type) {
      case 'number':
      case 'money': {
        // A number sent as its digits is that number.
        const n = typeof value === 'string' && value.trim() && Number.isFinite(Number(value)) ? Number(value) : value;
        if (typeof n !== 'number' || !Number.isFinite(n)) throw badRequest(`label ${name} is a ${l.type}; give a number`);
        if ((l.min !== undefined && n < l.min) || (l.max !== undefined && n > l.max)) throw badRequest(`label ${name} is a number from ${l.min ?? 'any'} to ${l.max ?? 'any'}`);
        out[name] = n;
        break;
      }
      case 'date':
        if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) throw badRequest(`label ${name} is a date; give it as 2026-03-01`);
        out[name] = value;
        break;
      case 'choice':
        // On the scale of agent time a size is its band, given as the band or as the estimate in minutes (VAN-3174).
        if (name === 'size' && onScale(def)) {
          out[name] = sizeValue(value);
          break;
        }
        if (typeof value !== 'string' || !l.choices!.includes(value)) throw badRequest(`label ${name} is one of ${valuesWithHints(l)}`);
        out[name] = value;
        break;
      case 'text':
        if (typeof value !== 'string' || value.length > LABEL_TEXT_MAX) {
          const rule = `label ${name} is text of at most ${LABEL_TEXT_MAX} characters; a nested value or a document is never a label`;
          throw badRequest(typeof value === 'string' ? tooLong('label', value.length, rule) : rule);
        }
        out[name] = value;
        break;
    }
  }
  return out;
}

/** Refuses a new item that leaves out a label its kind requires, with the values it may take and how to send one. `what` opens the sentence: `a new shop/work item`. */
export function needsLabels(def: Pick<KindDef, 'labels'>, labels: Readonly<Record<string, unknown>>, what: string): void {
  for (const l of def.labels) if (l.required && (labels[l.name] === undefined || labels[l.name] === null)) throw badRequest(`${what} needs its ${l.name}: ${valuesWithHints(l)}; send it in labels: { ${l.name}: ${l.choices![0]} }`);
}

/** Labels with every one the kind requires: work that is brought in or that the hub writes never fails for want of one, and takes `want` where the kind offers it, else the last choice. */
export function withRequired(def: Pick<KindDef, 'labels'>, labels: Readonly<Record<string, LabelValue>>, want?: string): Record<string, LabelValue> {
  const left = def.labels.filter((l) => l.required && labels[l.name] === undefined);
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

/** A choice as the label spells it, whatever case the value came in. */
const spelled = (l: KindLabel | undefined, value: LabelValue): LabelValue => (l?.type === 'choice' && typeof value === 'string' && !l.choices!.includes(value) ? (l.choices!.find((c) => c.toLowerCase() === value.toLowerCase()) ?? value) : value);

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
