/**
 * A new office file in a person's store (VAN-5028 point 8). A Word or
 * Excel file is made from its text form, written into an empty file; a
 * PowerPoint file is a Vantage deck saved as PowerPoint, since a deck is
 * how Vantage makes slides (VAN-5009). The file is saved to the store,
 * never kept here.
 */
import { PublicationSchema } from '@vantage/publish';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError, badRequest } from '../http.ts';
import { staysIn } from '../areas/area.ts';
import { hubProducer } from '../publishing/producer.ts';
import { parseAddress } from '../text/address.ts';
import { requireDocumentAt } from '../text/things.ts';
import { blankExcel, blankWord } from '../../../office/src/blank.ts';
import { writeWord } from '../../../office/src/docx.ts';
import { writeExcel } from '../../../office/src/xlsx.ts';
import { OfficeError } from '../../../office/src/ooxml.ts';
import type { ChangeResult } from '../text/change.ts';
import { fileLink } from './files.ts';
import { makeFile, newName, type FileRow, type OfficeKind } from './store.ts';

/** The sheets a workbook's text names, in order. */
const sheetsIn = (text: string): string[] => text.split('\n').flatMap((l) => (l.startsWith('## ') ? [l.slice(3)] : []));

/** A deck in the hub as PowerPoint, drawn as its reader may see it. */
export async function deckPptx(ctx: AppContext, p: Principal, from: string): Promise<Uint8Array> {
  const a = parseAddress(from.trim());
  if (a.kind !== 'document') throw badRequest(`${from} names no document: a PowerPoint file is made of a deck at workspace/document`);
  const at = await requireDocumentAt(ctx, p, a, 'viewer');
  staysIn(at.ws, 'a PowerPoint copy');
  const publication = PublicationSchema.parse({ id: `file-${at.doc.id}`, document: at.doc.id, formats: ['pptx'], target: 'download', config: {} });
  const stamp = { title: at.doc.name, version: at.head.id, publishedAt: new Date().toISOString() };
  const warnings: string[] = [];
  const made = await hubProducer(ctx, { document: at.doc, version: at.head, stamp, reader: p, onWarning: (m) => warnings.push(m) })({ publication, stamp });
  const deck = made.find((f) => f.kind === 'pptx');
  if (!deck) throw badRequest(`${from} has no deck to make a PowerPoint file of${warnings.length ? `: ${warnings[0]}` : ''}`);
  return deck.bytes;
}

/** A new file's bytes: Word or Excel from its text, PowerPoint from the deck its text names. */
export async function newBytes(ctx: AppContext, p: Principal, kind: OfficeKind, text: string): Promise<Uint8Array> {
  // A new file's text ends where its words end: a last line break makes no empty paragraph or row.
  text = text.replace(/\s+$/, '');
  try {
    if (kind === 'word') return text.trim() ? writeWord(blankWord(), text) : blankWord();
    if (kind === 'excel') {
      const sheets = sheetsIn(text);
      return text.trim() ? writeExcel(blankExcel(sheets), text) : blankExcel();
    }
  } catch (err) {
    if (err instanceof OfficeError) throw badRequest(err.message);
    throw err;
  }
  if (!text.trim()) throw badRequest('a PowerPoint file is made of a Vantage deck: write the deck address, workspace/document, as its text');
  return deckPptx(ctx, p, text);
}

/** A new file at the top of the person's store: an empty Word or Excel file, or a deck as PowerPoint. */
export async function newFile(ctx: AppContext, p: Principal, name: string, from: string | undefined): Promise<FileRow> {
  const n = newName(name);
  if (n.kind !== 'powerpoint' && from) throw new HttpError(400, 'from names the deck a PowerPoint file is made of; a Word or Excel file starts empty');
  return makeFile(ctx, p, n.name, await newBytes(ctx, p, n.kind, from ?? ''), n.kind === 'powerpoint');
}

/** A write to `files/new/<name>`: the new file, made and saved, answered as created at the address its store gave it. */
export async function writeNewFile(ctx: AppContext, p: Principal, name: string, text: string): Promise<ChangeResult> {
  const n = newName(name);
  return madeResult(ctx, await makeFile(ctx, p, n.name, await newBytes(ctx, p, n.kind, text), n.kind === 'powerpoint'));
}

/** A new file as the change it is. */
export function madeResult(ctx: AppContext, made: FileRow): ChangeResult {
  const shared = made.share ? `; anyone in your organization opens it at ${made.share}` : made.unshared ? `; ${made.unshared}` : '';
  return { address: made.address, status: 'created', version: made.version, link: fileLink(ctx, made.id), message: `created ${made.address}: ${made.name}${shared}` };
}
