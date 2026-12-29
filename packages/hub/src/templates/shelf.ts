/**
 * The runtime's shelf as the hub shows it (ORC-1023 point 10): every tool
 * an agent can hold, its product, and its levels, in words a person reads.
 * The runtime declares each tool and alone keeps its address, scopes, and
 * credential; the schema here drops anything else it might say.
 */
import { z } from 'zod';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { homeOf } from '../proving/org.ts';

/** A runtime writes a tool's words for its agents too, how to call it after what it is: a person reads the first sentence, and the hub keeps no more. */
const firstSentence = z.string().default('').transform((s) => s.trim().replace(/\s+/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z])/)[0]!);
const name = z.string().trim().min(1).max(200);

const LevelSchema = z.object({
  name,
  description: firstSentence,
  /** Whether this level, with every one below it, changes something or sends something out. */
  changes: z.boolean().default(false),
  sends_out: z.boolean().default(false),
});

export const ShelfToolSchema = z.object({
  id: name,
  description: firstSentence,
  /** Whose access its calls use, in the runtime's word: person, machine, hub, public, or forge. */
  authority: z.string().default(''),
  /** The host of the product it calls as the person; empty for any other tool. */
  product: z.string().trim().max(300).default('').transform((s) => (/[/@\s]/.test(s) ? '' : s)),
  /** The gate cannot tell a read from a change among its calls, so its product decides what a level leaves alone. */
  product_decides: z.boolean().default(false),
  /** Lowest first; each holds the ones before it. */
  levels: z.array(LevelSchema).min(1).max(50),
});
export type ShelfTool = z.output<typeof ShelfToolSchema>;
/** A shelf tool as the runtime writes it. */
export type ShelfTold = z.input<typeof ShelfToolSchema>;
type Level = ShelfTool['levels'][number];

/** One shelf tool a template holds, by name and level. */
export const HeldSchema = z.object({
  tool: name,
  level: z.string().trim().default(''),
  /** Each of its acts waits for the person's Send. */
  waits: z.boolean().default(false),
});
export type Held = z.output<typeof HeldSchema>;

/** The shelf the runtime told the organization of; none until it tells one. A proving space reads its home's. */
export async function agentShelf(db: Db, orgId: string): Promise<ShelfTool[] | undefined> {
  const row = await maybe<{ tools: unknown }>(db, 'select tools from agent_shelf where org_id = $1', [homeOf(orgId)]);
  return row ? z.array(ShelfToolSchema).parse(row.tools) : undefined;
}

/** Keeps the shelf a list told, in place of the last; a list with none is from a runtime that tells no shelf. */
export async function keepShelf(tx: Db, orgId: string, shelf: readonly ShelfTool[] | undefined): Promise<void> {
  if (!shelf) {
    await tx.query('delete from agent_shelf where org_id = $1', [orgId]);
    return;
  }
  await tx.query(
    `insert into agent_shelf (org_id, tools) values ($1, $2::jsonb)
       on conflict (org_id) do update set tools = excluded.tools, told_at = now() where agent_shelf.tools <> excluded.tools`,
    [orgId, JSON.stringify(shelf)],
  );
}

/** The product a tool reaches, as a person names it. */
function productOf(t: ShelfTool): string {
  if (t.product) return t.product;
  return { public: 'The public web', forge: 'Code repositories', hub: 'This hub', machine: 'A shared system' }[t.authority] ?? 'Its product';
}

/** Whose access a tool's calls use. */
function accessOf(t: ShelfTool): string {
  return { person: "Acts with the person's own access", public: 'Signs in as nobody', forge: "Acts with the person's own access; a job, with its template's", hub: "Acts as its job's own agent", machine: 'Acts with a shared account made for this one thing' }[t.authority] ?? '';
}

/** What a level allows, in its own words, or in what it says it does. */
const does = (l: Level): string => l.description || (l.sends_out ? 'Makes changes, and sends things out.' : l.changes ? 'Makes changes.' : 'Only reads.');

/** The most a level lets a session do, as a person reads it: read, change things, or reach other people. */
export const mostOf = (l: Pick<Level, 'changes' | 'sends_out'>): 'read' | 'change' | 'reach' => (l.sends_out ? 'reach' : l.changes ? 'change' : 'read');

/** One tool of the shelf, as a page shows it. */
export interface ShelfRow {
  readonly tool: string;
  readonly product: string;
  readonly lines: readonly string[];
  readonly levels: readonly { readonly name: string; readonly does: string }[];
}

export const shelfRows = (shelf: readonly ShelfTool[]): ShelfRow[] =>
  [...shelf]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((t) => ({ tool: t.id, product: productOf(t), lines: [t.description, `${accessOf(t)}.`].filter((l) => l.length > 1), levels: t.levels.map((l) => ({ name: l.name, does: does(l) })) }));

/** One tool a template holds, as a page shows it: what it does at its level, and what it can never do. */
export interface HeldRow {
  readonly tool: string;
  readonly level: string;
  readonly product: string;
  readonly does: string;
  readonly nevers: readonly string[];
}

/** What a held tool can never do. Only what the gate or the product holds it to: a level's own word is no fence where the gate cannot tell a read from a change. */
function nevers(t: ShelfTool, at: number, waits: boolean): string[] {
  const level = t.levels[at]!;
  const above = t.levels.slice(at + 1).map((l) => l.name);
  const reads = !level.changes && !level.sends_out;
  const bound = {
    person: `Never does more than the person may do in ${productOf(t)}.`,
    forge: 'Never opens a repository its template or its runtime does not name.',
    hub: 'Never leaves the space its job is installed in.',
    machine: 'Never runs any action but the one it is set to run.',
    public: 'Never signs in anywhere.',
  }[t.authority];
  return [
    ...(t.product_decides ? [] : reads ? ['Never changes or sends anything.'] : above.length ? [`Never does what ${above.length === 1 ? 'the level' : 'the levels'} above ${above.length === 1 ? 'adds' : 'add'}: ${above.join(', ')}.`] : []),
    ...(waits ? ["Never acts before the person presses Send."] : []),
    ...(bound ? [bound] : []),
    ...(t.product_decides && above.length ? [`The gate cannot tell a read from a change here, so ${productOf(t)} decides what it may change.`] : []),
  ];
}

/** The tools a template holds, in words. One the shelf does not name keeps its name and level. */
export function heldRows(holds: readonly Held[], shelf: readonly ShelfTool[] | undefined): HeldRow[] {
  const by = new Map((shelf ?? []).map((t) => [t.id, t]));
  return holds.map((h) => {
    const t = by.get(h.tool);
    const at = t?.levels.findIndex((l) => l.name === h.level) ?? -1;
    if (!t || at < 0) return { tool: h.tool, level: h.level, product: '', does: shelf ? 'The shelf does not name it at this level now.' : 'The runtime has not told this hub its shelf yet.', nevers: [] };
    // A level holds every one below it, and says only what it adds.
    return { tool: h.tool, level: h.level, product: productOf(t), does: t.levels.slice(0, at + 1).map(does).join(' '), nevers: nevers(t, at, h.waits) };
  });
}
