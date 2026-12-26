/**
 * Acting in a proving space as one of its made-up people, through the
 * hub's own tools, so what a check does there is what a person or an agent
 * does on real work, never a row written beside it.
 */
import { inProcess } from '@vantage/mcp';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { memberTeams } from '../auth/identity.ts';
import { randomId } from '../crypto.ts';
import { maybe } from '../db/db.ts';
import { newWork, within } from '../load/work.ts';
import { hubTools } from '../mcp/index.ts';
import { badRequest } from '../http.ts';

/** The people of every proving space: Ada runs it, Bob works in it. */
export const PEOPLE = ['ada', 'bob'] as const;
export type Who = (typeof PEOPLE)[number];

/** Tools that reach past the hub, or open a space inside a space. */
const CLOSED: ReadonlySet<string> = new Set(['vantage_proving', 'vantage_connector_save', 'vantage_connector_run', 'vantage_publish']);

export interface Said {
  readonly text: string;
  readonly isError: boolean;
}

export interface Person {
  readonly principal: Principal;
  call(tool: string, args: Record<string, unknown>): Promise<Said>;
  close(): Promise<void>;
}

/** One of the space's people; with `agent`, an agent of theirs in a run of its own. */
export async function asPerson(ctx: AppContext, orgId: string, who: Who, agent = false): Promise<Person> {
  const user = await maybe<{ id: string; subject: string; system_role: Principal['system'] | null }>(ctx.db, 'select id, subject, system_role from users where org_id = $1 and subject = $2', [orgId, who]);
  if (!user) throw badRequest(`the space has no ${who}; its people are ${PEOPLE.join(' and ')}`);
  const principal: Principal = {
    userId: user.id,
    orgId,
    subject: user.subject,
    ...(user.system_role ? { system: user.system_role } : {}),
    teamIds: await memberTeams(ctx.db, user.id, orgId),
    surface: agent ? 'mcp' : 'api',
    via: 'token',
    ...(agent ? { agent: { id: `proving-${who}`, label: 'Proving agent' }, run: `proving-${randomId()}` } : {}),
  };
  // Its calls count as the space's own work, which the gate on outside systems reads (gate.ts).
  const inside = <T>(name: string, fn: () => Promise<T>): Promise<T> => {
    const work = newWork(name, 'agents', 'hub', 'agents');
    work.org = orgId;
    return within(work, fn);
  };
  const tools = inProcess(hubTools(ctx, principal));
  return {
    principal,
    async call(tool, args) {
      if (CLOSED.has(tool)) throw badRequest(`a proving space reaches no outside system, so ${tool} does not run in one`);
      const r = await inside(`proving:${tool}`, () => tools.callTool(tool, args));
      return { text: r.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n'), isError: r.isError === true };
    },
    close: () => tools.close(),
  };
}
