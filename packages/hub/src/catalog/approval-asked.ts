/**
 * What an approval that carries a plan says of itself, whoever tells it: the
 * catalog's record, read part by part, or the catalog's own page asking for
 * words about it. Why it was asked, who asked, and the work it is for stand
 * apart from its other inputs, since a reader wants those first.
 */
import type { Approval } from './ask.ts';
import type { Planned } from './reason-parts.ts';

/** The titles the catalog gives the lines that say what a run is for (ORC-1032). */
const WHY = 'Why';
const ASKER = 'Asked by';
const WORK = 'Work';
const KEY = /\b[A-Z][A-Z0-9]{1,11}-\d+\b/g;

export interface AskedChange {
  /** Its key in the estate's approvals inbox, the same whoever tells of it. */
  readonly key: string;
  readonly title: string;
  readonly why?: string | undefined;
  /** Who asked, in words: "claude, for Ada". */
  readonly asker?: string | undefined;
  /** The work it is for, as whoever asked named it. */
  readonly work: readonly string[];
  readonly planned: Planned;
}

/** The keys of work in what names it: a key, a title that opens with one, or an address that ends in one. */
export const workKeys = (work: readonly string[]): string[] => [...new Set(work.flatMap((w) => w.match(KEY) ?? []))];

/** An approval as the change it asks for, or nothing when it carries no plan. */
export function askedChange(a: Approval): AskedChange | undefined {
  const parts = a.parts ?? [];
  const planned = parts.find((p): p is { title: string; planned: Planned } => typeof p === 'object' && 'planned' in p)?.planned;
  if (!planned) return undefined;
  const said = (title: string): string | undefined => parts.find((p): p is { title: string; value: string } => typeof p === 'object' && 'value' in p && p.title === title)?.value;
  const [why, asker, work] = [said(WHY) ?? planned.why, said(ASKER) ?? a.requester ?? undefined, said(WORK)];
  return { key: a.key, title: a.title, ...(why ? { why } : {}), ...(asker ? { asker } : {}), work: [...(work ? [work] : []), ...(a.frees ?? []).map((f) => f.key)], planned };
}
