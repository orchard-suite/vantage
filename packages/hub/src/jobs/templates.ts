/**
 * The job templates an admin picks from (VAN-3106): each template the
 * runtime told the hub of that runs as a job (ORC-2008), as the copy that
 * serves people says of itself. A template's `runs` says how it runs
 * (workspace, personal, or live). Its `fits`, `settings`, and `work` say
 * where it may go, what each person picks, and what counts as work
 * (VAN-3112). A live template is no job: it names tools Sprout calls, and
 * its `covers` says whose (ORC-0067).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { agentTemplates, bySwitch, type AgentTemplate } from '../templates/store.ts';
import { MODES, type Mode } from './install.ts';
import { fitsOf, optionsOf, type Fit, type Option } from './fit.ts';
import { OWN, type Fence } from './fence.ts';
import { shippedJob } from './shipped.ts';

/** One template that runs as a job. */
export interface JobTemplate {
  readonly name: string;
  readonly title: string;
  /** What it does, in a few plain words, as its runtime says it, or as Vantage does for a job it ships; null for one that says nothing. */
  readonly does: string | null;
  readonly mode: Mode;
  readonly version: number;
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
  /** Whether the runtime's shared host runs it as a conversation, every tool it needs served there (ORC-0077 point 1). Its runtime says so; a fire of one that does not is refused. */
  readonly hosted: boolean;
}

export const COVERS = ['personal', 'workspace'] as const;
export type Covers = (typeof COVERS)[number];

/** A template as a job, by the copy that serves: a person's own tools are switched on at the version the runtime runs, and one never approved shows what an install of it would approve. None for one a person talks to, or that does not say how it runs in words the hub knows. */
function jobOf(t: AgentTemplate): JobTemplate | undefined {
  const copy = bySwitch(t) ? t.now : (t.approved ?? t.now);
  const mode = MODES.find((m) => m === copy?.facts.runs);
  if (!t.offered || !copy || !mode) return undefined;
  const f = copy.facts;
  const covers = mode === 'live' ? (COVERS.find((c) => c === f.covers.toLowerCase()) ?? null) : null;
  // A live template that does not say whose tools it names is one the runtime would not load.
  if (mode === 'live' && !covers) return undefined;
  return { name: t.name, title: t.title, does: f.does || shippedJob(t.name)?.does || null, mode, version: copy.version, owner: f.owner || null, model: f.model || null, tested: f.tested || null, fits: fitsOf(f.fits || null), options: optionsOf(f.settings || null), each: f.work.toLowerCase() === 'each', fence: f.fence.toLowerCase() === OWN ? OWN : null, covers, hosted: f.hosted, after: f.after || null };
}

/** Every template that runs as a job. */
export async function jobTemplates(ctx: Pick<AppContext, 'db'>, p: Pick<Principal, 'orgId'>): Promise<JobTemplate[]> {
  return (await agentTemplates(ctx.db, p.orgId)).flatMap((t) => jobOf(t) ?? []).sort((a, b) => a.title.localeCompare(b.title));
}

/** One job template by name. */
export async function jobTemplate(ctx: Pick<AppContext, 'db'>, p: Pick<Principal, 'orgId'>, name: string): Promise<JobTemplate | undefined> {
  return (await jobTemplates(ctx, p)).find((t) => t.name === name);
}
