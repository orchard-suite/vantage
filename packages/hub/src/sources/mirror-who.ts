/**
 * Who may make a tracker's move, as the hub's own few roles (VAN-3175 point
 * 3): any member, the space's leads, one team, the person the item names, or
 * a rule alone. A tracker's permission sets are not carried, and no rule of
 * its kind is copied. Each way a tracker names people takes the nearest
 * role; one with no near role goes to the leads, never to everyone. Where
 * the tracker asks for several things at once, the narrowest stands.
 */
import type { SetupWho } from '@vantage/connectors';
import type { Db } from '../db/db.ts';
import { stateIdOf } from './mirror-ids.ts';

/** A team a move may name: one that opens the mirror's space already, so naming it never lets anyone new read the space's items. */
export interface SpaceTeam {
  readonly slug: string;
  readonly name: string;
  readonly group: string | null;
}

/** The teams the space is granted to, or every team where it is open to the organization. */
export async function spaceTeams(db: Db, orgId: string, workspaceId: string): Promise<SpaceTeam[]> {
  return db.query<SpaceTeam>(
    `select t.slug, t.name, t.external_group as "group" from teams t where t.org_id = $1
      and exists (select 1 from grants g where g.workspace_id = $2 and (g.subject_kind = 'org' or (g.subject_kind = 'team' and g.subject_id = t.id))) order by t.slug`,
    [orgId, workspaceId],
  );
}

/** The role a kind declares for a team a mirror's move names. */
export const teamRole = (slug: string): string => `team-${slug}`;

/** The team a mirror's role stands for, when the role is one it wrote. */
export const teamOfRole = (role: string, who: readonly string[]): string | undefined => (who.length === 1 && who[0]!.startsWith('team:') && role === teamRole(who[0]!.slice('team:'.length)) ? who[0]!.slice('team:'.length) : undefined);

/** Who a move is for here: the roles any one of which makes it, the teams they name, and why it is not just what the tracker says. */
export interface MappedWho {
  readonly who: readonly string[];
  readonly roles: Readonly<Record<string, readonly string[]>>;
  readonly notes: readonly string[];
}

/** Roles and groups that hold the people who run a project, by name. */
const RUNS_IT = /^(site-|system-|org-|project-|jira-|space-)*(admin|administrator|lead|manager|owner)s?$/;
/** Roles and groups that hold everybody who works in a project, by name; a tracker's own groups for its users carry the site's name after it. */
const EVERYBODY = /^(((project|space|site|jira|all)-)*(member|user|everyone|anyone|developer|public)s?|service-desk-team|(jira|confluence)(-[a-z0-9]+)*-users(-[a-z0-9-]+)?)$/;
/** The role a tracker's own apps hold: no person has it. */
const APPS_ROLE = 'atlassian-addons-project-access';
/** What anyone who works a project may do in a tracker. */
const EVERYDAY = new Set(['BROWSE_PROJECTS', 'CREATE_ISSUES', 'EDIT_ISSUES', 'TRANSITION_ISSUES', 'ADD_COMMENTS', 'RESOLVE_ISSUES', 'CLOSE_ISSUES', 'ASSIGN_ISSUES', 'ASSIGNABLE_USER', 'WORK_ON_ISSUES', 'LINK_ISSUES', 'SCHEDULE_ISSUES', 'CREATE_ATTACHMENTS']);

/** How wide each role is; a team lies between the leads and any member. */
const WIDTH: Readonly<Record<string, number>> = { rule: 0, owner: 1, asker: 1, lead: 2, author: 4 };
const widthOf = (role: string): number => WIDTH[role] ?? 3;

function oneOf(h: SetupWho, teams: readonly SpaceTeam[]): { readonly role: string; readonly team?: string; readonly note?: string } {
  switch (h.is) {
    case 'rule':
      return { role: 'rule' };
    case 'assignee':
      return { role: 'owner' };
    case 'reporter':
      return { role: 'asker' };
    case 'field':
      return { role: 'owner', note: `the hub names no person by a field, so its owner stands for ${h.name}` };
    case 'person':
      return { role: 'lead', note: 'the hub names no person on a move' };
    case 'permission':
      return { role: EVERYDAY.has(h.name) ? 'author' : 'lead' };
    case 'role':
    case 'group': {
      const name = stateIdOf(h.name);
      if (h.is === 'role' && name === APPS_ROLE) return { role: 'rule' };
      const team = teams.find((t) => t.slug === name || stateIdOf(t.name) === name || (t.group !== null && (t.group === h.id || t.group === h.name)));
      if (team) return { role: teamRole(team.slug), team: team.slug };
      if (RUNS_IT.test(name)) return { role: 'lead' };
      if (EVERYBODY.test(name)) return { role: 'author' };
      return { role: 'lead', note: `no team that opens this space is named ${h.name}; the next run after one is gives the move to it` };
    }
  }
}

/** The hub's roles for a move the tracker lets these people make; anyone who writes the space where it names nobody. */
export function mappedWho(lists: readonly (readonly SetupWho[])[] | undefined, teams: readonly SpaceTeam[]): MappedWho {
  if (!lists?.length) return { who: ['author'], roles: {}, notes: [] };
  const read = lists.map((list) => {
    const each = list.map((h) => oneOf(h, teams));
    const names = [...new Set(each.map((x) => x.role))];
    // Any one of them is enough: anyone takes in everybody, and a rule alone adds nobody to the others.
    const who = names.includes('author') ? ['author'] : names.length > 1 ? names.filter((r) => r !== 'rule') : names;
    return { who, each, width: Math.max(...who.map(widthOf)) };
  });
  const kept = read.reduce((a, b) => (b.width < a.width ? b : a));
  const differ = new Set(read.map((r) => [...r.who].sort().join())).size > 1;
  const held = kept.each.filter((x) => kept.who.includes(x.role));
  return {
    who: [...kept.who].sort((a, b) => widthOf(b) - widthOf(a) || a.localeCompare(b)),
    roles: Object.fromEntries(held.flatMap((x) => (x.team ? [[x.role, [`team:${x.team}`]]] : []))),
    notes: [...new Set([...held.flatMap((x) => (x.note ? [x.note] : [])), ...(differ ? ['the tracker asks for all of these at once, and a move here takes one, so the narrowest stands'] : [])])],
  };
}

const HOLDER_WORDS: Readonly<Record<SetupWho['is'], (name: string) => string>> = {
  role: (n) => `the role ${n}`,
  group: (n) => `the group ${n}`,
  permission: (n) => `the permission ${n}`,
  field: (n) => `whoever ${n} names`,
  assignee: (n) => n,
  reporter: (n) => n,
  person: (n) => n,
  rule: () => 'nobody, as it is hidden from everyone',
};

/** Who the tracker lets make a move, in its own words. */
export const trackerWho = (lists: readonly (readonly SetupWho[])[]): string => lists.map((l) => l.map((h) => HOLDER_WORDS[h.is](h.name)).join(' or ')).join(', and also ');

const ROLE_WORDS: Readonly<Record<string, string>> = { author: 'any member', lead: "the space's leads", owner: "the item's owner", asker: 'whoever filed the item', rule: 'a rule alone' };

/** Who a move is for here, in words. */
export const hubWho = (m: MappedWho): string => m.who.map((r) => ROLE_WORDS[r] ?? `the team ${m.roles[r]?.[0]?.slice('team:'.length) ?? r}`).join(' or ');
