/**
 * The journal tool contract's words and rules (VAN-5015): what the journal
 * plugin hands an agent, said the same way here, so a skill written against
 * one store reads the other unchanged. The plugin's README.md and
 * docs/pages.md are the contract; the contract test holds this file to it.
 */
import { badRequest } from '../http.ts';
import { nearest } from '../text/edit-text.ts';
import { journalRevision } from './store.ts';

/** One passage to replace: its old text, found once, and the new. */
export interface Edit {
  readonly old: string;
  readonly new: string;
}

/**
 * What a write names: either a whole page or edits, and for a page the
 * revision it was composed against. Edits apply to the page as it stands
 * when the write lands, so they need no revision and a stale one is no
 * matter: each edit's old text, found once, is what holds them to the page.
 * A whole page with no revision is written against the empty page: it makes
 * a page that is not there yet, and on one that is, it answers that page as
 * it stands, as a stale revision does. Answers the revision a page write
 * checks, undefined for edits.
 */
export function writeArgs(revision: string | undefined, page: string | undefined, edits: readonly Edit[] | undefined): string | undefined {
  if (!page === !edits?.length) throw badRequest('pass either page (the whole page) or edits, not both and not neither');
  if (edits?.length) return undefined;
  const given = (revision ?? '').trim();
  return given && !NO_REVISION.test(given) ? given : journalRevision('');
}

/** Words a writer sends for no revision at all, as for a page not written yet: the empty page's revision, so a page already there still answers as it stands. */
const NO_REVISION = /^(?:new|none|null|empty|0)$/i;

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
    if (n === 0) throw badRequest(`edit ${i + 1}: its old text is not on the page${nearest(out, e.old)}`);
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
export interface Subject {
  readonly heading: string;
  readonly text: string;
}

/** A page's "## " subjects, in order. */
export function subjects(page: string): Subject[] {
  const out: { heading: string; lines: string[] }[] = [];
  for (const line of page.split('\n')) {
    if (line.startsWith('## ')) out.push({ heading: line.slice(3).trim(), lines: [] });
    else out[out.length - 1]?.lines.push(line);
  }
  return out.map((s) => ({ heading: s.heading, text: s.lines.join('\n').trim() }));
}

/** The subjects whose heading is the name given, ignoring case, or, when none is, those whose heading holds it. */
function namedSubjects(all: readonly Subject[], name: string): Subject[] {
  const want = name.trim().replace(/^##\s+/, '').trim().toLowerCase();
  const exact = all.filter((s) => s.heading.toLowerCase() === want);
  return exact.length ? exact : all.filter((s) => s.heading.toLowerCase().includes(want));
}

function outlineOf(head: string, all: readonly Subject[]): string {
  if (!all.length) return `${head} It has no subjects yet. Add one with write_journal edits: an edit whose old is empty adds its new text at the end of the page.`;
  return `${head} Its subjects, in order:\n${all.map((s) => `\n- ${s.heading} (${s.text.length} characters)`).join('')}\n\nRead one with read_journal and subject. Change it, or add a new one, with write_journal edits.`;
}

/** A day read by its subjects: the outline, or one subject's text, as the journal plugin answers them (VAN-5015). */
export function subjectText(label: string, day: string, page: string, subject: string | undefined): string {
  const head = `The ${label} for ${day}. Revision ${journalRevision(page)}.`;
  const all = subjects(page);
  if (!subject?.trim()) return outlineOf(head, all);
  const found = namedSubjects(all, subject);
  if (found.length !== 1) {
    const why = found.length > 1 ? `${found.length} subjects on the page match "${subject}"; name one exactly.` : `No subject on the page is "${subject}".`;
    return `${why} ${outlineOf(head, all)}`;
  }
  const one = found[0]!;
  return `${head} One subject of it, as it reads on the page:\n\n## ${one.heading}\n\n${one.text}`;
}

/** The text of every subject a write took off the page, for its writer to check. */
function dropped(before: string, after: string): string {
  const kept = new Set(subjects(after).map((s) => s.heading.toLowerCase()));
  const gone = subjects(before).filter((s) => !kept.has(s.heading.toLowerCase()));
  if (!gone.length) return '';
  return '\n\nThese subjects are no longer on the page. If any fact in them was not woven in elsewhere, put it back:\n' + gone.map((s) => `\n### ${s.heading}\n\n${s.text}\n`).join('');
}
