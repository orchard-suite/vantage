/**
 * Every door Vantage has, read from the code that opens it: the API's
 * operations from the routes the hub serves, its pages, the agent tools,
 * the commands, and the worker's jobs. `orrery.yaml` lists each under
 * exactly one feature (ORC-1011), and `doors.test.ts` holds the two
 * together, so a feature's page in the guide always says where it is.
 *
 *   bun scripts/doors.ts     what the list lacks, and what it names that is gone
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { CORE, GROUPS, LAPTOP_CORE } from '../packages/mcp/src/catalog.ts';
import { createHubApp } from '../packages/hub/src/index.ts';
import { scratchContext } from '../packages/hub/src/scratch.ts';
import { DEFAULT_ATTEMPTS } from '../packages/hub/src/worker/jobs.ts';

export const KINDS = ['api', 'pages', 'tools', 'commands', 'jobs'] as const;
export type DoorKind = (typeof KINDS)[number];
export type Doors = Readonly<Record<DoorKind, ReadonlySet<string>>>;

const ROOT = join(import.meta.dir, '..');
/** Serving, not doing: the files and frame a page is drawn from, the ways other machines find the hub, its own pulse, and the page its makers read its parts on. */
const PLUMBING = /^(GET|HEAD|POST|ALL|OPTIONS) \/(assets\/|\.well-known\/|healthz$|readyz$|livez$|manifest\.webmanifest$|sw\.js$|favicon|robots\.txt$|metrics$|api\/telemetry$|api\/app\/frame$|kit$|[a-z0-9-]+\.(png|css|js)$)|\/thumb\.svg$/;

export async function codeDoors(): Promise<Doors> {
  const ctx = await scratchContext();
  const app = createHubApp(ctx);
  const api = new Set<string>();
  const pages = new Set<string>();
  for (const r of app.routes) {
    if (r.method === 'ALL' || r.method === 'OPTIONS' || r.method === 'HEAD') continue;
    const at = `${r.method} ${r.path}`;
    if (PLUMBING.test(at) || r.path.endsWith('*')) continue;
    if (r.method !== 'GET' || /(^|\/)api\/|^\/(oauth|mcp|text|tender)\b/.test(r.path)) api.add(at);
    else pages.add(r.path);
  }
  const help = readFileSync(join(ROOT, 'packages/cli/src/main.ts'), 'utf8');
  const commands = new Set([...help.matchAll(/^ {4}case '([a-z-]+)':/gm)].map((m) => `vantage ${m[1]!}`));
  return { api, pages, tools: new Set([...CORE, ...LAPTOP_CORE, 'vantage_tool', ...Object.values(GROUPS).flatMap((g) => g.tools)]), commands, jobs: new Set(Object.keys(DEFAULT_ATTEMPTS)) };
}

interface Listed { readonly features: readonly { readonly id: string; readonly surfaces?: Partial<Record<DoorKind, readonly string[]>> }[] }

/** Each door the list lacks, names twice, or names though the code has none. */
export function doorFaults(code: Doors, listed: Listed): string[] {
  const out: string[] = [];
  for (const kind of KINDS) {
    const at = new Map<string, string[]>();
    for (const f of listed.features) for (const d of f.surfaces?.[kind] ?? []) at.set(d, [...(at.get(d) ?? []), f.id]);
    for (const d of code[kind]) if (!at.has(d)) out.push(`${kind}: ${d} is in no feature`);
    for (const [d, ids] of at) {
      if (ids.length > 1) out.push(`${kind}: ${d} is in ${ids.join(' and ')}`);
      if (!code[kind].has(d) && !code[kind].has(d.split('?')[0]!)) out.push(`${kind}: ${d} (${ids[0]!}) is no longer in the code`);
    }
  }
  return out;
}

if (import.meta.main) {
  const listed = Bun.YAML.parse(readFileSync(join(ROOT, 'orrery.yaml'), 'utf8')) as Listed;
  const faults = doorFaults(await codeDoors(), listed);
  for (const f of faults) console.log(f);
  console.log(faults.length ? `${faults.length} to settle` : 'every door is in one feature');
  process.exit(faults.length ? 1 : 0);
}
