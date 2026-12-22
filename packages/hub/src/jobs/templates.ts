/**
 * The job templates an admin picks from (VAN-3106): the catalog's
 * `agent_template` entries that run as a job, which the runtime writes.
 * The hub keeps no list of its own and asks the catalog as itself, since
 * an admin installs for others. A template's `runs` says how it runs
 * (workspace, personal, or live). Its `fits`, `settings`, and `work` say
 * where it may go, what each person picks, and what counts as work
 * (VAN-3112). A live template is no job: it names tools Sprout calls, and
 * its `covers` says whose (ORC-0067).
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
    fields: z.object({ version: z.number().nullish(), hosted: z.boolean().nullish(), owner: text, runs: text, model: text, tested: text, fits: text, settings: text, work: text, fence: text, covers: text, after: text }).loose().default({ version: null, owner: null, runs: null, model: null, tested: null, fits: null, settings: null, work: null, fence: null, covers: null, after: null }),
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
  readonly tested: string | null;
  /** The kinds of space it fits; none fits anywhere (VAN-3112). */
  readonly fits: readonly Fit[];
  /** The settings each person picks values for. */
  readonly options: readonly Option[];
  /** Whether it runs at each time its person picked, work or not; otherwise only when something changed. */
  readonly each: boolean;
  /** Where its runs may write: `own` is only its person's own space and their area (VAN-2024); null is wherever its person may. */
  readonly fence: Fence | null;
  /** The job of the same person this one starts after, at a time both picked by the same name (VAN-3217); none starts on the clock alone. */
  readonly after: string | null;
  /** A live template: whose tools it names. `personal` is one person's own things, switched on for the whole organization; `workspace` is a system a team uses, installed into a workspace (ORC-0067). Null for a job. */
  readonly covers: Covers | null;
  /** Whether the runtime's shared host runs it as a conversation, every tool it needs served there (ORC-0077 point 1). Its runtime says so in the catalog; a fire of one that does not is refused. */
  readonly hosted: boolean;
}

export const COVERS = ['personal', 'workspace'] as const;
export type Covers = (typeof COVERS)[number];

const coversOf = (runs: string | null, covers: string | null): Covers | null => (runs === 'live' ? (COVERS.find((c) => c === covers?.toLowerCase()) ?? null) : null);

/** The model a template names: its field, or the key of the model entry it relates to. */
function modelOf(e: z.output<typeof EntitySchema>): string | null {
  if (e.fields.model) return e.fields.model;
  const r = e.relations?.['model'];
  const ref = typeof r === 'string' ? r : Array.isArray(r) && typeof r[0] === 'string' ? r[0] : null;
  return ref ? ref.slice(ref.indexOf(':') + 1) : null;
}

/** The job templates in the catalog, or why the catalog did not answer; undefined when the hub reads no catalog. */
export async function jobTemplates(ctx: AppContext, p: Pick<Principal, 'orgId'>): Promise<{ templates: JobTemplate[]; error?: string } | undefined> {
  const setting = catalogAsk(ctx.config);
  if (!setting) return undefined;
  const log = ctx.log.child({ task: 'jobs.templates' });
  try {
    const listed = ListSchema.parse(await catalogCall(ctx, p.orgId, setting, 'GET', `/v1/entities?blueprint=${TEMPLATE_BLUEPRINT}&fields=version,hosted,owner,runs,model,tested,fits,settings,work,fence,covers,after&relations=model&limit=${ROWS}`)).entities;
    const templates = listed
      .filter((e) => (MODES as readonly string[]).includes(e.fields.runs ?? ''))
      // A live template that does not say whose tools it names is one the runtime would not load; the hub offers none.
      .filter((e) => e.fields.runs !== 'live' || coversOf(e.fields.runs, e.fields.covers) !== null)
      .map((e): JobTemplate => ({ name: e.key, title: e.title?.trim() || e.key, mode: e.fields.runs as Mode, version: e.fields.version ?? null, owner: e.fields.owner, model: modelOf(e), tested: e.fields.tested, fits: fitsOf(e.fields.fits), options: optionsOf(e.fields.settings), each: e.fields.work?.toLowerCase() === 'each', fence: e.fields.fence?.toLowerCase() === OWN ? OWN : null, covers: coversOf(e.fields.runs, e.fields.covers), hosted: e.fields.hosted === true, after: e.fields.after?.trim() || null }))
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
