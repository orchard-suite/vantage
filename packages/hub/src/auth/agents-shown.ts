/**
 * Reads how pages draw the agents behind acts (agent-shown.ts): each by the
 * run it acted in, which knows its AI, its machine, and the job it is, else
 * by its sign-in alone. One statement for a whole page.
 */
import type { Db } from '../db/db.ts';
import { agentLabel } from './agents.ts';
import { agentSays, aiOf, jobName, placeText, SANDBOX, type AgentShown, type Ai } from './agent-shown.ts';
import { HOSTED_RUN } from './principal.ts';
import { personLabels } from './people.ts';
import { nameOf } from '../web/people.ts';

/** An act's agent: its sign-in, the run it acted in, and the person it acted for, each where the act says. */
export interface AgentRef {
  readonly agent?: string | null | undefined;
  readonly run?: string | null | undefined;
  readonly user?: string | null | undefined;
}

/** Answers how a page draws an act's agent; a ref that names none is an agent nobody can name. */
export type ShownOf = (ref: AgentRef) => AgentShown;

interface Known {
  readonly run: string;
  readonly agent: string;
  readonly user_id: string | null;
  readonly name: string | null;
  readonly host: string | null;
  readonly client: string | null;
  readonly ai: Ai | null;
  readonly machine: string | null;
  readonly app: string | null;
  readonly background: string | null;
  readonly template: string | null;
}

const NOBODY: AgentShown = { label: 'an agent' };
const keyOf = (r: AgentRef): string => `${r.run ?? ''}\n${r.agent ?? ''}`;

export async function agentsShown(db: Db, orgId: string, refs: readonly AgentRef[]): Promise<ShownOf> {
  const want = new Map(refs.flatMap((r) => (r.run || r.agent ? [[keyOf(r), r] as const] : [])));
  if (!want.size) return () => NOBODY;
  const asked = [...want.values()];
  // A run that was joined to a session as a piece is that session's (VAN-3167).
  const rows = await db.query<Known>(
    `select w.run, w.agent, coalesce(r.user_id, a.user_id) as user_id, a.name, a.host, a.client, r.ai, r.seat ->> 'machine' as machine, r.seat ->> 'app' as app, r.background, j.template
       from unnest($2::text[], $3::text[]) as w(run, agent)
       left join lateral (select x.* from runs x where x.org_id = $1 and x.id = coalesce((select rp.run from run_parts rp where rp.org_id = $1 and rp.part = w.run limit 1), w.run)) r on w.run <> ''
       left join agents a on a.id = coalesce(nullif(w.agent, ''), r.agent_id)
       left join job_installs j on j.org_id = $1 and r.background = 'routine:' || j.id`,
    [orgId, asked.map((r) => r.run ?? ''), asked.map((r) => r.agent ?? '')],
  );
  const names = await personLabels(db, [...rows.map((r) => r.user_id), ...asked.map((r) => r.user)]);
  const known = new Map(rows.map((r) => [keyOf(r), r]));
  return (ref) => {
    const k = known.get(keyOf(ref));
    if (!k) return NOBODY;
    const user = ref.user ?? k.user_id;
    const label = k.name ? agentLabel({ name: k.name, host: k.host }) : NOBODY.label;
    const hosted = k.run.startsWith(HOSTED_RUN);
    const job = k.background?.startsWith('routine:') ? jobName(k.template ?? k.name ?? 'A job') : undefined;
    const ai = k.ai ?? aiOf(k.name) ?? aiOf(k.client);
    const host = k.machine ?? k.host;
    const place: AgentShown['place'] = hosted ? { on: 'server', text: `${SANDBOX}, in Sprout` } : host ? { on: 'computer', text: placeText(host, k.app) } : job ? { on: 'server', text: SANDBOX } : undefined;
    return {
      label,
      ...(user && !job ? { person: { id: user, name: nameOf(names.get(user) ?? 'a person') } } : {}),
      ...(ai ? { ai } : {}),
      ...(job ? { job } : {}),
      ...(place ? { place } : {}),
    };
  };
}

/** An act's agent inside a sentence a person reads: "Claude", "Claude for Ada", a job's name, and "your agent" or "Ada's agent" where nothing says which AI it is. */
export async function saysAgent(db: Db, orgId: string, ref: AgentRef, reader: string | undefined): Promise<string> {
  const a = (await agentsShown(db, orgId, [ref]))(ref);
  const mine = !!a.person?.id && a.person.id === reader;
  if (a.ai || a.job) return agentSays(a, mine);
  return mine ? 'your agent' : a.person ? `${a.person.name}'s agent` : 'an agent';
}
