#!/usr/bin/env bun
/**
 * The hub's scenario script (DEV-3004): fills a hub's database with made-up
 * data at the size a shape gives, times a scale, in bulk, straight into
 * Postgres. The shape comes from the counts reader (counts.ts), or is a
 * small one that gives every page something to show.
 *
 * Into the database of a hub that runs, empty or with person-1 as its
 * admin; the hub draws the documents as they land:
 *
 *   bun scripts/scenario/scenario.ts --database-url postgres://... [--shape shape.json] [--scale 10] [--out built.json]
 *
 * Into a database of its own on a server, starting a hub on it the way it
 * is deployed (migrate, then the web and the worker) and stopping it once
 * every document is drawn; the database is made when it is missing and
 * kept:
 *
 *   bun scripts/scenario/scenario.ts --server postgres://... --database vantage_template [--shape ...] [--scale ...]
 *
 * Writes what it made (the hub's keys and the made-up names, never a
 * count of the source beyond the shape) to --out.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { connectPostgres } from '../../packages/hub/src/db/postgres.ts';
import { silentLogger } from '../../packages/hub/src/log.ts';
import { startHub } from '../bench/hub-process.ts';
import { FILL_POOL, fillScenario, settled } from '../../packages/hub/src/scenario/fill.ts';
import { SMALL, totals, type Shape } from '../../packages/hub/src/scenario/shape.ts';

const args = process.argv.slice(2);
const opt = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const log = (line: string): void => console.error(`${new Date().toISOString().slice(11, 19)} ${line}`);
const shapeFile = opt('shape');
const shape = shapeFile ? (JSON.parse(readFileSync(shapeFile, 'utf8')) as Shape) : SMALL;
const scale = Number(opt('scale') ?? '1');
const t = totals(shape, scale);
log(`scenario: filling ${t.people} people, ${t.workspaces} workspaces, ${t.items} items, ${t.events} events, ${t.documents} documents, ${t.records} records, ${t.comments} comments`);

const databaseUrl = opt('database-url');
const server = opt('server');
if (!databaseUrl && !server) {
  console.error('scenario.ts --database-url <postgres url> | --server <postgres url> --database <name>; see the top of the file');
  process.exit(2);
}
const hub = databaseUrl ? null : await startHub(server!, { AUTH_MODE: 'proxy', LOG_LEVEL: 'warn' }, undefined, { database: opt('database') ?? 'vantage_template' });
const db = connectPostgres(databaseUrl ?? hub!.databaseUrl, silentLogger, { max: FILL_POOL });
try {
  const built = await fillScenario(db, shape, scale, { log });
  log(`scenario: filled ${built.counts.items} items, ${built.counts.events} events, ${built.counts.documents} documents, ${built.counts.records} records, ${built.counts.comments} comments in ${Math.round(built.seconds)} s`);
  if (hub) await settled(db, log);
  const out = opt('out');
  if (out) writeFileSync(out, JSON.stringify(built, null, 1));
} finally {
  await db.close();
  await hub?.stop();
}
