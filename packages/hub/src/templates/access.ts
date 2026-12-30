/**
 * Who may use each agent a person talks to (ORC-2008): the hub's own list,
 * which no other system's view of the catalog changes. An agent is closed
 * until an admin gives it to everyone, a team, or a person. The agent the
 * organization's chats run on is everyone's, since picking it for Sprout is
 * giving it. Admins may use every one.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { audit } from '../audit.ts';
import { subjectOf } from '../auth/subjects.ts';
import type { Db } from '../db/db.ts';
import { badRequest, conflict, forbidden } from '../http.ts';
import { homeOf } from '../proving/org.ts';
import { sproutSettings } from '../sprout/settings.ts';
import { approveFirst, runsAgents, templateNamed } from './store.ts';

/** The word that gives an agent to the whole organization. */
export const EVERYONE = 'everyone';

/** The agents a person was given, by name: by themselves, a team of theirs, or everyone. What an admin may use past those is not in it. */
export async function givenMe(db: Db, p: Pick<Principal, 'orgId' | 'userId' | 'teamIds'>): Promise<Set<string>> {
  const home = homeOf(p.orgId);
  const [{ hostTemplate }, rows] = await Promise.all([
    sproutSettings(db, p.orgId),
    db.query<{ template: string }>("select distinct template from agent_template_access where org_id = $1 and (subject_kind = 'org' or (subject_kind = 'team' and subject_id = any($2::text[])) or (subject_kind = 'user' and subject_id = $3))", [home, [...p.teamIds], p.userId]),
  ]);
  return new Set([...rows.map((r) => r.template), ...(hostTemplate ? [hostTemplate] : [])]);
}

/** Whether a person may use each template, by name. */
export async function mayUse(db: Db, p: Pick<Principal, 'orgId' | 'userId' | 'teamIds' | 'system' | 'viewAs'>): Promise<(name: string) => boolean> {
  if (runsAgents(p)) return () => true;
  const open = await givenMe(db, p);
  return (name) => open.has(name);
}

/** One holder of an agent: everyone, a team, or a person, with the word that takes it away. */
export interface Given {
  readonly kind: 'org' | 'team' | 'user';
  readonly name: string;
  readonly ref: string;
}

/** Who holds each agent, by its name: everyone first, then teams, then people. */
export async function givenTo(db: Db, orgId: string): Promise<Map<string, Given[]>> {
  const rows = await db.query<{ template: string; kind: Given['kind']; name: string; ref: string }>(
    `select a.template, a.subject_kind as kind,
            case a.subject_kind when 'org' then 'Everyone' when 'team' then t.name else coalesce(u.display_name, u.email, u.subject) end as name,
            case a.subject_kind when 'org' then '${EVERYONE}' when 'team' then 'team:' || t.slug else coalesce(u.email, u.subject) end as ref
       from agent_template_access a left join teams t on a.subject_kind = 'team' and t.id = a.subject_id left join users u on a.subject_kind = 'user' and u.id = a.subject_id
      where a.org_id = $1 and (a.subject_kind = 'org' or t.id is not null or (u.id is not null and u.disabled_at is null))
      order by a.template, case a.subject_kind when 'org' then 0 when 'team' then 1 else 2 end, name`,
    [orgId],
  );
  const out = new Map<string, Given[]>();
  for (const { template, ...g } of rows) out.set(template, [...(out.get(template) ?? []), g]);
  return out;
}

const Refs = z.array(z.string().trim().min(1).max(320)).max(50);
export const AccessSchema = z.object({ add: Refs.optional(), remove: Refs.optional() }).strict();

/** Gives an agent to everyone, a team, or a person, or takes it back; answers who holds it now. Giving one no admin ever approved approves it, when a person gives it. */
export async function setAccess(ctx: AppContext, p: Principal, name: string, input: z.output<typeof AccessSchema>): Promise<Given[]> {
  if (!runsAgents(p)) throw forbidden('only whoever acts in the Jobs room says who may use an agent (ORC-2008)');
  const add = [...new Set(input.add ?? [])];
  const remove = [...new Set(input.remove ?? [])];
  if (!add.length && !remove.length) throw badRequest(`name who may use it (add), or who no longer may (remove): ${EVERYONE}, a person by email, or team:<slug>`);
  const t = await templateNamed(ctx.db, p.orgId, name);
  if (add.length && t.now?.facts.runs) throw badRequest(`${t.title} is no agent a person talks to: ${t.now.facts.runs === 'live' ? 'its tools are turned on at Admin, Sprout, Apps and tools' : 'it is a job, installed at Admin, Jobs'}`);
  if (add.length && !t.approved) {
    if (p.agent) throw conflict(`no version of ${t.title} is approved yet, and an agent never approves one; its person does, at ${ctx.config.PUBLIC_URL}/admin/sprout/agents`);
    await approveFirst(ctx, p, name);
  }
  await ctx.db.transaction(async (tx) => {
    const each = async (ref: string) => (ref === EVERYONE ? { kind: 'org' as const, id: p.orgId } : subjectOf(tx, p.orgId, ref, 'an agent is given to someone who has'));
    for (const ref of remove) {
      const s = await each(ref);
      await tx.query('delete from agent_template_access where org_id = $1 and template = $2 and subject_kind = $3 and subject_id = $4', [p.orgId, name, s.kind, s.id]);
    }
    for (const ref of add) {
      const s = await each(ref);
      await tx.query('insert into agent_template_access (org_id, template, subject_kind, subject_id, given_by) values ($1, $2, $3, $4, $5) on conflict do nothing', [p.orgId, name, s.kind, s.id, p.userId]);
    }
    await audit(tx, ctx.log, { orgId: p.orgId, who: p.userId, what: 'agent.access', surface: p.surface, target: `agent_template:${name}`, details: { add, remove } });
  });
  return (await givenTo(ctx.db, p.orgId)).get(name) ?? [];
}
