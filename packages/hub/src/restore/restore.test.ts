import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { dumpParts } from './dump.ts';
import { listRestores, loadDump, recordRestore } from './restore.ts';
import { connectPostgres } from '../db/postgres.ts';
import { migrate } from '../db/migrate.ts';
import { silentLogger } from '../log.ts';

/** A dump shaped as `pg_dump` writes one: psql's guard lines, a function body, and COPY rows with escapes. */
const DUMP = [
  '--',
  '-- PostgreSQL database dump',
  '--',
  '',
  '\\restrict abc123',
  '',
  "SELECT pg_catalog.set_config('search_path', '', false);",
  'CREATE FUNCTION public.touch() RETURNS trigger',
  '    LANGUAGE plpgsql',
  '    AS $$',
  'begin',
  '  new.at := now();',
  '  return new;',
  'end;',
  '$$;',
  'CREATE TABLE public.notes (id text NOT NULL, body text, at timestamp with time zone);',
  'CREATE TABLE public.empty (id text);',
  '',
  'COPY public.notes (id, body, at) FROM stdin;',
  'a\tone line\t2026-01-01 00:00:00+00',
  'b\ttwo\\nlines\t\\N',
  'c\ta tab\\there\t2026-01-02 00:00:00+00',
  '\\.',
  '',
  'COPY public.empty (id) FROM stdin;',
  '\\.',
  '',
  'ALTER TABLE ONLY public.notes ADD CONSTRAINT notes_pkey PRIMARY KEY (id);',
  '',
  '\\unrestrict abc123',
  '',
].join('\n');

async function* linesOf(text: string): AsyncGenerator<string> {
  for (const line of text.split('\n')) yield line;
}

describe('a dump read as parts', () => {
  test('SQL runs between the COPY blocks, each block names its table and rows, and psql guard lines are skipped', async () => {
    const seen: string[] = [];
    for await (const part of dumpParts(linesOf(DUMP))) {
      if (part.kind === 'sql') {
        expect(part.text).not.toContain('\\restrict');
        seen.push(`sql ${part.text.includes('$$') ? 'with body' : 'plain'}`);
        continue;
      }
      const rows: string[] = [];
      for await (const r of part.rows) rows.push(r);
      seen.push(`${part.table} ${rows.length}`);
    }
    expect(seen).toEqual(['sql with body', 'public.notes 3', 'public.empty 0', 'sql plain']);
  });

  test('a dump that ends inside a table is refused', async () => {
    const cut = DUMP.slice(0, DUMP.indexOf('c\ta tab'));
    const read = async (): Promise<void> => {
      for await (const part of dumpParts(linesOf(cut))) if (part.kind === 'copy') for await (const _ of part.rows) void _;
    };
    await expect(read()).rejects.toThrow('ends inside the rows of public.notes');
  });

  test('a psql command a restore would not run is refused', async () => {
    const read = async (): Promise<void> => {
      for await (const _ of dumpParts(linesOf('\\! rm -rf /\n'))) void _;
    };
    await expect(read()).rejects.toThrow('psql command');
  });
});

const url = process.env['VANTAGE_TEST_DATABASE_URL'];

describe.if(Boolean(url))('a restore into Postgres', () => {
  const admin = url ? connectPostgres(url, silentLogger, { max: 1 }) : undefined;
  const made: string[] = [];
  const fresh = async (): Promise<string> => {
    const name = `vantage_restore_${Date.now().toString(36)}_${made.length}`;
    await admin!.exec(`create database ${name}`);
    made.push(name);
    return Object.assign(new URL(url!), { pathname: `/${name}` }).toString();
  };
  afterAll(async () => {
    for (const name of made) await admin!.exec(`drop database if exists ${name} with (force)`);
    await admin?.close();
  });
  const dir = mkdtempSync(join(tmpdir(), 'vantage-restore-'));
  const file = join(dir, 'vantage-20260101-000000.sql.gz');
  writeFileSync(file, gzipSync(DUMP));

  test('loads the dump, counts every table as the dump does, and records the restore in the hub it restored', async () => {
    const target = await fresh();
    const loaded = await loadDump(target, file, silentLogger);
    expect([...loaded.counts]).toEqual([
      ['public.notes', 3],
      ['public.empty', 0],
    ]);
    expect(loaded.mismatches).toEqual([]);
    const db = connectPostgres(target, silentLogger, { max: 1 });
    expect((await db.query<{ body: string }>("select body from public.notes where id = 'b'"))[0]!.body).toBe('two\nlines');
    const out = await migrate(db, silentLogger);
    const r = await recordRestore(db, loaded, out.applied, silentLogger);
    expect(r).toMatchObject({ source: 'vantage-20260101-000000.sql.gz', tables: 2, rows: 3, matched: true });
    expect(await listRestores(db)).toMatchObject({ total: 1, matched: 1, restores: [{ id: r.id, rows: 3 }] });
    await db.close();
  });

  test('refuses a database that already holds tables', async () => {
    const target = await fresh();
    const db = connectPostgres(target, silentLogger, { max: 1 });
    await db.exec('create table public.in_use (id text)');
    await db.close();
    await expect(loadDump(target, file, silentLogger)).rejects.toThrow('already holds 1 tables');
  });
});
