/**
 * What one round of a run brought, as a person reads it (VAN-3065): its
 * summary as formatted text, each Done when line with its proofs, and the
 * files it made. A proof is a link, a file on the item, an item key, or
 * words; each comes named, so a reader never meets a bare file id.
 */
import type { KeyLinks } from '@vantage/model';
import type { Round } from '../tracking/item-runs.ts';
import type { Prose } from './desk-stage-model.ts';
import { bodyHtml, keyedHtml } from './decisions-page.ts';
import { escapeHtml } from './html.ts';

/** A round as the item page draws it: as reported, with what it brought laid out. */
export type ShownRound = Round & { readonly result: RunResult | null };

/** What an ended round brought. */
export interface RunResult {
  readonly summary?: Prose;
  readonly lines: readonly { readonly text: string; readonly proofs: readonly Prose[] }[];
  /** The files it made that no line cites, other than its summary page. */
  readonly files: readonly { readonly name: string; readonly href: string }[];
  /** Its summary page, when it made one. */
  readonly report?: string;
}

/** The longest a link's words run before they are cut. */
const LINK_TEXT = 60;

/** What `r` brought, read against the item's files and the keys the page resolves; null while it runs. */
export function runResult(r: Round, files: readonly { readonly id: string; readonly name: string }[], keys: KeyLinks, api: string): RunResult | null {
  const e = r.end;
  if (!e) return null;
  const names = new Map(files.map((f) => [f.id, f.name]));
  const view = (id: string): string => `${api}/files/${encodeURIComponent(id)}/view`;
  const cited = new Set<string>();
  const proof = (p: string): Prose => {
    const name = names.get(p);
    if (name !== undefined) {
      cited.add(p);
      return { html: `<a class="link" href="${escapeHtml(view(p))}" target="_blank" rel="noopener">${escapeHtml(name)}</a>` };
    }
    if (/^https?:\/\/\S+$/.test(p)) {
      const text = p.replace(/^https?:\/\//, '');
      return { html: `<a class="link" href="${escapeHtml(p)}">${escapeHtml(text.length > LINK_TEXT ? `${text.slice(0, LINK_TEXT - 1)}…` : text)}</a>` };
    }
    return { html: keyedHtml(p, keys) };
  };
  const lines = (e.evidence ?? []).map((x) => ({ text: x.line, proofs: x.proof.map(proof) }));
  const made = (e.files ?? []).filter((id) => id !== e.report && !cited.has(id) && names.has(id));
  return {
    ...(e.summary?.trim() ? { summary: { html: bodyHtml(`run-${r.round}`, e.summary, keys) } } : {}),
    lines,
    files: made.map((id) => ({ name: names.get(id)!, href: view(id) })),
    // A removed file leaves no link behind.
    ...(e.report && names.has(e.report) ? { report: view(e.report) } : {}),
  };
}
