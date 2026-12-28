/**
 * An office file's words, read and written off the event loop (VAN-5028):
 * a workbook of many cells is a second of work, and no other person's page
 * waits behind it. A file that cannot be read is answered as a refusal,
 * since an error's kind does not cross between threads.
 */
import { powerPointText, unzipPowerPoint } from '@vantage/import';
import { unzipSync } from 'fflate';
import { wordText, writeWord } from '../../../office/src/docx.ts';
import { excelText, writeExcel } from '../../../office/src/xlsx.ts';
import { OfficeError } from '../../../office/src/ooxml.ts';

export type TextKind = 'word' | 'excel' | 'powerpoint';
export interface Refusal {
  readonly refused: string;
}
export interface OfficeTextInput {
  readonly kind: TextKind;
  readonly bytes: Uint8Array;
  /** A block of one sheet, `Sales!A1:H500`, when the workbook holds more than is read at once. */
  readonly block?: string;
}
export interface OfficeWriteInput {
  readonly kind: 'word' | 'excel';
  readonly bytes: Uint8Array;
  readonly text: string;
  /** Answer only the parts that changed: the file is large, and `bytes` holds only the parts with words. */
  readonly parts?: boolean;
}
export type OfficeTextOutput = { readonly text: string } | Refusal;
/** The file's new bytes, or each part that changed, null where one went; nothing at all when it already says that. */
export type OfficeWriteOutput = { readonly bytes: Uint8Array } | { readonly parts: Readonly<Record<string, Uint8Array | null>> } | { readonly same: true } | Refusal;

function orRefused<T>(work: () => T): T | Refusal {
  try {
    return work();
  } catch (err) {
    if (err instanceof OfficeError) return { refused: err.message };
    throw err;
  }
}

export const officeText = ({ kind, bytes, block }: OfficeTextInput): OfficeTextOutput =>
  orRefused(() => {
    if (kind !== 'powerpoint') return { text: kind === 'word' ? wordText(bytes).text : excelText(bytes, block).text };
    const parts = unzipPowerPoint(bytes, true);
    if (!parts) throw new OfficeError('it is not a PowerPoint file inside');
    return { text: powerPointText(parts) };
  });

const equal = (a: Uint8Array, b: Uint8Array | undefined): boolean => b !== undefined && Buffer.from(a.buffer, a.byteOffset, a.length).equals(Buffer.from(b.buffer, b.byteOffset, b.length));

export const officeWrite = ({ kind, bytes, text, parts }: OfficeWriteInput): OfficeWriteOutput =>
  orRefused(() => {
    const now = kind === 'word' ? writeWord(bytes, text) : writeExcel(bytes, text);
    if (equal(now, bytes)) return { same: true };
    if (!parts) return { bytes: now };
    const was = unzipSync(bytes);
    const is = unzipSync(now);
    const changed: Record<string, Uint8Array | null> = {};
    for (const [path, b] of Object.entries(is)) if (!equal(b, was[path])) changed[path] = b;
    for (const path of Object.keys(was)) if (!(path in is)) changed[path] = null;
    return { parts: changed };
  });
