/**
 * The job templates an admin picks from (VAN-3106): the catalog's
 * `agent_template` entries that run as a job, which the runtime writes.
 * The hub keeps no list of its own and asks the catalog as itself, since
 * an admin installs for others. A template's `runs` says how it runs
 * (workspace or personal); its `tools` say whether one acts as a person,
 * which is when turning the job on sends that person through the
 * runtime's consent pass. Its `fits`, `settings`, and `work` say where it
 * may go, what each person picks, and what counts as work (VAN-3112).
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { catalogCall } from '../catalog/ask.ts';
import { catalogAsk } from '../catalog/setting.ts';
import { TEMPLATE_BLUEPRINT } from '../catalog/templates.ts';
import { MODES, type Mode } from './install.ts';
import { fitsOf, optionsOf, type Fit, type Option } from './fit.ts';
import { OWN, type Fence } from './fence.ts';

/** The most templates one read takes; an estate keeps a handful. */
const ROWS = 200;

const text = z.string().nullish().transform((v) => v?.trim() || null);
const EntitySchema = z
  .object({
    key: z.string().min(1),
    title: z.string().nullish(),
    fields: z.object({ version: z.number().nullish(), owner: text, runs: text, model: text, tools: text, tested: text, fits: text, settings: text, work: text, fence: text }).loose().default({ version: null, owner: null, runs: null, model: null, tools: null, tested: null, fits: null, settings: null, work: null, fence: null }),
    relations: z.record(z.string(), z.unknown()).nullish(),
  })
  .loose();
const ListSchema = z.object({ entities: z.array(EntitySchema).default([]) }).loose();

/** One template that runs as a job. */
export interface JobTemplate {
  readonly name: string;
  readonly title: string;
  readonly mode: Mode;
  readonly version: number | null;
  readonly owner: string | null;
  /** Its default model, which an install's model overrides. */
  readonly model: string | null;
  /** Whether one of its tools acts as the person, so turning it on passes them through the runtime's consent. */
  readonly actsAsPerson: boolean;
  readonly tested: string | null;
  /** The kinds of space it fits; none fits anywhere (VAN-3112). */
  readonly fits: readonly Fit[];
  /** The settings each person picks values for. */
  readonly options: readonly Option[];
  /** Whether it runs at each time its person picked, work or not; otherwise only when something changed. */
  readonly each: boolean;
  /** Where its runs may write: `own` is only its person's own space and their area (VAN-2024); null is wherever its person may. */
  readonly fence: Fence | null;
}

/** Whether a template's tools line (`id: person; id2: machine, every act waits for a person`) names a tool that acts as the person. */
export function actsAsPerson(tools: string | null): boolean {
  return (tools ?? '').split(';').some((t) => /^\s*[^:]+:\s*person\b/.test(t));
}

/** The model a template names: its field, or the key of the model entry it relates to. */
function modelOf(e: z.output<typeof EntitySchema>): string | null {
  if (e.fields.model) return e.fields.model;
  const r = e.relations?.['model'];
  const ref = typeof r === 'string' ? r : Array.isArray(r) && typeof r[0] === 'string' ? r[0] : null;
  return ref ? ref.slice(ref.indexOf(':') + 1) : null;
}

/** The job templates in the catalog, or why the catalog did not answer; undefined when the hub reads no catalog. */
export async function jobTemplates(ctx: AppContext, p: Principal): Promise<{ templates: JobTemplate[]; error?: string } | undefined> {
  const setting = catalogAsk(ctx.config);
  if (!setting) return undefined;
  const log = ctx.log.child({ task: 'jobs.templates' });
  try {
    const listed = ListSchema.parse(await catalogCall(ctx, p, setting, 'GET', `/v1/entities?blueprint=${TEMPLATE_BLUEPRINT}&fields=version,owner,runs,model,tools,tested,fits,settings,work,fence&relations=model&limit=${ROWS}`)).entities;
    const templates = listed
      .filter((e) => (MODES as readonly string[]).includes(e.fields.runs ?? ''))
      .map((e): JobTemplate => ({ name: e.key, title: e.title?.trim() || e.key, mode: e.fields.runs as Mode, version: e.fields.version ?? null, owner: e.fields.owner, model: modelOf(e), actsAsPerson: actsAsPerson(e.fields.tools), tested: e.fields.tested, fits: fitsOf(e.fields.fits), options: optionsOf(e.fields.settings), each: e.fields.work?.toLowerCase() === 'each', fence: e.fields.fence?.toLowerCase() === OWN ? OWN : null }))
      .sort((a, b) => a.title.localeCompare(b.title));
    log.info('jobs.templates.read', { listed: listed.length, jobs: templates.length });
    return { templates };
  } catch (err) {
    const error = (err as Error).name === 'TimeoutError' ? 'the catalog did not answer in time' : (err as Error).message;
    log.warn('jobs.templates.failed', { error });
    return { templates: [], error };
  }
}

/** One job template by name, read again; undefined when the hub reads no catalog. */
export async function jobTemplate(ctx: AppContext, p: Principal, name: string): Promise<{ template?: JobTemplate; error?: string } | undefined> {
  const all = await jobTemplates(ctx, p);
  if (!all) return undefined;
  if (all.error) return { error: all.error };
  const template = all.templates.find((t) => t.name === name);
  return template ? { template } : {};
}
