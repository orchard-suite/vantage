/**
 * Reads a plain `pg_dump` file, the hub's nightly backup, as the parts a
 * restore sends: runs of SQL, and each table's COPY block with its rows.
 * The rows counted here are what the restore must find in the database
 * once it has loaded them. psql's own lines (`\restrict`, `\unrestrict`)
 * guard a session that runs psql; a restore that sends the SQL itself
 * skips them, and refuses any other psql command it would not run.
 */
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';
import type { Readable } from 'node:stream';

export type DumpPart =
  | { readonly kind: 'sql'; readonly text: string }
  /** One table's rows: `statement` is the COPY line as the dump has it, each row one line of COPY text. */
  | { readonly kind: 'copy'; readonly table: string; readonly statement: string; readonly rows: AsyncIterable<string> };

const COPY = /^COPY (\S+) \(.*\) FROM stdin;$/;
const SKIPPED = /^\\(restrict|unrestrict)( |$)/;

/** The file's lines, unzipped when its name ends in .gz. */
export function dumpLines(path: string): AsyncIterable<string> {
  const file: Readable = createReadStream(path);
  return createInterface({ input: path.endsWith('.gz') ? file.pipe(createGunzip()) : file, crlfDelay: Infinity });
}

/**
 * The dump's parts in order. A COPY part's rows must be read to the end
 * before the next part is asked for; the parts share one pass over the file.
 */
export async function* dumpParts(lines: AsyncIterable<string>): AsyncGenerator<DumpPart> {
  const it = lines[Symbol.asyncIterator]();
  let sql: string[] = [];
  for (;;) {
    const next = await it.next();
    if (next.done) break;
    const line = next.value;
    const copy = COPY.exec(line);
    if (copy) {
      if (sql.some((l) => l.trim())) yield { kind: 'sql', text: sql.join('\n') };
      sql = [];
      let ended = false;
      const rows = async function* (): AsyncGenerator<string> {
        for (;;) {
          const r = await it.next();
          if (r.done) throw new Error(`the dump ends inside the rows of ${copy[1]}`);
          if (r.value === '\\.') break;
          yield r.value;
        }
        ended = true;
      };
      yield { kind: 'copy', table: copy[1]!, statement: line, rows: rows() };
      if (!ended) throw new Error(`the rows of ${copy[1]} were not read to the end`);
      continue;
    }
    if (SKIPPED.test(line)) continue;
    if (line.startsWith('\\')) throw new Error(`the dump holds a psql command a restore does not run: ${line.slice(0, 40)}`);
    sql.push(line);
  }
  if (sql.some((l) => l.trim())) yield { kind: 'sql', text: sql.join('\n') };
}
