/**
 * The journal tool contract's words and rules (VAN-5015): what the journal
 * plugin hands an agent, said the same way here, so a skill written against
 * one store reads the other unchanged. The plugin's README.md and
 * docs/pages.md are the contract; the contract test holds this file to it.
 */
import { badRequest } from '../http.ts';
import { journalRevision } from './store.ts';

/** One passage to replace: its old text, found once, and the new. */
export interface Edit {
  readonly old: string;
  readonly new: string;
}

/** What a write names: a revision, and either a whole page or edits. Answers the revision. */
export function writeArgs(revision: string | undefined, page: string | undefined, edits: readonly Edit[] | undefined): string {
  const r = (revision ?? '').trim();
  if (!r) throw badRequest('revision is required: pass the revision of the page you composed against, from a read or your last write');
  if (!page === !edits?.length) throw badRequest('pass either page (the whole page) or edits, not both and not neither');
  return r;
}

/** The line the MCP front ends a cut answer with (`packages/mcp/src/front.ts`). A page that holds it was composed from a cut read. */
const CUT_LINE = /^--- stopped at the size limit\b.*---$/m;

/** Replaces, in order, the one passage each edit names. An edit with no old text adds its new text at the end of the page, after a blank line: the way a new subject joins the day. */
export function applyEdits(page: string, edits: readonly Edit[]): string {
  let out = page;
  edits.forEach((e, i) => {
    if (!e.old) {
      if (!e.new.trim()) throw badRequest(`edit ${i + 1} has neither old nor new text`);
      out = `${out}\n\n${e.new.trim()}`.trim();
      return;
    }
    const n = out.split(e.old).length - 1;
    if (n === 0) throw badRequest(`edit ${i + 1}: its old text is not on the page`);
    if (n > 1) throw badRequest(`edit ${i + 1}: its old text appears ${n} times; include more of the passage around it`);
    out = out.replace(e.old, () => e.new);
  });
  return out;
}

/** The page a write leaves: the whole page given, or the edits applied to the page as it stands; trimmed, never empty. */
export function composed(current: string, page: string | undefined, edits: readonly Edit[] | undefined): string {
  const next = (edits?.length ? applyEdits(current, edits) : (page ?? '')).trim();
  if (!next) throw badRequest('the page would be empty; a page is never cleared');
  // A writer that composed its page from a read the size limit cut would save the cut as the whole page.
  if (CUT_LINE.test(next) && !CUT_LINE.test(current)) throw badRequest('the page holds the line that ends a read cut at the size limit, so it was composed from a cut read and would drop everything past the cut. Send edits instead: they apply to the whole stored page. A journal plugin that composes its page from the read is out of date: update it, and start a new session');
  return next;
}

const STALE = 'the page changed since that revision. Compose your change against it and write again. ';
const body = (page: string): string => page || '(nothing written yet)';
const words = (page: string): number => page.split(/\s+/).filter(Boolean).length;

/** A day of a journal as a reader is handed it. */
export function pageText(label: string, day: string, page: string): string {
  return `The ${label} for ${day}. Revision ${journalRevision(page)}.\n\n${body(page)}`;
}

/** A writer's day moved: the day as it now stands. */
export function staleText(label: string, day: string, current: string): string {
  return STALE + pageText(label, day, current);
}

/** A journal write: the new revision, how the page grew, where it is, and any subject it took off. */
export function writtenText(label: string, day: string, where: string, before: string, after: string): string {
  return `Wrote the ${label} for ${day}. Revision ${journalRevision(after)}. The page went from ${words(before)} to ${words(after)} words.\nPath: ${where}\nVerified in Vantage.${dropped(before, after)}`;
}

/** A page of the operating record as a reader is handed it. */
export function namedPageText(path: string, page: string): string {
  return `The page ${path}. Revision ${journalRevision(page)}.\n\n${body(page)}`;
}

/** A writer's page moved: the page as it now stands. */
export function namedStaleText(path: string, current: string): string {
  return STALE + namedPageText(path, current);
}

/** A page write, with where the page is now: its document's link (VANW-911). */
export function namedWrittenText(path: string, where: string, before: string, after: string): string {
  return `Wrote the page ${path}. Revision ${journalRevision(after)}. The page went from ${words(before)} to ${words(after)} words.\nPath: ${where}\nVerified in Vantage.${dropped(before, after)}`;
}

/** The pages under a folder, one per line. */
export function listText(dir: string, pages: readonly { readonly path: string; readonly revision: string }[]): string {
  const where = dir && dir !== '.' ? dir : 'the ops folder';
  if (!pages.length) return `No pages under ${where}.`;
  const head = `${pages.length} ${pages.length === 1 ? 'page' : 'pages'} under ${where}. Each line is a path relative to the ops folder and its revision.\n`;
  return head + pages.map((p) => `\n${p.path} (revision ${p.revision})`).join('');
}

/** One "## " subject of a page. */
interface Subject {
  readonly heading: string;
  readonly text: string;
}

function subjects(page: string): Subject[] {
  const out: { heading: string; lines: string[] }[] = [];
  for (const line of page.split('\n')) {
    if (line.startsWith('## ')) out.push({ heading: line.slice(3).trim(), lines: [] });
    else out[out.length - 1]?.lines.push(line);
  }
  return out.map((s) => ({ heading: s.heading, text: s.lines.join('\n').trim() }));
}

/** The text of every subject a write took off the page, for its writer to check. */
function dropped(before: string, after: string): string {
  const kept = new Set(subjects(after).map((s) => s.heading.toLowerCase()));
  const gone = subjects(before).filter((s) => !kept.has(s.heading.toLowerCase()));
  if (!gone.length) return '';
  return '\n\nThese subjects are no longer on the page. If any fact in them was not woven in elsewhere, put it back:\n' + gone.map((s) => `\n### ${s.heading}\n\n${s.text}\n`).join('');
}
