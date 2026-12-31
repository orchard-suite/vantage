/**
 * The jobs Vantage ships (ORC-0060 point 5, VAN-3216). Each job's folder
 * under `shipped/` holds its template's fields (`job.yaml`), its
 * instructions (`instructions.md`), and the rubric its runs are graded by
 * (`rubric.yaml`); `shipped/shelf/` holds the shelf tools the jobs name, at
 * the levels Vantage's own API has. The runtime reads them from the hub at
 * the hub's release and lays the estate's wiring on top: who the agent signs
 * in as, its model, its budget, and how each tool is served. The hub keeps a
 * job's trigger and rubric for itself and hands the runtime the rest.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse, stringify } from 'yaml';
import { z } from 'zod';

const DIR = join(import.meta.dir, 'shipped');
/** The folder the shelf tools live in, which is no job. */
const SHELF = 'shelf';

const CriterionSchema = z.object({ id: z.string().regex(/^[a-z][a-z0-9-]*$/), weight: z.number().positive(), met: z.string().min(10) }).strict();
const RubricSchema = z.object({ version: z.number().int().positive(), criteria: z.array(CriterionSchema).min(1) }).strict();
export type Rubric = z.infer<typeof RubricSchema>;

const JobSchema = z
  .object({
    name: z.string().regex(/^[a-z][a-z0-9-]*$/),
    version: z.number().int().positive(),
    does: z.string().min(10).max(80),
    asks: z.string().min(10).max(300),
    runs: z.enum(['workspace', 'personal']),
    trigger: z.record(z.string(), z.unknown()).refine((t) => typeof t['on'] === 'string', 'a trigger names what it is on'),
    tools: z.record(z.string(), z.string()),
    risks: z.object({ strangers: z.boolean(), private: z.boolean(), acts: z.boolean() }).strict(),
    judge: z.boolean().optional(),
  })
  .loose();

/** One shipped job. */
export interface ShippedJob {
  readonly name: string;
  readonly version: number;
  /** What it does, in the few words the Agents page says of its agent. */
  readonly does: string;
  /** The ways people ask for it, so a request that means it finds it (VAN-3155 point 20); nobody reads them. */
  readonly asks: string;
  readonly runs: 'workspace' | 'personal';
  /** What an install fires it on when its installer names nothing else. */
  readonly trigger: Readonly<Record<string, unknown>>;
  /** Whether its runs read a person's own things, so a grade of one quotes nothing (VAN-3216). */
  readonly private: boolean;
  /** Whether it grades other runs: its agent writes nothing but grades (VAN-3216), and it may run on another maker's model (GRF-4001 point 4). */
  readonly judge: boolean;
  /** Whether its runs change the items they are handed, so they are locked while one works (tracking/lock.ts). */
  readonly works: boolean;
  readonly instructions: string;
  readonly rubric: Rubric;
  /** The template as the runtime takes it: every field but the trigger, what it does, and how people ask for it, with its instructions. */
  readonly template: string;
}

/** One shelf tool Vantage ships: its id, and its text as the runtime takes it. */
export interface ShippedTool {
  readonly id: string;
  readonly text: string;
}

/**
 * How a job reaches a tool served over HTTP when it runs as a
 * conversation: the gate serves each shelf tool at the address its
 * variable names, with a token. A tool that calls the hub as the job's own
 * agent is served at the API's root, and one that acts as the person at
 * the hub's.
 */
function transport(tools: Readonly<Record<string, string>>): string {
  const lines = Object.keys(tools).map((id) => {
    const base = id === 'vantage' ? '"$VANTAGE_HUB_URL"' : '"$VANTAGE_HUB_URL/api/v1"';
    return `- The ${id} tool: send each call to ${base} followed by its path, with the header "Authorization: Bearer $VANTAGE_HUB_TOKEN".`;
  });
  return ['## Reaching your tools', '', 'Where you have no `graft tool` command, you run as a conversation, and each tool is served to you over HTTP:', '', ...lines, '', 'Send a JSON body with -H "Content-Type: application/json" --data.'].join('\n');
}

function readJob(name: string): ShippedJob {
  const dir = join(DIR, name);
  const fields = JobSchema.parse(parse(readFileSync(join(dir, 'job.yaml'), 'utf8')));
  if (fields.name !== name) throw new Error(`shipped job ${name}: its job.yaml names ${fields.name}`);
  const rubric = RubricSchema.parse(parse(readFileSync(join(dir, 'rubric.yaml'), 'utf8')));
  const instructions = readFileSync(join(dir, 'instructions.md'), 'utf8').trim();
  const { trigger, does, asks, ...rest } = fields;
  const template = stringify({ ...rest, instructions: `${instructions}\n\n${transport(fields.tools)}\n` }, { lineWidth: 0 });
  return { name, version: fields.version, does, asks, runs: fields.runs, trigger, private: fields.risks.private, judge: fields.judge === true, works: fields.tools['hub'] === 'plan' || fields.tools['hub'] === 'work', instructions, rubric, template };
}

let jobs: ReadonlyMap<string, ShippedJob> | undefined;
let shelf: readonly ShippedTool[] | undefined;

/** Every job Vantage ships, by name. */
export function shippedJobs(): ReadonlyMap<string, ShippedJob> {
  jobs ??= new Map(
    readdirSync(DIR, { withFileTypes: true })
      .filter((e) => e.isDirectory() && e.name !== SHELF)
      .map((e) => e.name)
      .sort()
      .map((name) => [name, readJob(name)] as const),
  );
  return jobs;
}

/** One shipped job, or undefined. */
export const shippedJob = (name: string): ShippedJob | undefined => shippedJobs().get(name);

/** The shelf tools Vantage ships. */
export function shippedShelf(): readonly ShippedTool[] {
  shelf ??= readdirSync(join(DIR, SHELF))
    .filter((f) => f.endsWith('.yaml'))
    .sort()
    .map((f) => ({ id: f.replace(/\.yaml$/, ''), text: readFileSync(join(DIR, SHELF, f), 'utf8') }));
  return shelf;
}

/** A job and its rubric as text, for `jobs/<name>`: what it does, then what its runs are graded by. */
export function shippedJobText(job: ShippedJob): string {
  const rubric = job.rubric.criteria.map((c) => `- **${c.id}** (weight ${c.weight}): ${c.met}`);
  return [job.instructions, '', `## Its rubric, version ${job.rubric.version}`, '', ...rubric, ''].join('\n');
}

/** The jobs as an outline, for `jobs`. */
export function shippedJobsOutline(): string {
  const lines = [...shippedJobs().values()].map((j) => `- jobs/${j.name}: version ${j.version}, ${j.runs}, on ${String(j.trigger['on'])}${j.private ? ', private' : ''}; rubric version ${j.rubric.version}`);
  return ['# The jobs Vantage ships', '', 'Read one as jobs/<name>: its instructions and its rubric.', '', ...lines, ''].join('\n');
}
