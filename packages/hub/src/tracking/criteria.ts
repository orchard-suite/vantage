/**
 * An item's criteria (VAN-0007): the bullets under its body's `## Done
 * when`, read from the text, never kept apart from it. A criterion is met
 * when an event ticked it with its evidence: a commit, a check, a note,
 * or a picture attached to the item.
 * A tick names the criterion's words, so a line that is reworded reads as
 * open again until someone ticks it as it says now.
 */
import { dayOf } from '../day.ts';
import { fileViewHref } from './file-preview.ts';
import type { EventData, ItemState, RunEnd } from './state.ts';

/** The most criteria an item reads; a longer list is a plan, and its lines past this are parts to make. */
export const CRITERIA_MAX = 50;
/** The longest evidence a tick keeps: a commit, a check's name or link, or a short note. */
export const EVIDENCE_MAX = 400;

/** What met a criterion: the commit that did it, the check that showed it, a note that says how, or a picture of it: a file attached to the item, by id, with its name (VAN-3135). */
export type TickEvidence = { readonly commit: string } | { readonly check: string } | { readonly note: string } | { readonly picture: string; readonly name: string };

/** A criterion someone ticked: its words when they did, what met it, and when; and the run whose end ticked it, when one did. */
export interface Tick {
  readonly text: string;
  readonly evidence: TickEvidence;
  readonly at: string;
  readonly run?: string;
}

export interface Criterion {
  /** Its place in the list, from 1. */
  readonly n: number;
  readonly text: string;
  /** The line as its writer wrote it, when its words left Markdown marks out: what a page draws. */
  readonly md?: string;
  readonly tick: Tick | null;
}

/** A criterion as a tick names it: its words, with no Markdown marks and one space between words. */
export const criterionText = (line: string): string => writtenLine(line).replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();

/** A criterion with its Markdown kept, without its checkbox: an address keeps every character it has. */
const writtenLine = (line: string): string => line.replace(/^\[[ xX]\]\s*/, '').replace(/\s+/g, ' ').trim();

/**
 * How a line is met (VAN-3128): a line with no mark by a commit; one marked
 * `(live)` by a check against a running system; one marked
 * `(picture)` only by a picture of it attached to the item (VAN-3135); one
 * marked `(parts)` by the item's parts, which the hub meets once every
 * part is done and opens again when one opens (`parts-lines.ts`). The mark
 * stands at the line's start or its end: writers put it at both.
 * Every line is met by proof: a person decides by answering a question,
 * never by a tick (VAN-3138).
 */
export type LineHow = { readonly how: 'code' } | { readonly how: 'live' } | { readonly how: 'picture' } | { readonly how: 'parts' };

export function lineHow(text: string): LineHow {
  const m = /^\((live|picture|parts)\)/i.exec(text) ?? /\((live|picture|parts)\)[.:]?$/i.exec(text);
  return m ? { how: m[1]!.toLowerCase() as 'live' | 'picture' | 'parts' } : { how: 'code' };
}

/** A line without the mark that says how it is met, as a page that shows what was met reads it. */
export const lineWords = (text: string): string => text.replace(/^\((live|picture|parts)\)\s*/i, '').replace(/\s*\((live|picture|parts)\)([.:]?)$/i, '$2').trim() || text;

/** The retired mark that left a line to a person's tick, with the person it named (VAN-3138). */
const PERSON_MARK = /^\(person(?::\s*([^)\s]+))?\)\s*/i;

/** A line the retired mark leaves to a person: its words without the mark, and whom it named. */
export function personLine(text: string): { readonly words: string; readonly who?: string } | undefined {
  const m = PERSON_MARK.exec(text);
  if (!m) return undefined;
  return { words: text.slice(m[0].length).trim() || text, ...(m[1] ? { who: m[1].toLowerCase() } : {}) };
}

/** Whether a tick proves its line: a picture line only by a picture. */
export const proves = (text: string, tick: Tick): boolean => lineHow(text).how !== 'picture' || 'picture' in tick.evidence;

/** Whether every line of a Done when is met: a list with at least one line, each ticked. */
export const allMet = (list: readonly Criterion[]): boolean => list.length > 0 && list.every((c) => c.tick);

/** The words of each bullet under a body's Done when heading, in order. */
export const criteriaLines = (body: string): string[] => writtenLines(body).map(criterionText);

/** The bullets under a body's Done when heading, as written: a wrapped line joins the bullet above it, and a nested bullet is a detail of it. */
function writtenLines(body: string): string[] {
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
  return out.filter((x) => criterionText(x)).map(writtenLine).slice(0, CRITERIA_MAX);
}

/** Where each bullet of a body's Done when list sits, as line ranges, read the way `criteriaLines` reads them. */
function bulletRanges(lines: readonly string[]): { readonly end: number; readonly bullets: { start: number; end: number }[] } | undefined {
  const head = lines.findIndex((l) => /^#{1,2} done when\b/i.test(l));
  if (head < 0) return undefined;
  const next = lines.findIndex((l, i) => i > head && /^#{1,2} /.test(l));
  const end = next < 0 ? lines.length : next;
  const bullets: { start: number; end: number }[] = [];
  let open = false;
  for (let i = head + 1; i < end; i++) {
    const l = lines[i]!;
    if (/^[-*] /.test(l)) {
      bullets.push({ start: i, end: i + 1 });
      open = true;
    } else if (open && /^\s+\S/.test(l)) bullets[bullets.length - 1]!.end = i + 1;
    else open = false;
  }
  return { end, bullets };
}

/** Each criterion with the exact checks nested under it, as one text: all its builder must show. */
export function criteriaChecks(body: string): { readonly text: string; readonly whole: string }[] {
  const lines = body.split('\n');
  const bullets = (bulletRanges(lines)?.bullets ?? []).filter((x) => criterionText(lines[x.start]!.slice(2)));
  return criteriaLines(body).map((text, i) => {
    const under = lines.slice(bullets[i]!.start + 1, bullets[i]!.end);
    const nested = under.findIndex((l) => /^\s+([-*]|\d+\.) /.test(l));
    return { text, whole: [text, ...(nested < 0 ? [] : under.slice(nested).map((l) => criterionText(l.trim().replace(/^([-*]|\d+\.) /, ''))))].join('\n') };
  });
}

/** A body with the `n`th criterion of its Done when list taken out, with its wrapped lines and details. */
export function withoutCriterion(body: string, n: number): string {
  const lines = body.split('\n');
  const b = bulletRanges(lines)?.bullets.filter((x) => criterionText(lines[x.start]!.slice(2)))[n - 1];
  if (!b) return body;
  return [...lines.slice(0, b.start), ...lines.slice(b.end)].join('\n');
}

/** A body with its Done when section taken out, for a page that draws the list on its own. */
export function withoutDoneWhen(body: string): string {
  const lines = body.split('\n');
  const head = lines.findIndex((l) => /^#{1,2} done when\b/i.test(l));
  if (head < 0) return body;
  return [...lines.slice(0, head), ...lines.slice(bulletRanges(lines)!.end)].join('\n').trim();
}

/** A body with one more criterion at the end of its Done when list, which it gains when it has none. */
export function withCriterion(body: string, text: string): string {
  const lines = body.split('\n');
  const r = bulletRanges(lines);
  if (!r) return `${body.trimEnd()}${body.trim() ? '\n\n' : ''}## Done when\n\n- ${text}\n`;
  const at = r.bullets.length ? r.bullets[r.bullets.length - 1]!.end : lines.findIndex((l) => /^#{1,2} done when\b/i.test(l)) + 1;
  const blank = !r.bullets.length && lines[at] !== '' ? [''] : [];
  return [...lines.slice(0, at), ...blank, `- ${text}`, ...lines.slice(at)].join('\n');
}

/** Each criterion of a body, with the tick that met it when one did; a tick that does not prove its line (a picture line with no picture) leaves it open. */
export function criteriaOf(body: string, ticks: readonly Tick[]): Criterion[] {
  const met = new Map(ticks.map((t) => [t.text, t]));
  return writtenLines(body).map((md, i) => {
    const text = criterionText(md);
    const t = met.get(text);
    return { n: i + 1, text, ...(md === text ? {} : { md }), tick: t && proves(text, t) ? t : null };
  });
}

/** The criteria not met yet, each as `n. words`, the way a pass names them. */
export const openCriteria = (body: string, ticks: readonly Tick[]): string[] => criteriaOf(body, ticks).filter((c) => !c.tick).map((c) => `${c.n}. ${c.text}`);

/** Where a picture a tick names is read: the item's file. */
export const pictureSrc = (key: string, e: TickEvidence): string | undefined => ('picture' in e ? fileViewHref(key, e.picture) : undefined);

/** The evidence as a line says it. */
export function evidenceText(e: TickEvidence): string {
  return 'commit' in e ? `commit ${e.commit}` : 'check' in e ? `check ${e.check}` : 'picture' in e ? `picture ${e.name}` : `note: ${e.note}`;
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

/**
 * What a run's end does to the criteria its evidence names. A line with
 * proof meets a criterion that is open, or that a run ticked before, with
 * this run's proof; a line with none opens again a criterion a run ticked.
 * A tick a person made stays: a run's account rewrites only runs' ticks.
 */
export function runTicks(body: string, ticks: readonly Tick[], evidence: RunEnd['evidence'], run: string): Extract<EventData, { type: 'ticked' } | { type: 'unticked' }>[] {
  const now = new Map(criteriaOf(body, ticks).map((c) => [c.text, c.tick]));
  const out = new Map<string, Extract<EventData, { type: 'ticked' } | { type: 'unticked' }>>();
  for (const e of evidence ?? []) {
    const text = criterionText(e.line);
    const tick = now.get(text);
    if (tick === undefined || (tick && !tick.run)) continue;
    const check = e.proof.join(', ').slice(0, EVIDENCE_MAX);
    if (e.proof.length) {
      if (!tick || !('check' in tick.evidence) || tick.evidence.check !== check) out.set(text, { type: 'ticked', text, evidence: { check }, run });
    }
    else if (tick) out.set(text, { type: 'unticked', text, note: `run ${run} did not prove it` });
  }
  return [...out.values()];
}
