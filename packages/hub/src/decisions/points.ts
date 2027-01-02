/**
 * A record read as its parts: the decision block by block, so each point
 * stands beside the records it cites, and every field as plain words with
 * the name of the part it is in, so a search and a citation both say where.
 */
import { CITATION_TOKEN } from './token.ts';
import type { Alternative, Position } from './types.ts';

/** One block of a decision: a numbered point, a bullet, a heading, or prose (a paragraph, a table, a quote, code). */
export type Block =
  | { readonly kind: 'heading'; readonly level: number; readonly text: string }
  | { readonly kind: 'point'; readonly n: number; readonly md: string }
  | { readonly kind: 'bullet'; readonly md: string }
  | { readonly kind: 'prose'; readonly md: string };

const HEADING = /^(#{1,6})\s+(.+?)\s*#*$/;
const NUMBERED = /^(\d{1,3})[.)]\s+/;
const BULLET = /^[-*+]\s+/;
const FENCE = /^\s{0,3}(```|~~~)/;

/** An item's own text, with what hangs under it moved back by the width of its marker. */
const dedent = (text: string, marker: string): string =>
  text
    .slice(marker.length)
    .split('\n')
    .map((line, i) => (i ? line.replace(new RegExp(`^ {1,${Math.max(2, marker.length)}}`), '') : line))
    .join('\n');

function blockOf(text: string): Block {
  const h = HEADING.exec(text);
  if (h && !text.includes('\n')) return { kind: 'heading', level: h[1]!.length, text: h[2]! };
  const n = NUMBERED.exec(text);
  if (n) return { kind: 'point', n: Number(n[1]), md: dedent(text, n[0]) };
  const b = BULLET.exec(text);
  if (b) return { kind: 'bullet', md: dedent(text, b[0]) };
  return { kind: 'prose', md: text };
}

/** A decision's top level blocks in order. What is indented under a point stays in it, and a table stays with the words above it. */
export function blocksOf(markdown: string): Block[] {
  const out: Block[] = [];
  let cur: string[] = [];
  let fenced = false;
  const flush = (): void => {
    const text = cur.join('\n').trim();
    cur = [];
    if (text) out.push(blockOf(text));
  };
  for (const line of markdown.split(/\r?\n/)) {
    const fence = FENCE.test(line);
    if (!fenced) {
      const starts = NUMBERED.test(line) || BULLET.test(line) || HEADING.test(line);
      const parted = /^\S/.test(line) && cur.at(-1)?.trim() === '' && !line.startsWith('|');
      if (starts || parted) flush();
    }
    if (fence) fenced = !fenced;
    cur.push(line);
    if (!fenced && HEADING.test(line)) flush();
  }
  flush();
  return out;
}

/** Markdown down to its words on one line: links by their text, table cells joined by commas, and no marks. */
export function words(markdown: string): string {
  return markdown
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(```|~~~).*$/gm, ' ')
    .replace(/^\|?[\s:|-]{3,}\|?$/gm, ' ')
    .replace(/^\s*\||\|\s*$/gm, '')
    .replace(/\s*\|\s*/g, ', ')
    .replace(/^\s{0,3}(#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s?)/gm, '')
    .replace(/\*{1,3}|`/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The longest opening a row shows before it is cut at a word. */
const OPENING = 240;

/** How a text opens, in plain words: its first sentence, or its first words when that sentence runs on. */
export function openingOf(markdown: string): string {
  const first = blocksOf(markdown).find((b) => b.kind !== 'heading');
  const text = first ? words(first.md) : '';
  const said = new RegExp(`^.{20,${OPENING}}?[.!?](?=\\s|$)`).exec(text)?.[0];
  return said ?? (text.length > OPENING ? `${text.slice(0, text.lastIndexOf(' ', OPENING - 20))}…` : text);
}

/** The parts of a record a reader searches: everything but the exact words of the people who decided it. */
export interface Written {
  readonly decision: string;
  readonly context: string;
  readonly consequences: string;
  readonly design: string;
  readonly alternatives: readonly Alternative[];
  readonly words?: readonly string[];
  readonly position?: Position | null;
}

/** One part of a record: what a reader calls it, and its words. */
export interface Part {
  readonly where: string;
  readonly text: string;
}

const pointName = (b: Block): string => (b.kind === 'point' ? `Decision, point ${b.n}` : 'Decision');

/** A record's parts as plain words, the decision point by point first. */
export function partsOf(r: Written): Part[] {
  const field = (where: string, md: string): Part[] => (md.trim() ? [{ where, text: words(md) }] : []);
  return [
    ...blocksOf(r.decision).map((b) => ({ where: pointName(b), text: b.kind === 'heading' ? b.text : words(b.md) })),
    ...(r.position ? field('Its rule', r.position.line) : []),
    ...(r.words ?? []).flatMap((w) => field('What they said', w)),
    ...field('Context', r.context),
    ...field('Consequences', r.consequences),
    ...r.alternatives.flatMap((a) => field('Alternatives', `${a.option}. ${a.rejected}`)),
    ...field('Design', r.design),
  ].filter((p) => p.text);
}

/** The citations written in a text, each once, in the order they stand. */
export const citesIn = (text: string): string[] => [...new Set([...text.matchAll(CITATION_TOKEN)].map((m) => m[1]!))];

/** A record its Related list names and its text does not. */
export const RELATED = 'Related';

type Cited = Pick<Written, 'decision' | 'context' | 'consequences' | 'alternatives'> & { readonly title: string; readonly design?: string | null };

/** The part of a record each citation in its text first stands in: a point of the decision before its other fields. */
export function citedWhere(r: Cited): Map<string, string> {
  const at = new Map<string, string>();
  const put = (where: string, text: string): void => citesIn(text).forEach((c) => at.has(c) || at.set(c, where));
  for (const b of blocksOf(r.decision)) put(pointName(b), b.kind === 'heading' ? b.text : b.md);
  put('Title', r.title);
  put('Context', r.context);
  put('Consequences', r.consequences);
  put('Alternatives', r.alternatives.map((a) => `${a.option}\n${a.rejected}`).join('\n'));
  put('Design', r.design ?? '');
  return at;
}

/** The first part of a record that holds any of these citations. */
export function whereOf(r: Cited, citations: readonly string[]): string | undefined {
  for (const [c, where] of citedWhere(r)) if (citations.includes(c)) return where;
  return undefined;
}

/** Whether a citation stands in the decision itself, which is what people follow. */
export const inDecision = (where: string): boolean => where.startsWith('Decision');

/**
 * The points of a decision that say something other than they did on the
 * day it was decided, each with the day it first read as it does now. Two
 * texts of one point are compared as words, and wherever they stand, so a
 * new mark or a new number is no change. `kept` is every saved text of the
 * decision, oldest first.
 */
export function changedPoints(decision: string, kept: readonly { readonly day: string; readonly decision: string }[], decided: string): Map<number, string> {
  const pointsOf = (md: string): { readonly n: number; readonly text: string }[] => blocksOf(md).flatMap((b) => (b.kind === 'point' ? [{ n: b.n, text: words(b.md) }] : []));
  const texts = kept.map((k) => ({ day: k.day, points: new Set(pointsOf(k.decision).map((x) => x.text)) }));
  const from = Math.max(0, texts.findLastIndex((t) => t.day <= decided));
  const out = new Map<number, string>();
  if (!texts[from]?.points.size) return out;
  for (const { n, text } of pointsOf(decision)) {
    if (texts[from].points.has(text)) continue;
    const day = texts.slice(from + 1).find((t) => t.points.has(text))?.day;
    if (day && day > decided) out.set(n, day);
  }
  return out;
}

/** A text split at its headings: what stands before the first, then each heading with what follows it. */
export function headed(markdown: string): { readonly title?: string; readonly md: string }[] {
  const out: { title?: string; lines: string[] }[] = [{ lines: [] }];
  let fenced = false;
  for (const line of markdown.split(/\r?\n/)) {
    if (FENCE.test(line)) fenced = !fenced;
    const h = fenced ? null : HEADING.exec(line);
    if (h) out.push({ title: h[2]!, lines: [] });
    else out.at(-1)!.lines.push(line);
  }
  return out.map((p) => ({ ...(p.title ? { title: p.title } : {}), md: p.lines.join('\n').trim() })).filter((p) => p.md || p.title);
}
