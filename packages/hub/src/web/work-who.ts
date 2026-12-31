/**
 * Who the Work tab's filters offer (VAN-5017): the people who own or hold
 * the list's items, and the agents beside them, each agent named by the
 * value the item query's `agent:` takes. An agent shows with its square
 * face, live while it works an item here now. The menus rewrite one clause
 * of the query and keep the rest.
 */
import { kindIsNamed, kindNames } from '../tracking/kinds.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { agentLine, type AgentShown } from '../auth/agent-shown.ts';
import { agentsShown } from '../auth/agents-shown.ts';
import { nameOf } from './people.ts';
import type { FilterMenu } from './work-bulk.ts';
import type { Mark } from './list/model.ts';

/** The most people and agents a menu lists. */
const MOST = 30;

export interface Who {
  readonly people: readonly { readonly email: string; readonly name: string }[];
  readonly agents: readonly { readonly value: string; readonly label: string; readonly shown: AgentShown; readonly live: boolean }[];
}

/** The people who own or hold the items of these kinds, and their agents. */
export async function whoOf(ctx: AppContext, p: Principal, kinds: readonly string[]): Promise<Who> {
  if (!kinds.length) return { people: [], agents: [] };
  // The kinds are found first and the items read by them, by index; the ids are gathered from the items once, owners
  // and holders apart, and only then matched to people: a join on "owns or holds" would pair every item with every person.
  const ofKinds = (n: number): string => `i.kind_id = any(array(select k.id from item_kinds k where k.org_id = $1 and ${kindIsNamed('k', n)}))`;
  const people = await ctx.dbRead.query<{ id: string; email: string; name: string }>(
    `with mine as (select i.owner_kind, i.owner_id, i.holders from items i where i.org_id = $1 and ${ofKinds(2)}),
       ids as (select owner_id as id from mine where owner_kind = 'user' union select jsonb_array_elements_text(holders) from mine where holders <> '[]'::jsonb)
     select u.id, u.email, coalesce(u.display_name, u.email) as name from users u where u.id in (select id from ids) and u.email is not null order by name limit ${MOST}`,
    [p.orgId, kindNames(kinds)],
  );
  const agents = await ctx.dbRead.query<{ id: string; name: string; host: string | null; live: boolean }>(
    `select a.id, a.name, a.host, exists (select 1 from items i where i.org_id = a.org_id and i.claim_agent = a.id and i.claim_until > now() and ${ofKinds(3)}) as live
       from agents a where a.org_id = $1 and a.revoked_at is null and a.user_id = any($2::text[]) order by a.name, a.host limit ${MOST}`,
    [p.orgId, people.map((x) => x.id), kindNames(kinds)],
  );
  const shown = await agentsShown(ctx.dbRead, p.orgId, agents.map((a) => ({ agent: a.id })));
  // The query names an agent by its name; two of one name are told apart by id.
  const named = new Map<string, number>();
  for (const a of agents) named.set(a.name.toLowerCase(), (named.get(a.name.toLowerCase()) ?? 0) + 1);
  return {
    people: people.map((x) => ({ email: x.email, name: x.name })),
    agents: agents.map((a) => ({ value: named.get(a.name.toLowerCase()) === 1 && !/\s/.test(a.name) ? a.name : a.id, label: agentLine(shown({ agent: a.id }), p.userId, (w) => nameOf(w.name)), shown: shown({ agent: a.id }), live: a.live })),
  };
}

const CLAUSE = (field: string): RegExp => new RegExp(`(^|\\s)-?${field}:\\s*("[^"]*"|\\S+)`, 'g');

/** The query with each clause of these fields taken out, and one clause put in. */
export function withClause(query: string | undefined, drop: readonly string[], put?: string): string {
  const kept = drop.reduce((q, f) => q.replace(CLAUSE(f), ' '), query ?? '').replace(/\s+/g, ' ').trim();
  return [kept, put].filter(Boolean).join(' ');
}

/** The value a clause of the query names, when it names one. */
export const valueOf = (query: string | undefined, field: string): string | undefined => {
  const m = new RegExp(`(?:^|\\s)${field}:\\s*("[^"]*"|\\S+)`).exec(query ?? '');
  return m?.[1]?.replace(/^"|"$/g, '');
};

/**
 * The Owner and Holder menus: people beside agents. Owner offers each
 * person, nobody, and the items handed to agents; Holder offers each
 * person who holds, nobody, and each agent that works or holds an item,
 * any agent, and none.
 */
export function whoMenus(who: Who, query: string | undefined, href: (query: string) => string): { owner: FilterMenu; holder: FilterMenu } {
  const owner = valueOf(query, 'owner');
  const delegated = valueOf(query, 'delegated');
  const holder = valueOf(query, 'holder');
  const agent = valueOf(query, 'agent');
  const ownerTo = (put?: string): string => href(withClause(query, ['owner', 'delegated'], put));
  const holderTo = (put?: string): string => href(withClause(query, ['holder', 'agent'], put));
  const agentFaceOf = (a: Who['agents'][number]): Mark => ({ kind: 'agent', shown: a.shown, live: a.live });
  const agents: Mark = { kind: 'agent', shown: { label: 'agents' }, live: false };
  const person = (name: string): Mark => ({ kind: 'person', who: name });
  return {
    owner: [
      { label: 'Any owner', href: ownerTo(), checked: !owner && !delegated },
      { label: 'Me', href: ownerTo('owner: me'), checked: owner === 'me' },
      ...who.people.map((x) => ({ label: nameOf(x.name), href: ownerTo(`owner: ${x.email}`), checked: owner === x.email, lead: person(x.name) })),
      { label: 'Given to agents', href: ownerTo('delegated: yes'), checked: delegated === 'yes', lead: agents },
      { label: 'Nobody', href: ownerTo('owner: none'), checked: owner === 'none' },
    ],
    holder: [
      { label: 'Anyone', href: holderTo(), checked: !holder && !agent },
      ...who.people.map((x) => ({ label: nameOf(x.name), href: holderTo(`holder: ${x.email}`), checked: holder === x.email, lead: person(x.name) })),
      { label: 'Any agent', href: holderTo('agent: any'), checked: agent === 'any', lead: agents },
      ...who.agents.map((a) => ({ label: a.label, href: holderTo(`agent: ${a.value}`), checked: agent === a.value, lead: agentFaceOf(a) })),
      { label: 'No agent', href: holderTo('agent: none'), checked: agent === 'none' },
      { label: 'Nobody', href: holderTo('holder: none'), checked: holder === 'none' },
    ],
  };
}
