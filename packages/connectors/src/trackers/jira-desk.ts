/**
 * What a Jira service desk holds that a plain project does not (VAN-3155
 * point 18), read for its mirror: each request's type, who it was filed
 * for, and who approves it, off the ticket itself; and with the project's
 * setup, its request types, its queues with their queries, and the time it
 * promises. Jira names those fields as each site likes, so they are found
 * by the kind of field each is, and only the ones a team adds itself (a
 * caller, a picker of approvers) by the words on them. A project that is no
 * service desk reads nothing here. It only reads.
 */
import { fetchJson, HttpError, type ConnectorContext } from '../connector.ts';
import { jiraHeaders, jiraSite, searchJql, type JiraIssue } from '../connectors/jira/client.ts';
import { pages, REFUSED, type UsesRead } from './jira-ask.ts';
import { personOf, siteFields } from './jira-fields.ts';
import type { JiraSource } from './jira.ts';
import type { SetupDesk, SetupTarget } from './setup.ts';
import type { Ticket, TicketPerson } from './ticket.ts';

/** The fields of a service desk, by their id on the site. */
export interface JiraDesk {
  readonly project: UsesRead['project'];
  readonly type: string | undefined;
  readonly approvals: string | undefined;
  /** People pickers the team names its approvers in. */
  readonly approvers: readonly string[];
  /** Where staff write whom they file for: a picked person, an address, or a name. */
  readonly caller: { readonly people: readonly string[]; readonly emails: readonly string[]; readonly names: readonly string[] };
  readonly targets: readonly { readonly id: string; readonly name: string }[];
}

const PLUGIN = 'com.atlassian.servicedesk';
const CALLER = "(?:caller|requested (?:by|for)|request(?:e|o)r|on behalf of|raised (?:by|for)|customer|end user|affected user)(?:'s)?";
const CALLER_NAME = new RegExp(`^(?:${CALLER}(?: (?:full )?name)?|contact(?:'s)? (?:full )?name)$`, 'i');
const CALLER_EMAIL = new RegExp(`^(?:${CALLER}|contact(?:'s)?) e-?mail(?: address)?$`, 'i');
const APPROVERS = /^approvers?$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The project's service desk; undefined for a project that is none, and for one Jira will not say of. */
export async function jiraDesk(given: ConnectorContext<JiraSource>): Promise<JiraDesk | undefined> {
  const ctx = jiraSite(given);
  const base = ctx.config.url.replace(/\/$/, '');
  const headers = await jiraHeaders(ctx, ctx.config);
  let p: { readonly id: string; readonly key: string; readonly name: string; readonly projectTypeKey?: string };
  try {
    p = await fetchJson(ctx, `${base}/rest/api/3/project/${encodeURIComponent(ctx.config.project)}`, { headers, expected: REFUSED });
  } catch (err) {
    if (!(err instanceof HttpError) || !REFUSED.includes(err.status)) throw err;
    ctx.log.warn('jira project type not read', { project: ctx.config.project, status: err.status });
    return undefined;
  }
  if (p.projectTypeKey !== 'service_desk') return undefined;
  const site = await siteFields(ctx, base, headers);
  const made = (key: string): { id: string; name: string }[] => site.filter((f) => f.schema?.custom === `${PLUGIN}${key}`).map((f) => ({ id: f.id, name: f.name }));
  const own = site.filter((f) => f.custom === true && !f.schema?.custom?.startsWith(PLUGIN));
  const people = own.filter((f) => f.schema?.type === 'user' || f.schema?.items === 'user');
  const words = own.filter((f) => f.schema?.type === 'string');
  const ids = (list: readonly { readonly id: string; readonly name: string }[], is: RegExp): string[] => list.filter((f) => is.test(f.name.trim())).map((f) => f.id);
  return {
    project: { id: String(p.id), key: p.key, name: p.name },
    type: made(':vp-origin')[0]?.id,
    approvals: made('.approvals-plugin:sd-approvals')[0]?.id,
    approvers: ids(people, APPROVERS),
    caller: { people: ids(people, CALLER_NAME), emails: ids(words, CALLER_EMAIL), names: ids(words, CALLER_NAME) },
    targets: made(':sd-sla-field'),
  };
}

/** Every field of a ticket the desk's own facts are read from. */
export const deskFields = (d: JiraDesk): string[] => [...(d.type ? [d.type] : []), ...(d.approvals ? [d.approvals] : []), ...d.approvers, ...d.caller.people, ...d.caller.emails, ...d.caller.names];

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === null || v === undefined ? [] : [v]);
const word = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** Whom the request is for, where staff wrote it: a picked person first, else an address, with the name beside it. */
function callerOf(d: JiraDesk, f: JiraIssue['fields']): TicketPerson | undefined {
  for (const id of d.caller.people) {
    const who = list(f[id]).map(personOf).find((x) => x !== undefined);
    if (who) return who;
  }
  const names = d.caller.names.flatMap((id) => word(f[id]) ?? []);
  const email = [...d.caller.emails.flatMap((id) => word(f[id]) ?? []), ...names].find((x) => EMAIL.test(x));
  const name = names.find((x) => !EMAIL.test(x));
  return email || name ? { ...(email ? { email } : {}), ...(name ? { name } : {}) } : undefined;
}

interface JiraApproval {
  readonly finalDecision?: string;
  readonly approvers?: readonly { readonly approver?: unknown }[];
}

/** Who approves the request: whoever its open approval waits on, else its last one, else the people its team picked. */
function approversOf(d: JiraDesk, f: JiraIssue['fields']): TicketPerson[] {
  const asked = d.approvals ? (list(f[d.approvals]) as JiraApproval[]) : [];
  const at = asked.findLast((a) => a.finalDecision === 'pending') ?? asked.at(-1);
  const named = (at?.approvers ?? []).flatMap((a) => personOf(a.approver) ?? []);
  const all = named.length ? named : d.approvers.flatMap((id) => list(f[id]).flatMap((v) => personOf(v) ?? []));
  return [...new Map(all.map((p) => [p.login ?? p.email, p])).values()];
}

/** What the desk says of one ticket. */
export function deskOf(d: JiraDesk, f: JiraIssue['fields']): NonNullable<Ticket['desk']> {
  const type = d.type ? word((f[d.type] as { requestType?: { name?: unknown } } | null | undefined)?.requestType?.name) : undefined;
  const caller = callerOf(d, f);
  const approvers = approversOf(d, f);
  return { ...(type ? { type } : {}), ...(caller ? { caller } : {}), ...(approvers.length ? { approvers } : {}) };
}

/** The newest tickets whose clocks say what the desk promises: Jira lists its goals nowhere else. */
const CLOCKED = 100;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

interface JiraInstant {
  readonly epochMillis?: number;
}
interface JiraCycle {
  readonly startTime?: JiraInstant;
  readonly stopTime?: JiraInstant;
  readonly breachTime?: JiraInstant;
  readonly goalDuration?: { readonly millis?: number };
  readonly elapsedTime?: { readonly millis?: number };
}
interface JiraClock {
  readonly name?: string;
  readonly completedCycles?: readonly JiraCycle[];
  readonly ongoingCycle?: JiraCycle;
}

/** What a clock measures, by the words Jira's own templates and people use; one that times a step inside the work measures neither. */
function measured(name: string): SetupTarget['measures'] {
  if (/\b(after|approv\w*|review|triage|waiting)\b/i.test(name)) return undefined;
  if (/\b(respon[ds]\w*|reply|answer)\b/i.test(name)) return 'answer';
  return /\b(resol\w*|fix|close|complet\w*)\b/i.test(name) ? 'resolve' : undefined;
}

/** Whether a cycle shows its clock runs through the night: a day or more passed on it as on the wall. */
function aroundClock(c: JiraCycle): boolean {
  const from = c.startTime?.epochMillis;
  if (from === undefined) return false;
  const same = (to: number | undefined, clock: number | undefined): boolean => to !== undefined && clock !== undefined && clock >= DAY && Math.abs(to - from - clock) <= MINUTE;
  return same(c.breachTime?.epochMillis, c.goalDuration?.millis) || same(c.stopTime?.epochMillis, c.elapsedTime?.millis);
}

/** What the desk's clocks promise: the goal most tickets carry on each, and the others beside it. */
function targetsOf(d: JiraDesk, issues: readonly JiraIssue[]): SetupTarget[] {
  return d.targets.flatMap(({ id, name }) => {
    const cycles = issues.flatMap((i) => {
      const c = i.fields[id] as JiraClock | null | undefined;
      const all = [...(c?.completedCycles ?? []), ...(c?.ongoingCycle ? [c.ongoingCycle] : [])];
      // One ticket's cycles all carry its own goal.
      return all.length ? [all] : [];
    });
    const goals = new Map<number, number>();
    for (const all of cycles) {
      const ms = all.at(-1)?.goalDuration?.millis;
      if (ms) goals.set(Math.round(ms / MINUTE), (goals.get(Math.round(ms / MINUTE)) ?? 0) + 1);
    }
    const [most, ...others] = [...goals].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([minutes]) => minutes).filter((n) => n > 0);
    if (most === undefined) return [];
    const measures = measured(name);
    return [{ name: name.slice(0, 300), minutes: most, tickets: cycles.length, ...(others.length ? { others: others.slice(0, 20) } : {}), ...(measures ? { measures } : {}), ...(cycles.flat().some(aroundClock) ? { around: true as const } : {}) }];
  });
}

const DESK = { start: 'start', size: 'limit' } as const;
/** The reach that opens each part Jira refused. */
const REACH = 'Service Desk Team, on this project';

/** The desk's request types, queues, and promised times; a part Jira refused is named with the reach that opens it. `types` names each issue type by its id. */
export async function readDeskSetup(given: ConnectorContext<JiraSource>, d: JiraDesk, types: ReadonlyMap<string, string>): Promise<SetupDesk> {
  const ctx = jiraSite(given);
  const r: UsesRead = { ctx, base: ctx.config.url.replace(/\/$/, ''), headers: await jiraHeaders(ctx, ctx.config), project: d.project };
  const unread: NonNullable<SetupDesk['unread']> = [];
  const part = async <T>(name: (typeof unread)[number]['part'], read: () => Promise<T[]>): Promise<T[]> => {
    try {
      return await read();
    } catch (err) {
      if (ctx.signal.aborted) throw err;
      ctx.log.warn('jira desk part not read', { part: name, error: (err as Error).message.slice(0, 300) });
      unread.push({ part: name, why: err instanceof HttpError ? `Jira answered ${err.status} to the mirror's sign-in` : (err as Error).message.slice(0, 300), reach: REACH });
      return [];
    }
  };
  const at = `/rest/servicedeskapi/servicedesk/${encodeURIComponent(d.project.key)}`;
  const requests = await part('request types', async () => (await pages<{ readonly id: string; readonly name: string; readonly description?: string; readonly issueTypeId?: string }>(r, `${at}/requesttype`, DESK)).list);
  const queues = await part('queues', async () => (await pages<{ readonly id: string; readonly name: string; readonly jql?: string }>(r, `${at}/queue`, DESK)).list);
  const targets = await part('targets', async () => {
    if (!d.targets.length) return [];
    for await (const page of searchJql(ctx, r.base, r.headers, { jql: `project = "${d.project.key}" ORDER BY created DESC`, fields: d.targets.map((t) => t.id), pageSize: CLOCKED })) return targetsOf(d, page);
    return [];
  });
  return {
    types: requests.filter((x) => x.name.trim()).map((x) => {
      const about = x.description?.trim().slice(0, 1000);
      const of = types.get(String(x.issueTypeId));
      return { id: String(x.id), name: x.name.trim().slice(0, 300), ...(about ? { about } : {}), ...(of ? { of } : {}) };
    }),
    queues: queues.filter((x) => x.name.trim()).map((x) => ({ id: String(x.id), name: x.name.trim().slice(0, 300), ...(x.jql ? { query: x.jql.slice(0, 4000) } : {}) })),
    targets,
    ...(unread.length ? { unread } : {}),
  };
}
