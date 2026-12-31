/**
 * One label's value against its kind's own words for it, apart from any
 * item: what a write sends and what a move in the kind sets pass the same
 * check.
 */
import type { KindLabel } from '@vantage/model';
import { tooLong } from '@vantage/model/too-long';
import { badRequest } from '../http.ts';
import { onScale, type KindDef } from './kinds.ts';
import { sizeValue } from './size-scale.ts';
import { labelTakes, valuesWithHints } from './label-guide.ts';
import { LABEL_TEXT_MAX, LIST_SEPARATOR, type LabelValue } from './state.ts';

/** Why a write may not set the horizon: the hub works it out from plans (VAN-3211). */
export const HORIZON_WORKED = 'horizon is worked out, never set (VAN-3211): work in a running plan is now, in a draft plan is next, and in no plan is later. To move work nearer, put it in a plan: {"item": "<KEY>", "plan": "<plan name or key>"}; to move it back, take it out: {"plan": null}';

/** The values a choice that holds several was given, each once, in the order given. */
export const severalOf = (value: string): string[] => [...new Set(value.split(LIST_SEPARATOR).map((v) => v.trim()).filter(Boolean))];

/** A choice that holds several as the item keeps it: its values joined, each one the kind offers; none of them clears it. */
function severalValue(l: KindLabel, value: unknown): string | null {
  if (typeof value !== 'string') throw badRequest(`label ${l.name} is ${labelTakes(l)}`);
  const values = severalOf(value);
  const stray = values.filter((v) => !l.choices!.includes(v));
  if (stray.length) throw badRequest(`label ${l.name} has no value ${stray.join(LIST_SEPARATOR)}; it is ${labelTakes(l)}`);
  if (!values.length && l.required) throw badRequest(`${l.name} is never cleared, only changed: ${labelTakes(l)}`);
  return values.join(LIST_SEPARATOR) || null;
}

/** Checks label values against the kind: a declared name, its type, a choice it offers, a size it keeps. `null` removes one. */
export function checkLabels(def: KindDef, labels: Readonly<Record<string, unknown>>): Record<string, LabelValue | null> {
  const out: Record<string, LabelValue | null> = {};
  for (const [name, value] of Object.entries(labels)) {
    if (name === 'horizon') throw badRequest(HORIZON_WORKED);
    const l = def.labels.find((x) => x.name === name);
    if (!l) throw badRequest(`${def.name} has no label ${name}; its labels: ${def.labels.map((x) => `${x.name} (${x.type})`).join(', ') || 'none'}`);
    if (value === null) {
      if (l.required) throw badRequest(`${name} is never cleared, only changed: ${labelTakes(l)}`);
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
        if (l.several) {
          out[name] = severalValue(l, value);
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
