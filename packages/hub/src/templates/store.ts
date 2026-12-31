/**
 * The agent templates the runtime runs, as it told the hub of them, and
 * the copy of each that serves people (ORC-2008). The runtime decides
 * which templates exist; the hub decides which version runs and who may
 * use it. A copy is a version with the mark the runtime keeps it by, so a
 * copy the hub names is always one the runtime can run.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { audit } from '../audit.ts';
import { can } from '../roles.ts';
import type { Db } from '../db/db.ts';
import { badRequest, conflict, forbidden, notFound } from '../http.ts';
import { homeOf, isProving } from '../proving/org.ts';
import { HeldSchema } from './shelf.ts';

const said = z.string().default('').transform((s) => s.trim());

/** What the runtime says of a template beside its version: what the hub shows, and what it installs and runs it by. */
export const FactsSchema = z.object({
  title: said,
  /** What it does, in a few plain words a person reads. */
  does: said,
  owner: said,
  /** The model it runs on; `strongest` is the one the estate names. */
  model: said,
  /** Whether this version's tests passed, or why not yet. */
  tested: said,
  /** Its agent's own identity at the company sign-in. */
  identity: said,
  /** How its jobs run (workspace, personal, or live); empty is a conversation. */
  runs: said,
  covers: said,
  /** Whether the shared host runs it as a conversation. */
  hosted: z.boolean().default(false),
  fits: said,
  settings: said,
  work: said,
  fence: said,
  after: said,
  repositories: said,
  /** What a run can touch, and the tools it holds, in the runtime's words. */
  reach: said,
  tools: said,
  /** Each shelf tool it holds, and at which level (ORC-1023); none from a runtime that tells no shelf. */
  holds: z.array(HeldSchema).max(200).default([]),
});
export type Facts = z.output<typeof FactsSchema>;

/** One copy of a template. */
export interface Copy {
  readonly version: number;
  readonly mark: string;
  /** Changes when what a run can touch does, so a new yes is asked only then. */
  readonly reaches: string;
  readonly facts: Facts;
}

export interface AgentTemplate {
  readonly name: string;
  readonly title: string;
  /** Whether the runtime runs it; one it set aside says why in `problem`. */
  readonly offered: boolean;
  readonly problem: string | null;
  /** The copy the runtime runs now; null for one it never could load. */
  readonly now: Copy | null;
  readonly toldAt: string;
  /** The copy that serves people; null while no admin approved one. */
  readonly approved: (Copy & { readonly by: string | null; readonly at: string }) | null;
}

interface Row {
  readonly name: string;
  readonly version: number | null;
  readonly mark: string | null;
  readonly reaches: string | null;
  readonly facts: unknown;
  readonly told_at: Date;
  readonly offered: boolean;
  readonly problem: string | null;
  readonly approved_version: number | null;
  readonly approved_mark: string | null;
  readonly approved_reaches: string | null;
  readonly approved_facts: unknown;
  readonly approved_by: string | null;
  readonly approved_at: Date | null;
}

function fromRow(r: Row): AgentTemplate {
  const now = r.version === null ? null : { version: r.version, mark: r.mark ?? '', reaches: r.reaches ?? '', facts: FactsSchema.parse(r.facts) };
  const approved = r.approved_version === null ? null : { version: r.approved_version, mark: r.approved_mark ?? '', reaches: r.approved_reaches ?? '', facts: FactsSchema.parse(r.approved_facts), by: r.approved_by, at: new Date(r.approved_at!).toISOString() };
  return { name: r.name, title: (now ?? approved)?.facts.title || r.name, offered: r.offered, problem: r.problem, now, toldAt: new Date(r.told_at).toISOString(), approved };
}

/** Every template the runtime told the organization of, by name. None at all means it has told of none yet. A proving space reads its home's. */
export async function agentTemplates(db: Db, orgId: string): Promise<AgentTemplate[]> {
  return (await db.query<Row>('select * from agent_templates where org_id = $1 order by name', [homeOf(orgId)])).map(fromRow);
}

/** Why the hub runs no agent yet: its runtime has not said which it has. */
export const NONE_TOLD = 'the runtime has not told this hub which agents it runs yet';

/** Whether two copies are the same one. */
export const sameCopy = (a: Copy, b: Copy): boolean => a.version === b.version && a.mark === b.mark && a.reaches === b.reaches;

/** A person's own tools: one switch for the organization, at one version, is their yes (ORC-0067), so nobody approves it a second time. */
export const bySwitch = (t: AgentTemplate): boolean => t.now?.facts.runs === 'live' && t.now.facts.covers === 'personal';

/** Whether a copy waits for an admin's yes: the runtime runs one that is not the copy approved. */
export const waits = (t: AgentTemplate): boolean => t.offered && t.now !== null && !bySwitch(t) && !(t.approved && sameCopy(t.approved, t.now));

/** Whether a copy's tests are still to pass: the approved copy serves until they do. */
export const untested = (c: Copy): boolean => /^(not yet run|failed)/i.test(c.facts.tested);

/** Who approves a version, says who may use an agent, and may use every one: whoever acts in the Jobs room. */
export const runsAgents = (p: Pick<Principal, 'system' | 'viewAs'>): boolean => can(p, 'jobs', 'act');

/** The copy a person's own conversation runs: the approved one, and for an admin the newest whose tests passed, so they can try a version before it serves anyone. */
export function copyFor(t: AgentTemplate, p: Pick<Principal, 'system' | 'viewAs'>): Copy | null {
  if (!t.offered) return null;
  return runsAgents(p) && t.now && !(t.approved && untested(t.now)) ? t.now : t.approved;
}

/** A copy as the runtime reads it back: which one runs, or why none does. */
export interface Served {
  readonly name: string;
  readonly version: number;
  readonly mark: string;
  readonly why?: string;
}

const refused = (name: string, why: string): Served => ({ name, version: 0, mark: '', why });

/** The copy of a template that runs, as the runtime reads it back; `p` is the person whose own conversation it is, and none for a job or an install. */
export function served(t: AgentTemplate | undefined, name: string, p?: Pick<Principal, 'system' | 'viewAs'>): Served {
  if (!t?.offered) return refused(name, t?.problem ? `${name} is set aside: ${t.problem}` : `the runtime runs no agent named ${name} now`);
  const copy = p ? copyFor(t, p) : t.approved;
  if (!copy) return refused(name, `${name} waits until an admin of the hub approves it`);
  // The runtime keeps a copy by its version and mark: one that reaches more under both cannot be told from the approved one, so neither runs.
  if (t.now && copy !== t.now && copy.version === t.now.version && copy.mark === t.now.mark && copy.reaches !== t.now.reaches) return refused(name, `${name} reaches more than the copy an admin approved, so it waits until one approves it again`);
  return { name, version: copy.version, mark: copy.mark };
}

/** The version of a person's own tools the organization switched on, as the runtime reads it back: the one it runs, or the copy of it the switch names, which it keeps. */
export function servedSwitch(t: AgentTemplate | undefined, name: string, version: number, copy?: Pick<Copy, 'version' | 'mark'>): Served {
  if (!t?.offered || !t.now) return served(t, name);
  if (t.now.version !== version && copy?.version === version) return { name, version, mark: copy.mark };
  return t.now.version === version ? { name, version, mark: t.now.mark } : refused(name, `version ${t.now.version} of ${name} waits until an admin of the hub turns it on`);
}

/** Approves the copy the runtime runs now. The write is the whole act, so two admins at once leave one approval. */
async function approveNow(ctx: AppContext, p: Principal, t: AgentTemplate): Promise<void> {
  const now = t.now!;
  await ctx.db.query('update agent_templates set approved_version = version, approved_mark = mark, approved_reaches = reaches, approved_facts = facts, approved_by = $3, approved_at = now() where org_id = $1 and name = $2 and version = $4 and mark = $5 and reaches = $6', [p.orgId, t.name, p.userId, now.version, now.mark, now.reaches]);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'agent.approve', surface: p.surface, target: `agent_template:${t.name}`, details: { version: now.version, was: t.approved?.version ?? null } });
}

export const ApproveSchema = z.object({ version: z.number().int().min(0), mark: z.string().min(1) }).strict();

/** Approves the version of a template an admin read. An agent never does: a new reach is a person's to allow. */
export async function approveTemplate(ctx: AppContext, p: Principal, name: string, read: z.output<typeof ApproveSchema>): Promise<AgentTemplate> {
  if (!runsAgents(p)) throw forbidden('only whoever acts in the Jobs room approves a version of an agent (ORC-2008)');
  if (p.agent) throw forbidden(`an agent never approves an agent's version; its person does, at ${ctx.config.PUBLIC_URL}/admin/sprout/agents`);
  const t = await templateNamed(ctx.db, p.orgId, name);
  if (bySwitch(t)) throw badRequest(`${t.title} is a person's own tools: its version is turned on at Admin, Sprout, Apps and tools`);
  if (!t.offered || !t.now) throw conflict(`the runtime does not run ${t.title} now, so there is no version of it to approve`);
  if (t.now.version !== read.version || t.now.mark !== read.mark) throw conflict(`the runtime runs version ${t.now.version} of ${t.title} now, not the copy you read; read it again, then approve it`);
  if (waits(t)) await approveNow(ctx, p, t);
  return templateNamed(ctx.db, p.orgId, name);
}

/**
 * Approves a template no version of which was ever approved, as part of
 * the act that puts it to use: an admin who gives, installs, or picks it
 * is not asked twice. An agent's act leaves it to wait for a person.
 */
export async function approveFirst(ctx: AppContext, p: Principal, name: string): Promise<void> {
  if (p.agent || isProving(p.orgId) || !runsAgents(p)) return;
  const t = (await agentTemplates(ctx.db, p.orgId)).find((x) => x.name === name);
  if (t && !t.approved && waits(t)) await approveNow(ctx, p, t);
}

/** One template by name; not found when the runtime never told of it. */
export async function templateNamed(db: Db, orgId: string, name: string): Promise<AgentTemplate> {
  const t = (await agentTemplates(db, orgId)).find((x) => x.name === name);
  if (!t) throw notFound(`agent ${name}`);
  return t;
}
