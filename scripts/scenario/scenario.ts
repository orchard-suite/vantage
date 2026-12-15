#!/usr/bin/env bun
/**
 * The hub's scenario script (DEV-3004): builds made-up data through the
 * hub's own API at the size a shape gives, times a scale. The shape comes
 * from the counts reader (counts.ts), or is a small one that gives every
 * page something to show.
 *
 * Into a hub that runs, signing people in from the proxy's headers
 * (AUTH_MODE=proxy), empty or with person-1 as its admin:
 *
 *   bun scripts/scenario/scenario.ts --hub http://localhost:8080 [--shape shape.json] [--scale 10] [--out built.json]
 *
 * Into a database, starting a hub on it the way it is deployed (migrate,
 * then the web and the worker) and stopping it after; the database is
 * made when it is missing and kept:
 *
 *   bun scripts/scenario/scenario.ts --server postgres://... --database vantage_template [--shape ...] [--scale ...]
 *
 * Writes what it made (the hub's keys and the made-up names, never a
 * count of the source beyond the shape) to --out.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { startHub } from '../bench/hub-process.ts';
import { makeScenario } from './make.ts';
import { SMALL, totals, type Shape } from './shape.ts';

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
log(`scenario: building ${t.people} people, ${t.workspaces} workspaces, ${t.items} items, ${t.events} events, ${t.documents} documents, ${t.records} records, ${t.comments} comments`);

const hubUrl = opt('hub');
const server = opt('server');
if (!hubUrl && !server) {
  console.error('scenario.ts --hub <url> | --server <postgres url> --database <name>; see the top of the file');
  process.exit(2);
}
const hub = hubUrl ? null : await startHub(server!, { AUTH_MODE: 'proxy', LOG_LEVEL: 'warn' }, undefined, { webs: 4, database: opt('database') ?? 'vantage_template' });
try {
  const built = await makeScenario(hub ? hub.urls : hubUrl!, shape, scale, { log });
  log(`scenario: made ${built.counts.items} items, ${built.counts.events} events, ${built.counts.documents} documents, ${built.counts.records} records, ${built.counts.comments} comments in ${Math.round(built.seconds)} s; ${built.refused.length} writes refused`);
  for (const r of built.refused.slice(0, 10)) log(`  refused: ${r}`);
  const out = opt('out');
  if (out) writeFileSync(out, JSON.stringify(built, null, 1));
} finally {
  await hub?.stop();
}
