/**
 * A new office file in a person's store (VAN-5028 point 8). A Word or
 * Excel file is made from its text form, written into an empty file; a
 * PowerPoint file is a Vantage deck saved as PowerPoint, since a deck is
 * how Vantage makes slides (VAN-5009); and a page of words here becomes a
 * Word file or a PDF. The file is saved to the store, never kept here, and
 * the hub keeps which page or deck it was made from.
 */
import { PublicationSchema } from '@vantage/publish';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError, badRequest } from '../http.ts';
import { staysIn } from '../areas/area.ts';
import { copyInputs, hubProducer } from '../publishing/producer.ts';
import { parseAddress, type Address } from '../text/address.ts';
import { requireDocumentAt, type DocumentAt } from '../text/things.ts';
import type { VersionRow } from '../documents/repo.ts';
import { blankExcel, blankWord } from '../../../office/src/blank.ts';
import { writeWord } from '../../../office/src/docx.ts';
import { writeExcel } from '../../../office/src/xlsx.ts';
import { OfficeError } from '../../../office/src/ooxml.ts';
import type { ChangeResult } from '../text/change.ts';
import type { Changed } from './changes.ts';
import { keepCopy } from './copy-rows.ts';
import type { FileRow } from './file-model.ts';
import { fileLink } from './files.ts';
import { makeFile, newName, type NewKind, type Making } from './store.ts';

/** The sheets a workbook's text names, in order. */
const sheetsIn = (text: string): string[] => text.split('\n').flatMap((l) => (l.startsWith('## ') ? [l.slice(3)] : []));

type Whole = DocumentAt & { readonly head: VersionRow };
/** A document here a file is made from, as its reader may see it: its head version, and where it sits. */
export interface Source {
  readonly at: Whole;
  readonly from: NonNullable<Changed['from']>;
  readonly page?: string;
}

/** The document a file is made from. */
export async function sourceOf(ctx: AppContext, p: Principal, a: Extract<Address, { kind: 'document' | 'page' }>, what: string): Promise<Source> {
  const at = await requireDocumentAt(ctx, p, a, 'viewer');
  staysIn(at.ws, what);
  return { at, from: { address: `${at.ws.slug}/${at.doc.slug}`, id: at.doc.id, title: at.doc.name }, ...(a.kind === 'page' ? { page: a.page } : {}) };
}

/** The document a file's text names when it is one line that is an address here; undefined when the text is the file's own words. */
export function addressIn(text: string): Extract<Address, { kind: 'document' | 'page' }> | undefined {
  const line = text.trim();
  if (!line || /[\s]/.test(line)) return undefined;
  try {
    const a = parseAddress(line);
    return (a.kind === 'document' || a.kind === 'page') && a.part === undefined ? a : undefined;
  } catch {
    return undefined;
  }
}

/** The document as one file of a format, drawn as its reader may see it; none when it holds nothing that format draws. */
async function produced(ctx: AppContext, p: Principal, { at }: Source, format: 'pptx' | 'pdf'): Promise<{ readonly bytes?: Uint8Array; readonly why?: string }> {
  const publication = PublicationSchema.parse({ id: `file-${at.doc.id}`, document: at.doc.id, formats: [format], target: 'download', config: {} });
  const stamp = { title: at.doc.name, version: at.head.id, publishedAt: new Date().toISOString() };
  const warnings: string[] = [];
  const made = await hubProducer(ctx, { document: at.doc, version: at.head, stamp, reader: p, onWarning: (m) => warnings.push(m) })({ publication, stamp });
  const file = made.find((f) => f.kind === format);
  return file ? { bytes: file.bytes } : warnings[0] ? { why: warnings[0] } : {};
}

/** A deck in the hub as PowerPoint. */
export async function deckPptx(ctx: AppContext, p: Principal, s: Source): Promise<Uint8Array> {
  const { bytes, why } = await produced(ctx, p, s, 'pptx');
  if (!bytes) throw badRequest(`${s.from.address} has no deck to make a PowerPoint file of${why ? `: ${why}` : ''}`);
  return bytes;
}

/** The longest a page may take to print. */
const PRINT_MS = 60_000;

/** A page of HTML printed to a PDF by the renderer beside the hub. */
async function printed(ctx: AppContext, html: string): Promise<Uint8Array> {
  const renderer = ctx.config.SLIDE_RENDERER_URL;
  if (!renderer) throw new HttpError(503, 'this hub has no renderer to print a PDF with: make a Word file, .docx, in its place, or ask an admin to turn the renderer on');
  const res = await ctx.fetch(`${renderer}/print?first=1`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ html, path: 'page.html', files: {} }), signal: AbortSignal.timeout(PRINT_MS) }).catch((err: unknown) => {
    throw new HttpError(503, `the PDF could not be printed: ${(err as Error).message}`);
  });
  if (!res.ok) throw new HttpError(503, `the PDF could not be printed: the renderer answered ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

/** A page of words as a Word file or a PDF; a diagram as a PDF of its pictures. */
async function pageFile(ctx: AppContext, p: Principal, s: Source, kind: 'word' | 'pdf'): Promise<Uint8Array> {
  const { narrowed: _, ...drawn } = await copyInputs(ctx, { document: s.at.doc, version: s.at.head, reader: p });
  const out = await ctx.render.run('pageCopy', { ...drawn, ...(s.page !== undefined ? { page: s.page } : {}), hub: ctx.config.PUBLIC_URL, as: kind === 'word' ? 'word' : 'html' });
  if ('word' in out) return out.word;
  if ('html' in out) return printed(ctx, out.html);
  if (kind === 'pdf' && s.page === undefined && s.at.doc.form !== 'deck') {
    const { bytes } = await produced(ctx, p, s, 'pdf');
    if (bytes) return bytes;
  }
  throw badRequest(s.at.doc.form === 'deck' ? `${s.from.address} is a deck: name the file .pptx to save it as PowerPoint` : `${s.from.address} holds no page of words to make a ${kind === 'word' ? 'Word file' : 'PDF'} of`);
}

const MADE: Readonly<Record<'word' | 'powerpoint' | 'pdf', string>> = { word: 'Made from a page', pdf: 'Made from a page', powerpoint: 'Made from a deck' };

/** A new file's bytes and what they were made of: Word or Excel from its text, and a PowerPoint file, a Word file, or a PDF from the deck or page its text names. */
async function newBytes(ctx: AppContext, p: Principal, kind: NewKind, text: string): Promise<{ readonly bytes: Uint8Array; readonly source?: Source }> {
  // A new file's text ends where its words end: a last line break makes no empty paragraph or row.
  text = text.replace(/\s+$/, '');
  const named = kind === 'excel' ? undefined : addressIn(text);
  if (named) {
    const source = await sourceOf(ctx, p, named, kind === 'powerpoint' ? 'a PowerPoint copy' : 'a copy');
    return { bytes: kind === 'powerpoint' ? await deckPptx(ctx, p, source) : await pageFile(ctx, p, source, kind as 'word' | 'pdf'), source };
  }
  try {
    if (kind === 'word') return { bytes: text.trim() ? writeWord(blankWord(), text) : blankWord() };
    if (kind === 'excel') {
      const sheets = sheetsIn(text);
      return { bytes: text.trim() ? writeExcel(blankExcel(sheets), text) : blankExcel() };
    }
  } catch (err) {
    if (err instanceof OfficeError) throw badRequest(err.message);
    throw err;
  }
  throw badRequest(kind === 'pdf' ? 'a PDF is made of a page here: write the page address, workspace/document, as its text' : 'a PowerPoint file is made of a Vantage deck: write the deck address, workspace/document, as its text');
}

/** A new file in the person's store: an empty Word or Excel file, one made of its text, or one made from the page or deck its text names. */
export async function saveNew(ctx: AppContext, p: Principal, name: string, text: string): Promise<FileRow> {
  const { kind } = newName(name);
  const { bytes, source } = await newBytes(ctx, p, kind, text);
  const how: Making = { share: kind === 'powerpoint', ...(source && kind !== 'excel' ? { from: source.from, what: MADE[kind] } : {}) };
  const file = await makeFile(ctx, p, name, bytes, how);
  if (source) await keepCopy(ctx.db, p, { documentId: source.from.id, version: source.at.head.id, file });
  return file;
}

/** A new file a person asks for from a page: `from` names the page or deck it is made from. */
export async function newFile(ctx: AppContext, p: Principal, name: string, from: string | undefined): Promise<FileRow> {
  const { kind } = newName(name);
  if (from !== undefined && (kind === 'excel' || !addressIn(from))) throw new HttpError(400, kind === 'excel' ? 'from names the page or deck a file is made of; an Excel file starts empty' : `${from} names no page or deck: use workspace/document`);
  return saveNew(ctx, p, name, from ?? '');
}

/** A new file as the change it is. */
export function madeResult(ctx: AppContext, made: FileRow): ChangeResult {
  const shared = made.share ? `; anyone in your organization opens it at ${made.share}` : made.unshared ? `; ${made.unshared}` : '';
  return { address: made.address, status: 'created', version: made.version, link: fileLink(ctx, made.id), message: `created ${made.address}: ${made.name}${shared}` };
}

