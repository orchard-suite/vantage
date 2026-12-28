/**
 * Every row a live card's call answered (ORC-0085), kept with its
 * conversation as the call's `tool.progress` event, made into one Excel
 * file: one call's rows, or several calls' in one workbook, a sheet each,
 * each sheet the columns' names over the rows. The file goes to the
 * person's browser, or into their own files (VAN-5028); it never passes
 * through the model (VAN-0002).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { HttpError } from '../http.ts';
import type { FileRow } from '../files/file-model.ts';
import { makeFile } from '../files/store.ts';
import { blankExcel } from '../../../office/src/blank.ts';
import { words, writeExcel } from '../../../office/src/xlsx.ts';
import type { ToolCard, ToolCell, ToolResult } from './tool-card-contract.ts';

/** The most calls one file holds. */
export const ROWS_CALLS = 50;

/** One call's rows, with what its card says of it. */
export interface CallRows {
  readonly call: string;
  readonly card?: ToolCard;
  readonly result: ToolResult;
}

/** The rows each named call answered, in the order named; a call that kept none is left out. */
export async function callRows(db: Db, conversationId: string, calls: readonly string[]): Promise<CallRows[]> {
  const facts = await db.query<{ call: string; card: ToolCard | null; result: ToolResult | null }>(
    `select body->>'call' as call, body->'card' as card, body->'result' as result from sprout_events
      where conversation_id = $1 and body->>'kind' = 'tool.progress' and body->>'call' = any($2::text[]) and (body ? 'card' or body ? 'result') order by seq`,
    [conversationId, [...calls]],
  );
  return calls.flatMap((call) => {
    const result = facts.findLast((f) => f.call === call && f.result)?.result;
    const card = facts.find((f) => f.call === call && f.card)?.card;
    return result ? [{ call, ...(card ? { card } : {}), result }] : [];
  });
}

/** A column's letters, from 0: A, B, ..., Z, AA. */
function letters(at: number): string {
  let n = at + 1;
  let out = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** A plain number Excel keeps exact: no leading zero, at most 15 digits, so an id like 007 stays words. */
const PLAIN_NUMBER = /^-?(0|[1-9]\d{0,14})(\.\d{1,10})?$/;

/** One cell as its line in Excel's text form, or nothing for an empty cell. */
function cellLine(cell: ToolCell | undefined): string | undefined {
  if (cell === null || cell === undefined || cell === '') return undefined;
  if (typeof cell === 'number') return String(cell);
  if (typeof cell === 'boolean') return cell ? 'TRUE' : 'FALSE';
  return PLAIN_NUMBER.test(cell) ? cell : words(cell);
}

/** A sheet's name Excel takes: at most 31 characters, none of : \ / ? * [ ], and no other sheet's. */
function sheetName(wanted: string, taken: Set<string>): string {
  const base = wanted.replace(/[:\\/?*[\]\n\r]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^'+|'+$/g, '') || 'Rows';
  for (let n = 1; ; n += 1) {
    const tail = n === 1 ? '' : ` (${n})`;
    const name = `${base.slice(0, 31 - tail.length).trim()}${tail}`;
    if (!taken.has(name.toLowerCase())) {
      taken.add(name.toLowerCase());
      return name;
    }
  }
}

/** The workbook's text form: a sheet for each call, named for what it asked, the columns' names in its first row. */
export function rowsText(calls: readonly CallRows[]): { readonly text: string; readonly sheets: readonly string[] } {
  const taken = new Set<string>();
  const sheets: string[] = [];
  const lines: string[] = [];
  for (const [at, c] of calls.entries()) {
    const name = sheetName(c.card?.title ?? `${c.card?.label ?? 'Rows'} ${at + 1}`, taken);
    sheets.push(name);
    lines.push(`## ${name}`);
    c.result.columns.forEach((column, i) => lines.push(`${letters(i)}1: ${words(column)}`));
    c.result.rows.forEach((row, r) =>
      c.result.columns.forEach((_, i) => {
        const line = cellLine(row[i]);
        if (line !== undefined) lines.push(`${letters(i)}${r + 2}: ${line}`);
      }),
    );
  }
  return { text: lines.join('\n'), sheets };
}

/** The Excel file of the calls' rows, with its name: the one call's question, or the conversation's title. */
export function rowsWorkbook(calls: readonly CallRows[], title: string): { readonly name: string; readonly bytes: Uint8Array } {
  if (calls.length === 0) throw new HttpError(404, 'none of those calls kept rows on this conversation');
  const { text, sheets } = rowsText(calls);
  const named = (calls.length === 1 ? calls[0]!.card?.title : undefined) ?? title;
  // A name the person's store takes: none of / \ : * ? " < > | # %, no leading dot, short enough to read.
  const base = named.replace(/[\\/:*?"<>|#%\n\r]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 80).trim() || 'Rows';
  return { name: `${base}.xlsx`, bytes: writeExcel(blankExcel(sheets), text) };
}

/** Saves the file at the top of the person's own files, under the next free name: a name already there is never written over. */
export async function saveRows(ctx: AppContext, p: Principal, name: string, bytes: Uint8Array): Promise<FileRow> {
  const base = name.replace(/\.xlsx$/, '');
  for (let n = 1; ; n += 1) {
    try {
      return await makeFile(ctx, p, n === 1 ? name : `${base} (${n}).xlsx`, bytes);
    } catch (err) {
      if (!(err instanceof HttpError) || err.status !== 409 || n >= 20) throw err;
    }
  }
}
