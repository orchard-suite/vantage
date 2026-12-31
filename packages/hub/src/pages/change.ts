/**
 * The change a stale page needs, carried by a proposal (VAN-3047, VAN-3028):
 * an agent writes the exact words that go and the words that take their
 * place, or none where the page is still right, and the person who keeps
 * the page accepts it in one act. It lands as that person's own edit, and
 * it confirms the page: they read what changed under it and what they took.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest, conflict, HttpError } from '../http.ts';
import { loadStored } from '../documents/model.ts';
import { readPage } from '../documents/pages.ts';
import type { VersionRow } from '../documents/repo.ts';
import { parseAddress } from '../text/address.ts';
import { patch } from '../text/change.ts';
import { pagePaths, requireDocumentAt } from '../text/things.ts';
import type { Change } from '../tracking/proposal.ts';
import { confirmPage, type PageAt } from './act.ts';
import { pageState } from './read.ts';

export type PageChange = Extract<Change, { do: 'page' }>;

/** One swap of exact words, in the page it names: its file, or its view's id where the document holds the page's words itself. */
export interface PageEdit {
  readonly in: string;
  readonly old: string;
  readonly new: string;
}

/** A page change as it reads against the page now. */
export interface PageResolved {
  readonly at: PageAt;
  readonly address: string;
  readonly edits: readonly PageEdit[];
  /** Why the page is out of date, each in one sentence its reader may see. */
  readonly why: readonly string[];
}

/** The pages whose words the document holds itself, by their view's id. */
const heldTexts = (head: VersionRow): Map<string, string> => new Map((loadStored(head.yaml, head.imports).document?.views ?? []).flatMap((v): [string, string][] => (v.kind === 'doc' && v.text !== undefined ? [[v.id, v.text]] : [])));

/** The page an edit names: its own, or the document's only page. */
function pageOf(pages: readonly string[], address: string, named: string | undefined): string {
  if (named !== undefined ? pages.includes(named) : pages.length === 1) return named ?? pages[0]!;
  throw badRequest(named === undefined ? `${address} holds ${pages.length} pages, so each edit names its own with in: ${pages.slice(0, 8).join(', ')}` : `${address} has no page ${named}; its pages: ${pages.slice(0, 8).join(', ')}`);
}

/** Reads a page change against the page as it stands, as its reader sees it. Words that are not there once are refused, with why. */
export async function resolvePageChange(ctx: AppContext, p: Principal, c: PageChange): Promise<PageResolved> {
  const a = parseAddress(c.page);
  if (a.kind !== 'document') throw badRequest(`page names a document, such as shop/run-book; ${c.page} does not`);
  const { ws, doc, head } = await requireDocumentAt(ctx, p, a, 'viewer');
  const address = `${ws.slug}/${doc.slug}`;
  const at = { workspace: ws, document: doc };
  const state = await pageState(ctx, p, at);
  if (!state) throw badRequest(`${address} holds no page; change a diagram with vantage_patch`);
  const texts = heldTexts(head);
  const pages = [...pagePaths(head), ...texts.keys()];
  const edits: PageEdit[] = [];
  for (const e of c.edits) {
    const file = pageOf(pages, address, e.in);
    const text = texts.get(file) ?? (await readPage(ctx, head, file)) ?? '';
    const n = text.split(e.old).length - 1;
    if (n !== 1) throw badRequest(`${address}/${file} ${n ? `says it ${n} times` : 'no longer says'}: ${e.old.slice(0, 120)}${n ? '; quote enough around it that it is there once' : ''}`);
    texts.set(file, text.replace(e.old, () => e.new));
    edits.push({ in: file, old: e.old, new: e.new });
  }
  return { at, address, edits, why: state.reasons.map((r) => r.line) };
}

/** The change as one line of the proposal's diff. */
export function pageChangeLine(id: string, r: PageResolved): string {
  const lines = (s: string): number => (s ? s.split('\n').length : 0);
  const sum = (f: (e: PageEdit) => string): number => r.edits.reduce((n, e) => n + lines(f(e)), 0);
  const what = r.edits.length ? `${r.edits.length} edit${r.edits.length === 1 ? '' : 's'}, +${sum((e) => e.new)} -${sum((e) => e.old)} lines` : 'still right as it stands';
  return `${id}  ${r.address}: ${what}, and the page is confirmed${r.why.length ? ` (${r.why.join('; ')})` : ''}`;
}

/** Lands an accepted page change as the accepting person's own edit, and confirms the page. */
export async function applyPageChange(ctx: AppContext, p: Principal, id: string, r: PageResolved, proposal: string): Promise<string> {
  if (r.at.workspace.role !== 'author') throw new HttpError(403, `change ${id}: only someone who may write ${r.address} accepts a change to it`);
  if (r.edits.length) {
    const { head } = await requireDocumentAt(ctx, p, { workspace: r.at.workspace.slug, document: r.at.document.slug }, 'author');
    // Words the document holds itself are set whole at their view: how its YAML wraps them is not the proposal's to quote.
    const held = heldTexts(head);
    const files = r.edits.filter((e) => !held.has(e.in)).map((e) => ({ address: `${r.address}/${e.in}`, old: e.old, new: e.new }));
    const views = [...new Set(r.edits.filter((e) => held.has(e.in)).map((e) => e.in))].map((id) => ({
      address: r.address,
      op: 'set' as const,
      path: `views.${id}.text`,
      value: r.edits.filter((e) => e.in === id).reduce((text, e) => text.replace(e.old, () => e.new), held.get(id)!),
    }));
    const results = await patch(ctx, p, [...files, ...views], { surface: p.surface, message: `Accepted ${proposal}` });
    const bad = results.find((x) => x.status !== 'saved' && x.status !== 'unchanged');
    if (bad) throw conflict(`change ${id}: ${bad.message}`);
  }
  const { ws, doc } = await requireDocumentAt(ctx, p, { workspace: r.at.workspace.slug, document: r.at.document.slug }, 'author');
  await confirmPage(ctx, p, { workspace: ws, document: doc }, { surface: p.surface });
  return `${r.address} ${r.edits.length ? 'changed and ' : ''}confirmed`;
}
