/**
 * An item's criteria (VAN-0007): the bullets under its body's `## Done
 * when`, read from the text, never kept apart from it. A criterion is met
 * when an event ticked it with its evidence: a commit, a check, or a note.
 * A tick names the criterion's words, so a line that is reworded reads as
 * open again until someone ticks it as it says now.
 */
import { dayOf } from '../day.ts';
import type { EventData, ItemState, RunEnd } from './state.ts';

/** The most criteria an item reads; a longer list is a plan, and its lines past this are parts to make. */
export const CRITERIA_MAX = 50;
/** The longest evidence a tick keeps: a commit, a check's name or link, or a short note. */
export const EVIDENCE_MAX = 400;

/** What met a criterion: the commit that did it, the check that showed it, or a note that says how. */
export type TickEvidence = { readonly commit: string } | { readonly check: string } | { readonly note: string };

export const EVIDENCE_KINDS = ['commit', 'check', 'note'] as const;

/** A criterion someone ticked: its words when they did, what met it, and when. */
export interface Tick {
  readonly text: string;
  readonly evidence: TickEvidence;
  readonly at: string;
}

export interface Criterion {
  /** Its place in the list, from 1. */
  readonly n: number;
  readonly text: string;
  readonly tick: Tick | null;
}

/** A criterion as a tick names it: its words, with no Markdown marks and one space between words. */
export const criterionText = (line: string): string => line.replace(/^\[[ xX]\]\s*/, '').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();

/** The bullets under a body's Done when heading, in order: a wrapped line joins the bullet above it, and a nested bullet is a detail of it. */
export function criteriaLines(body: string): string[] {
  const part = body.split(/^#{1,2} /m).find((x) => /^done when\b/i.test(x));
  if (!part) return [];
  const out: string[] = [];
  let open = false;
  for (const l of part.split('\n').slice(1)) {
    if (/^[-*] /.test(l)) {
      out.push(l.slice(2));
      open = true;
    } else if (open && /^\s+\S/.test(l) && !/^\s+([-*]|\d+\.) /.test(l)) out[out.length - 1] += ` ${l.trim()}`;
    else if (!/^\s+([-*]|\d+\.) /.test(l)) open = false;
  }
  return out.map(criterionText).filter((x) => x).slice(0, CRITERIA_MAX);
}

/** Each criterion of a body, with the tick that met it when one did. */
export function criteriaOf(body: string, ticks: readonly Tick[]): Criterion[] {
  const met = new Map(ticks.map((t) => [t.text, t]));
  return criteriaLines(body).map((text, i) => ({ n: i + 1, text, tick: met.get(text) ?? null }));
}

/** The criteria not met yet, each as `n. words`, the way a pass names them. */
export const openCriteria = (body: string, ticks: readonly Tick[]): string[] => criteriaOf(body, ticks).filter((c) => !c.tick).map((c) => `${c.n}. ${c.text}`);

/** The evidence as a line says it. */
export function evidenceText(e: TickEvidence): string {
  return 'commit' in e ? `commit ${e.commit}` : 'check' in e ? `check ${e.check}` : `note: ${e.note}`;
}

/** The fold of a tick or a reopen: one tick for each criterion's words, the newest. */
export function ticked(before: ItemState['ticks'], text: string, tick: Tick | null): Tick[] {
  return [...before.filter((t) => t.text !== text), ...(tick ? [tick] : [])];
}

/** The `#criteria` read: each criterion, met with its evidence and day, or open. */
export function criteriaText(key: string, list: readonly Criterion[]): string {
  if (!list.length) return `${key} has no Done when list; its criteria are the bullets under a "## Done when" heading in its body`;
  const met = list.filter((c) => c.tick).length;
  return [`${key} criteria: ${met} of ${list.length} met`, ...list.map((c) => `${c.n}. [${c.tick ? 'x' : ' '}] ${c.text}${c.tick ? `; ${evidenceText(c.tick.evidence)}, ${dayOf(c.tick.at)}` : ''}`)].join('\n');
}

/** The ticks a run's end brings: each line of its evidence that names an open criterion and carries proof meets it, with that proof as its check. */
export function runTicks(body: string, ticks: readonly Tick[], evidence: RunEnd['evidence']): Extract<EventData, { type: 'ticked' }>[] {
  const open = new Set(criteriaOf(body, ticks).filter((c) => !c.tick).map((c) => c.text));
  const out = new Map<string, Extract<EventData, { type: 'ticked' }>>();
  for (const e of evidence ?? []) {
    const text = criterionText(e.line);
    if (e.proof.length && open.has(text)) out.set(text, { type: 'ticked', text, evidence: { check: e.proof.join(', ').slice(0, EVIDENCE_MAX) } });
  }
  return [...out.values()];
}
