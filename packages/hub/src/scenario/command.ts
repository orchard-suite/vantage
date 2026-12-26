/**
 * The hub's `scenario` command (DEV-3004): fills a migrated, empty database
 * with the scenario's made-up data, so a new environment opens with the
 * same people, spaces, items, and documents as any other. dev runs it once
 * to build a project's template database, and clones the template for each
 * environment (dev.yaml). The worker of each environment draws what the
 * fill queued, into that environment's own file store.
 *
 *   vantage-hub scenario [--shape shape.json] [--scale n]
 */
import { readFileSync } from 'node:fs';
import type { Db } from '../db/db.ts';
import type { Logger } from '../log.ts';
import { fillScenario } from './fill.ts';
import { SMALL, totals, type Shape } from './shape.ts';

/** The shape and scale the command's arguments name: the small shape once, unless a census's shape file is given. */
export function scenarioArgs(argv: readonly string[]): { shape: Shape; scale: number } {
  const opt = (name: string): string | undefined => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const file = opt('shape');
  const scale = Number(opt('scale') ?? '1');
  if (!Number.isInteger(scale) || scale < 1) throw new Error(`--scale takes a whole number of 1 or more, not ${opt('scale')}`);
  return { shape: file ? (JSON.parse(readFileSync(file, 'utf8')) as Shape) : SMALL, scale };
}

/**
 * Fills the database, which must hold no item yet: a second fill would
 * write every person and space again beside the first. Answers what it
 * wrote, as a line for the command's output.
 */
export async function runScenario(db: Db, argv: readonly string[], log: Logger): Promise<string> {
  const { shape, scale } = scenarioArgs(argv);
  const held = Number((await db.query<{ n: string }>('select count(*)::text as n from item_rows'))[0]!.n);
  if (held) throw new Error(`scenario fills an empty hub, and this one holds ${held} items`);
  const t = totals(shape, scale);
  log.info('scenario.start', { counted: shape.counted, scale, people: t.people, workspaces: t.workspaces, items: t.items, events: t.events, documents: t.documents });
  const built = await fillScenario(db, shape, scale, { log: (line) => log.info('scenario.step', { line }) });
  const c = built.counts;
  return `scenario: ${built.people.length} people, ${built.workspaces.length} spaces, ${c.items} items, ${c.events} events, ${c.documents} documents, ${c.records} records, ${c.comments} comments in ${Math.round(built.seconds)} s; person-1 of ${built.lead.split('@')[1]} is the admin\n`;
}
