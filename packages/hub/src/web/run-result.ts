/**
 * What one round of a run brought, as a person reads it (VAN-3065): its
 * summary as formatted text, each Done when line with its proofs, and the
 * files it made. A proof is a link, a file on the item, an item key, or
 * words; each comes named, so a reader never meets a bare file id.
 */
import type { KeyLinks } from '@vantage/model';
import type { Round } from '../tracking/item-runs.ts';
import type { Prose } from './desk-stage-model.ts';
import { lineProse } from './criteria-view.ts';
import { bodyHtml, keyedHtml } from './decisions-page.ts';
import { escapeHtml } from './html.ts';
import { fileLink } from '../tracking/file-preview.ts';

/** A round as the item page draws it: as reported, with what it brought laid out. */
export type ShownRound = Round & { readonly result: RunResult | null };

/** What an ended round brought. */
export interface RunResult {
  readonly summary?: Prose;
  readonly lines: readonly { readonly line: Prose; readonly proofs: readonly Prose[] }[];
  /** The files it made that no line cites, other than its summary page. */
  readonly files: readonly { readonly name: string; readonly href: string }[];
  /** Its summary page, when it made one. */
  readonly report?: string;
}

/** A file on the item, as its link needs it. */
type ItemFile = Parameters<typeof fileLink>[1];

/** The longest a link's words run before they are cut. */
const LINK_TEXT = 60;

/** What `r` brought, read against the item's files and the keys the page resolves; null while it runs. */
export function runResult(r: Round, files: readonly ItemFile[], keys: KeyLinks, item: string): RunResult | null {
  const e = r.end;
  if (!e) return null;
  const held = new Map(files.map((f) => [f.id, { name: f.name, href: fileLink(item, f).href }]));
  const cited = new Set<string>();
  const proof = (p: string): Prose => {
    const file = held.get(p);
    if (file) {
      cited.add(p);
      return { html: `<a class="link" href="${escapeHtml(file.href)}" target="_blank" rel="noopener">${escapeHtml(file.name)}</a>` };
    }
    if (/^https?:\/\/\S+$/.test(p)) {
      const text = p.replace(/^https?:\/\//, '');
      return { html: `<a class="link" href="${escapeHtml(p)}">${escapeHtml(text.length > LINK_TEXT ? `${text.slice(0, LINK_TEXT - 1)}…` : text)}</a>` };
    }
    return { html: keyedHtml(p, keys) };
  };
  const lines = (e.evidence ?? []).map((x) => ({ line: lineProse(x.line, keys), proofs: x.proof.map(proof) }));
  const made = (e.files ?? []).filter((id) => id !== e.report && !cited.has(id));
  const report = e.report ? held.get(e.report) : undefined;
  return {
    ...(e.summary?.trim() ? { summary: { html: bodyHtml(`run-${r.round}`, e.summary, keys) } } : {}),
    lines,
    // A removed file leaves no link behind.
    files: made.flatMap((id) => held.get(id) ?? []),
    ...(report ? { report: report.href } : {}),
  };
}
