#!/usr/bin/env bun
/**
 * The counts reader (DEV-3004): reads a hub's newest census, as an admin's
 * personal token, and writes its shape: counts only, no name, no record.
 * The scenario script builds to it. With no `--out` it writes the shape the
 * speed bench builds to (~/.config/vantage/speed-shape.json).
 *
 *   VANTAGE_SOURCE_TOKEN=<admin token> bun scripts/scenario/counts.ts \
 *     --hub https://hub.example.com [--out shape.json]
 *
 * A hub that has not counted yet answers no census: an admin starts one
 * with `POST /api/v1/admin/load/census`, and it is ready in a minute.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { shapeOf, totals, type Census } from '../../packages/hub/src/scenario/shape.ts';

const args = process.argv.slice(2);
const opt = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const hub = opt('hub');
const token = process.env['VANTAGE_SOURCE_TOKEN'];
if (!hub || !token) {
  console.error('VANTAGE_SOURCE_TOKEN=<admin token> bun scripts/scenario/counts.ts --hub <url> [--out shape.json]');
  process.exit(2);
}
const res = await fetch(`${hub.replace(/\/$/, '')}/api/v1/admin/load?hours=1`, { headers: { authorization: `Bearer ${token}` } });
if (!res.ok) throw new Error(`the hub answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
const census = ((await res.json()) as { view: { census: Census | null } }).view.census;
if (!census) throw new Error('the hub has not counted yet: POST /api/v1/admin/load/census as an admin, then run this again');
const shape = shapeOf(census);
const text = JSON.stringify(shape, null, 1);
const out = opt('out') ?? join(homedir(), '.config', 'vantage', 'speed-shape.json');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${text}\n`);
const t = totals(shape);
console.error(`${out}: counted ${shape.counted}${shape.spreads ? ', with its spreads' : ', with no spreads yet'}: ${t.people} people, ${t.workspaces} workspaces, ${t.items} items, ${t.events} events, ${t.documents} documents, ${t.records} records, ${t.comments} comments`);
