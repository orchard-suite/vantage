/**
 * Label values against their kind: a declared name, its type, a choice it
 * offers (one, or a tag set of several), a size it keeps. A goal's `current` is set only by a measure and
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
import { LABEL_TEXT_MAX, LIST_SEPARATOR, type LabelValue } from './state.ts';

/** Checks label values against the kind: a declared name, its type, a choice it offers, a size it keeps. `null` removes one. */
export function checkLabels(def: KindDef, labels: Readonly<Record<string, unknown>>): Record<string, LabelValue | null> {
  const out: Record<string, LabelValue | null> = {};
  for (const [name, value] of Object.entries(labels)) {
    const l = def.labels.find((x) => x.name === name);
    if (!l) throw badRequest(`${def.name} has no label ${name}; its labels: ${def.labels.map((x) => `${x.name} (${x.type})`).join(', ') || 'none'}`);
    if (value === null) {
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
        if (l.many) {
          out[name] = tagSet(l, value);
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

/**
 * A tag set (a choice that is `many`) as the item keeps it: its values joined by `, `, in the kind's order, each once,
 * so a query's `label: name=value` matches any one. It is written the same way, or as a list; an empty set clears it.
 */
function tagSet(l: KindLabel, value: unknown): string | null {
  const given = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : undefined;
  if (!given || given.some((v) => typeof v !== 'string')) throw badRequest(`label ${l.name} is a tag set: its values joined by "${LIST_SEPARATOR}", any of ${valuesWithHints(l)}`);
  const values = new Set((given as string[]).map((v) => v.trim()).filter(Boolean));
  const stray = [...values].filter((v) => !l.choices!.includes(v));
  if (stray.length) throw badRequest(`label ${l.name} has no value ${stray.join(', ')}; it is a tag set of any of ${valuesWithHints(l)}`);
  return values.size ? l.choices!.filter((c) => values.has(c)).join(LIST_SEPARATOR) : null;
}

/** What ends a text label cut to fit. */
export const CUT_MARK = ' … (cut)';

/** Label values as a writer that must not fail keeps them: each checked alone, a text over the limit cut to fit with a mark, one the kind refuses left out. */
export interface FitLabels {
  readonly labels: Record<string, LabelValue>;
  readonly cut: readonly string[];
  readonly refused: readonly { readonly name: string; readonly value: LabelValue; readonly why: string }[];
}

export function fitLabels(def: KindDef, labels: Readonly<Record<string, LabelValue>>): FitLabels {
  const out: Record<string, LabelValue> = {};
  const cut: string[] = [];
  const refused: { name: string; value: LabelValue; why: string }[] = [];
  for (const [name, value] of Object.entries(labels)) {
    const long = typeof value === 'string' && value.length > LABEL_TEXT_MAX && def.labels.find((l) => l.name === name)?.type === 'text';
    const kept = long ? `${value.slice(0, LABEL_TEXT_MAX - CUT_MARK.length).trimEnd()}${CUT_MARK}` : value;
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
