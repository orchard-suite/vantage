/**
 * The Agents tab of the Sprout room (ORC-2008), as a model the app draws:
 * each agent people talk to and who may use it, each version that waits
 * for an admin beside the one in use, the agents that run as jobs or as
 * tools and where those are turned on, and the ones the runtime set aside.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { sproutSettings } from '../sprout/settings.ts';
import { givenTo, type Given } from '../templates/access.ts';
import { agentTemplates, bySwitch, NONE_TOLD, runsAgents, untested, waits, type AgentTemplate, type Copy, type Facts } from '../templates/store.ts';
import { jobsHref } from './jobs.ts';
import { sproutHref } from './sprout-paths.ts';

export interface AgentsData {
  readonly templates: readonly AgentTemplate[];
  readonly given: ReadonlyMap<string, readonly Given[]>;
  /** The agent Sprout runs on, when an admin picked one. */
  readonly chat: string;
  readonly teams: readonly { readonly slug: string; readonly name: string }[];
  readonly people: readonly { readonly ref: string; readonly name: string }[];
  /** Whether the reader approves versions and says who may use an agent. */
  readonly acts: boolean;
}

export async function agentsData(ctx: AppContext, p: Principal): Promise<AgentsData> {
  const [templates, given, { hostTemplate }, teams, people] = await Promise.all([
    agentTemplates(ctx.db, p.orgId),
    givenTo(ctx.db, p.orgId),
    sproutSettings(ctx.db, p.orgId),
    ctx.db.query<{ slug: string; name: string }>('select slug, name from teams where org_id = $1 order by name', [p.orgId]),
    ctx.db.query<{ ref: string; name: string }>('select email as ref, coalesce(display_name, email) as name from users where org_id = $1 and disabled_at is null and pending_since is null and email is not null order by 2', [p.orgId]),
  ]);
  return { templates, given, chat: hostTemplate ?? '', teams, people, acts: runsAgents(p) };
}

/** One thing a version can touch: what the version in use has, where it differs, and what this one has. */
export interface ReachRow {
  readonly label: string;
  readonly now: string;
  readonly was?: string;
}

export interface WaitingAgent {
  readonly name: string;
  readonly title: string;
  readonly line: string;
  readonly reach: readonly ReachRow[];
  readonly approve?: { readonly label: string; readonly confirm: string; readonly version: number; readonly mark: string };
}

export interface AgentRow {
  readonly name: string;
  readonly title: string;
  readonly line: string;
  /** Sprout runs on it, so everyone has it and nobody gives it. */
  readonly everyones: boolean;
  readonly given: readonly Given[];
}

export interface OtherAgent {
  readonly name: string;
  readonly title: string;
  readonly line: string;
  /** Where it is turned on. */
  readonly href: string;
  readonly where: string;
}

export interface AgentsPage {
  readonly note?: string;
  readonly waiting: readonly WaitingAgent[];
  readonly agents: readonly AgentRow[];
  readonly others: readonly OtherAgent[];
  readonly aside: readonly { readonly name: string; readonly why: string }[];
  /** Who an agent may be given to; none for a reader who does not give it. */
  readonly give?: { readonly teams: readonly { readonly ref: string; readonly name: string }[]; readonly people: readonly { readonly ref: string; readonly name: string }[] };
}

const REACH: readonly (readonly [string, keyof Facts])[] = [['Tools', 'tools'], ['Sites', 'reach'], ['Repositories', 'repositories'], ['Limits', 'fence'], ['Signs in as', 'identity']];
const fact = (c: Copy, k: keyof Facts): string => String(c.facts[k]) || 'None';

export function reachOf(now: Copy, was: Copy | null): ReachRow[] {
  const rows = REACH.map(([label, k]) => ({ label, now: fact(now, k), ...(was && fact(was, k) !== fact(now, k) ? { was: fact(was, k) } : {}) }));
  const shown = rows.filter((r) => r.was !== undefined || r.now !== 'None');
  if (was && was.reaches !== now.reaches && !shown.some((r) => r.was !== undefined)) return [...shown, { label: 'Changed', now: 'What it is built from, which these lines do not name' }];
  return shown;
}

function waitingAgent(t: AgentTemplate, acts: boolean): WaitingAgent {
  const now = t.now!;
  const late = untested(now) ? ' Its tests have not passed yet.' : '';
  const line = t.approved ? `Version ${now.version} can touch something version ${t.approved.version} cannot. Version ${t.approved.version} keeps running until you say yes.` : `New, at version ${now.version}. Only an admin can use it until you say yes.`;
  return {
    name: t.name,
    title: t.title,
    line: `${t.approved && t.approved.reaches === now.reaches ? `Version ${now.version} can touch what version ${t.approved.version} can. It takes over by itself once its tests pass.` : line}${late}`,
    reach: reachOf(now, t.approved),
    ...(acts ? { approve: { label: `Approve version ${now.version}`, confirm: `Run version ${now.version} of ${t.title} for everyone who may use it?${late}`, version: now.version, mark: now.mark } } : {}),
  };
}

const inUse = (t: AgentTemplate): string => (t.approved ? `Version ${t.approved.version}${t.approved.by ? '' : ', taken by itself'}` : 'No version approved yet');

function agentRow(t: AgentTemplate, d: AgentsData): AgentRow {
  const facts = (t.now ?? t.approved)?.facts;
  return { name: t.name, title: t.title, line: [t.name === t.title ? '' : t.name, inUse(t), facts?.model ?? ''].filter(Boolean).join(' · '), everyones: t.name === d.chat, given: d.given.get(t.name) ?? [] };
}

function otherAgent(t: AgentTemplate): OtherAgent {
  const live = t.now!.facts.runs === 'live';
  const own = bySwitch(t);
  return {
    name: t.name,
    title: t.title,
    line: `${live ? (own ? "A person's own tools" : "A space's tools") : t.now!.facts.runs === 'personal' ? 'A job for one person' : 'A job for a space'} · ${own ? `Version ${t.now!.version}` : inUse(t)}`,
    href: live ? sproutHref('apps/all') : jobsHref('add'),
    where: live ? 'Turned on at Tools' : 'Installed at Jobs',
  };
}

export function agentsPage(d: AgentsData): AgentsPage {
  const offered = d.templates.filter((t) => t.offered && t.now);
  return {
    ...(d.templates.length ? {} : { note: `There is no agent to give yet: ${NONE_TOLD}.` }),
    waiting: offered.filter(waits).map((t) => waitingAgent(t, d.acts)),
    agents: offered.filter((t) => !t.now!.facts.runs).map((t) => agentRow(t, d)),
    others: offered.filter((t) => t.now!.facts.runs).map(otherAgent),
    aside: d.templates.filter((t) => !t.offered && t.problem).map((t) => ({ name: t.name, why: t.problem! })),
    ...(d.acts ? { give: { teams: d.teams.map((t) => ({ ref: `team:${t.slug}`, name: t.name })), people: d.people } } : {}),
  };
}
