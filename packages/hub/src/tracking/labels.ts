/**
 * Label values against their kind: a declared name, its type, a choice it
 * offers, a size it keeps. A goal's `current` is set only by a measure,
 * and its `reads` names a counted fact in the form a measure reads
 * (VAN-3085).
 */
import { badRequest } from '../http.ts';
import { isGoal, parseReads } from './goal.ts';
import type { KindDef } from './kinds.ts';
import { LABEL_TEXT_MAX, type LabelValue } from './state.ts';

/** Checks label values against the kind: a declared name, its type, a choice it offers, a size it keeps. `null` removes one. */
export function checkLabels(def: KindDef, labels: Readonly<Record<string, unknown>>): Record<string, LabelValue | null> {
  const out: Record<string, LabelValue | null> = {};
  for (const [name, value] of Object.entries(labels)) {
    const l = def.labels.find((x) => x.name === name);
    if (!l) throw badRequest(`${def.prefix} has no label ${name}; its labels: ${def.labels.map((x) => `${x.name} (${x.type})`).join(', ') || 'none'}`);
    if (value === null) {
      out[name] = null;
      continue;
    }
    switch (l.type) {
      case 'number':
      case 'money':
        if (typeof value !== 'number' || !Number.isFinite(value)) throw badRequest(`label ${name} is a ${l.type}; give a number`);
        if ((l.min !== undefined && value < l.min) || (l.max !== undefined && value > l.max)) throw badRequest(`label ${name} is a number from ${l.min ?? 'any'} to ${l.max ?? 'any'}`);
        out[name] = value;
        break;
      case 'date':
        if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) throw badRequest(`label ${name} is a date; give it as 2026-03-01`);
        out[name] = value;
        break;
      case 'choice':
        if (typeof value !== 'string' || !l.choices!.includes(value)) throw badRequest(`label ${name} is one of ${l.choices!.join(', ')}`);
        out[name] = value;
        break;
      case 'text':
        if (typeof value !== 'string' || value.length > LABEL_TEXT_MAX) throw badRequest(`label ${name} is text of at most ${LABEL_TEXT_MAX} characters; a nested value or a document is never a label`);
        out[name] = value;
        break;
    }
  }
  return out;
}

/** Refuses a change to a goal's labels that only a measure makes, or a `reads` that names no counted fact. */
export function goalLabels(def: Pick<KindDef, 'base' | 'root'>, key: string, changed: Readonly<Record<string, LabelValue | null>>): void {
  if (!isGoal(def)) return;
  if ('current' in changed) throw badRequest(`${key}'s current value is set by a measure, with a note: vantage_item {"actions":[{"item":"${key}","measure":42,"note":"why it moved"}]}`);
  if (typeof changed['reads'] === 'string') parseReads(changed['reads']);
}
