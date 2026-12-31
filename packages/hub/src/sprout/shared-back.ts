/**
 * A conversation on the shared host as the runtime reads it back before it
 * opens a sandbox for it, and before each turn (ORC-0077 points 4 and 1):
 * its person, whether it still runs there, and what it may still spend: a
 * chat its person's allowance, an item's builder what agents may (purse.ts).
 * A fired job's conversation names its job, and spends its install's
 * budget, which the runtime holds its agent to in place of its person's
 * allowance. A person's own conversation also names the model it runs on,
 * where the hub picked one. Each names its stack of instructions, which
 * the runtime adds to its template's (ORC-0080).
 */
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { forbidden, notFound } from '../http.ts';
import { installRoom } from '../jobs/room.ts';
import { installById, type Acts, type Mode } from '../jobs/install.ts';
import type { FiredJob } from '../jobs/conversation.ts';
import { isRunner } from '../jobs/runner.ts';
import { overrides } from '../roles.ts';
import { personOf, SHARED_HOST } from './hosts.ts';
import { sproutPrincipal } from './principal.ts';
import { appLimits, type AppLimits } from './app-rules.ts';
import { WEB_APP } from './watch/act-name.ts';
import { checkOf } from './watch/check-run.ts';
import { templatesFor, type Trial } from './watch/trials.ts';
import { spaceOf } from './space.ts';
import { builderStack, jobStack, personStack, type Stack } from './stack.ts';
import { opensWith } from './stack-where.ts';
import { hostedRun } from './hosted-run.ts';
import { sproutKernel } from './instructions.ts';
import { sproutSettings, type WebSettings } from './settings.ts';
import { chiefOfStaff } from './skills/chief.ts';
import { conversationSkills, spaceSkills, type SpaceSkill } from './skills/session.ts';
import { pickModel } from './model-pick.ts';
import { runRoom } from './run-budget.ts';
import { purseOf } from './purse.ts';
import { servedBy } from '../proving/org.ts';
import { mayUse } from '../templates/access.ts';
import { agentTemplates, served, type Served } from '../templates/store.ts';

/** The job a conversation on the shared host is, as the runtime reads it back: its install, run, workspace, mode, how it acts, and who turned it on; with what the install may still spend. */
export interface SharedJob {
  readonly install: string;
  readonly run: string;
  readonly workspace: string;
  readonly mode: Mode;
  readonly acts: Acts;
  readonly by: string;
  readonly budget_usd: number;
}

/** The job a conversation runs, undefined for a person's own. */
export async function sharedJob(ctx: AppContext, orgId: string, run: string): Promise<SharedJob | undefined> {
  const f = await maybe<{ install_id: string; event: { data: FiredJob } }>(ctx.db, 'select install_id, event from job_fires where org_id = $1 and run = $2', [orgId, run]);
  const i = f ? await installById(ctx.db, orgId, f.install_id) : undefined;
  if (!f || !i) return undefined;
  const room = await installRoom(ctx, i);
  return { install: i.id, run, workspace: f.event.data.workspace, mode: i.mode, acts: i.acts, by: await personOf(ctx.db, i.onBy ?? i.installedBy), budget_usd: room.usd };
}

/** A conversation on the shared host as Graft reads it back before it opens a sandbox for it, and before each turn. */
export interface SharedBack {
  readonly id: string;
  /** Who it runs for, by sign-in address. */
  readonly person: string;
  /** Its person's name, for what they write there under their own name, such as a commit; none for a job, or a person the sign-in gave no name. */
  readonly person_name?: string;
  /** Whether it still runs on the shared host: its person has not deleted it, nor moved it. */
  readonly open: boolean;
  /** What it may still spend on the model (purse.ts), in US dollars, and no more than what is left of the budget its person gave the run; Graft holds the sandbox's agent to it at the gate. */
  readonly budget_usd: number;
  /** The fired job's run it is, with the install it runs for (ORC-0077 point 1); then budget_usd is what the install may still spend. */
  readonly job?: SharedJob;
  /** The copy of its agent template that runs, or why none does: the person may no longer use it, or no admin approved one (ORC-2008). Absent while the runtime has told the hub of no templates. */
  readonly template?: Served;
  /** The model it runs on; empty is its agent template's own. */
  readonly model: string;
  /** How hard its model thinks, where its person picked; none is the model's own. */
  readonly effort?: string;
  /** Whether its agent holds Sprout's own tools, which the hub serves at /sprout/shared/{id}/mcp: a person's own conversation does, a job's does not. */
  readonly sprout: boolean;
  /** Sprout's own instructions, with the chat that draws its words (instructions.ts); Graft adds them after its template's words, before the stack. None for a job, which no chat draws. */
  readonly chat?: string;
  /** The web as the estate turned it on for Sprout: Graft's gate fetches a page only while it is on, and only on a site the lists let through. None for a job, whose template says. */
  readonly web?: WebSettings;
  /** Each app an admin holds Sprout back in for its person, by its tool's name on the runtime's shelf, and the most it may do there: nothing, read, or change what stays the person's own (app-rules.ts). Graft narrows the session's tools to it. None for a job, whose install says. */
  readonly apps?: AppLimits;
  /** The skills its person's spaces write, at the versions it began with (VAN-5042 point 16); the runtime loads them beside what the person's packs hold. Absent with none, and for a job. */
  readonly skills?: readonly SpaceSkill[];
  /** The builder it is, by the name the estate's shed declares: its tools are that builder's. None for a chat, a job, or a build no builder is declared for. */
  readonly builder?: string;
  /** Its stack of instructions, as its session opens, with each part's layer, name, and version: its person's, or, for a builder and a job, their own, which hold none of a person's words. */
  readonly stack?: { readonly text: string; readonly version: string; readonly parts: readonly { readonly layer: string; readonly name: string; readonly version: string }[] };
}

/** The copy of a conversation's template that runs. A job runs what an admin installed; a person's own conversation asks again whether they may use it. */
async function templateBack(ctx: AppContext, orgId: string, name: string, person: Principal | undefined, trials: readonly Trial[] | undefined): Promise<Served | undefined> {
  const told = person ? await templatesFor(ctx.db, person, trials) : await agentTemplates(ctx.db, orgId);
  if (!told.length) return undefined;
  if (person && !(await mayUse(ctx.db, person))(name)) return { name, version: 0, mark: '', why: `${name} is not an agent its person may use now; an admin of the hub gives it` };
  return served(told.find((t) => t.name === name), name, person);
}

/** What Sprout is told of the apps it is held back in, so it says so when someone asks. */
function heldWords(apps: AppLimits): string {
  const lines = Object.entries(apps).map(([app, may]) => `- ${app}: ${may === 'none' ? 'off' : may === 'read' ? 'read only' : "read, and change only what stays the person's own"}`);
  return lines.length ? `\n\nAn admin here holds you back in these apps, whatever tools you see for them. When someone asks for more, say an admin turned it off, and do not look for a way around it:\n${lines.join('\n')}` : '';
}

/** What the conversation reads as its session opens: a job's stack, a builder's, or its person's, with the chief of staff's brief last in the day's own. */
async function stackOf(ctx: AppContext, r: { readonly org_id: string; readonly works: string | null; readonly builder: string | null; readonly persona: string | null }, o: { readonly id: string; readonly person: Principal | undefined; readonly job: { readonly workspace_id: string; readonly person: string | null } | undefined; readonly trials?: readonly Trial[] | undefined; readonly chief: string | undefined }): Promise<Stack | undefined> {
  if (!o.person) return o.job ? jobStack(ctx, r.org_id, o.job.workspace_id, o.job.person ?? undefined) : undefined;
  // The day's own is in no space: it is the chief of staff's of them all.
  const at = o.chief === undefined ? { workspaceId: (await spaceOf(ctx.db, o.id)) ?? undefined } : {};
  if (r.works === 'start') return builderStack(ctx, o.person, r.builder ?? undefined, at);
  return personStack(ctx, o.person, { ...at, persona: r.persona, chief: o.chief, ...(o.trials ? { trials: o.trials } : {}) });
}

/** What a person with no limit may spend in one go: Graft holds every sandbox to some budget. */
const UNLIMITED_USD = 1_000_000;

/** One conversation on the shared host, as the runtime reads it back; `opening` says its session opens with what this answers. Only the runtime's own agent or a Platform admin reads one: it names a person. */
export async function sharedBack(ctx: AppContext, p: Principal, id: string, opening = false): Promise<SharedBack> {
  if (!overrides(p) && !(await isRunner(ctx, p))) throw forbidden("only the runtime's own agent or a Platform admin reads a conversation on the shared host back");
  const r = await maybe<{ org_id: string; user_id: string; host: string | null; job_run: string | null; works: string | null; model: string; effort: string | null; template: string | null; persona: string | null; day: string | null; builder: string | null }>(ctx.db, `select org_id, user_id, host, job_run, works, model, effort, template, persona, day, builder from sprout_conversations where ${servedBy('org_id', '$1')} and id = $2`, [p.orgId, id]);
  if (!r) throw notFound(`conversation ${id}`);
  // One of the admins' own checks is asked as a person asks, by its author, under the trial it tries.
  const check = r.job_run ? await checkOf(ctx.db, r.org_id, r.job_run) : undefined;
  const job = r.job_run && !check ? await sharedJob(ctx, r.org_id, r.job_run) : undefined;
  const budget = job ? job.budget_usd : Math.min((await purseOf(ctx, ctx.db, { ...r, id })).usd, (await runRoom(ctx.db, id))?.left ?? Infinity);
  const usd = Number.isFinite(budget) ? budget : UNLIMITED_USD;
  const person = job ? undefined : await sproutPrincipal(ctx.db, r.user_id, id);
  const held = person ? await conversationSkills(ctx, person, id) : [];
  const chief = person && r.day !== null ? await chiefOfStaff(ctx, r.org_id, id, held) : undefined;
  const at = r.job_run && !check ? await maybe<{ workspace_id: string; person: string | null }>(ctx.db, 'select i.workspace_id, f.person from job_fires f join job_installs i on i.id = f.install_id where f.org_id = $1 and f.run = $2', [r.org_id, r.job_run]) : undefined;
  const stack = await stackOf(ctx, r, { id, person, job: at, trials: check?.trials, chief });
  if (opening && stack) await opensWith(ctx.db, r.org_id, hostedRun(id), stack.where);
  const skills = spaceSkills(held);
  const apps = person ? await appLimits(ctx.db, r.org_id, r.user_id) : {};
  const set = person ? (await sproutSettings(ctx.db, r.org_id)).web : undefined;
  const web = set && apps[WEB_APP] === 'none' ? { ...set, on: false } : set;
  const who = person ? await maybe<{ name: string; display_name: string | null; email: string | null; admin: boolean }>(ctx.db, "select coalesce(display_name, subject) as name, display_name, email, system_role = 'platform' as admin from users where id = $1", [r.user_id]) : undefined;
  const chat = person ? sproutKernel({ name: who?.name ?? 'a person', email: who?.email ?? undefined, admin: who?.admin ?? false, called: stack?.called, web: web?.on ?? false }) : undefined;
  // An admin's lock holds from the next session on, and a conversation that picked none takes its person's default as it is now.
  const model = person && !check ? (await pickModel(ctx, person, { pick: r.model, template: r.template ?? undefined })).model : r.model;
  const template = r.template ? await templateBack(ctx, r.org_id, r.template, person, check?.trials) : undefined;
  return {
    id,
    person: await personOf(ctx.db, r.user_id),
    ...(template ? { template } : {}),
    ...(who?.display_name ? { person_name: who.display_name } : {}),
    open: r.host === SHARED_HOST,
    budget_usd: usd,
    model,
    ...(r.effort && !job ? { effort: r.effort } : {}),
    sprout: person !== undefined,
    ...(r.works === 'start' && r.builder ? { builder: r.builder } : {}),
    ...(web ? { web } : {}),
    ...(job ? { job: { ...job, budget_usd: usd } } : {}),
    ...(Object.keys(apps).length ? { apps } : {}),
    ...(chat ? { chat: `${chat}${heldWords(apps)}` } : {}),
    ...(skills.length ? { skills } : {}),
    ...(stack?.text ? { stack: { text: stack.text, version: stack.version, parts: stack.parts.map(({ layer, name, version }) => ({ layer, name, version })) } } : {}),
  };
}
