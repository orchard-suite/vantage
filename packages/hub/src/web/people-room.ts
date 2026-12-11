/**
 * The People and agents room (VAN-5048 point 4), as a model the app draws:
 * who is in and who is only named so far, each with their roles, the
 * addresses they are known by, their deputy, and whether the runtime holds
 * their grant (VAN-3114); every agent with its person, its tokens, the
 * delegations it holds and the routines on them, and when it last called
 * the hub; and the teams, which an admin keeps here.
 */
import { ROLE_WORDS } from '../roles.ts';
import type { PeopleFacts } from './people-data.ts';
import type { PersonRow } from '../governance/access.ts';
import { plural } from './library.ts';
import { PEOPLE_TABS, peopleHref, type PeopleShow, type PeopleTab } from './people-paths.ts';

export type PeopleTone = 'ok' | 'warn' | 'bad' | 'info' | '';

export interface PersonLine {
  readonly id: string;
  readonly name: string;
  readonly label: string;
  readonly href: string;
  readonly status: { readonly text: string; readonly tone: PeopleTone };
  readonly roles: readonly string[];
  /** The addresses they are known by past the one their account goes by. */
  readonly addresses: readonly string[];
  readonly teams: string;
  readonly deputy?: string;
  readonly runtime: { readonly text: string; readonly tone: PeopleTone };
  /** When they were first named, as an instant. */
  readonly since: string;
}

export interface AgentLine {
  readonly id: string;
  readonly name: string;
  readonly host: string;
  readonly client: string;
  readonly person: string;
  readonly personHref?: string;
  /** When it last called the hub, as an instant; absent when it never did. */
  readonly seen?: string;
  /** A name that is only its app's id, which a person cannot read. */
  readonly unnamed: boolean;
  readonly tokens: readonly { readonly id: string; readonly name: string; readonly seen?: string; readonly expires?: string }[];
  readonly delegations: readonly { readonly number: number; readonly over: string; readonly ends: string; readonly routines: readonly string[] }[];
}

export interface TeamLine {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  /** The identity group it mirrors, which keeps its members; absent for a team kept here. */
  readonly group?: string;
  readonly members: readonly { readonly id: string; readonly label: string }[];
  readonly workspaces: string;
}

export interface PeopleModel {
  readonly tab: PeopleTab;
  readonly tabs: readonly { readonly id: PeopleTab; readonly label: string; readonly href: string; readonly current: boolean }[];
  readonly sum: string;
  readonly people?: { readonly show: PeopleShow; readonly filters: readonly { readonly id: PeopleShow; readonly label: string; readonly n: number; readonly href: string; readonly on: boolean }[]; readonly rows: readonly PersonLine[] };
  readonly agents?: { readonly rows: readonly AgentLine[]; readonly unnamed: string };
  readonly teams?: { readonly rows: readonly TeamLine[]; readonly people: readonly { readonly id: string; readonly label: string }[] };
}

/** A name a person cannot read: one long run of letters and digits with no space, such as an app's client id. */
const appId = (name: string, client: string): boolean => name === client || /^[A-Za-z0-9_.:-]{16,}$/.test(name);
const iso = (d: Date | null | undefined): string | undefined => (d ? d.toISOString() : undefined);

const statusOf = (p: PersonRow): PersonLine['status'] => (p.disabled ? { text: 'Disabled', tone: 'bad' } : p.pending ? { text: 'Named, not yet in', tone: 'warn' } : { text: 'Signed in', tone: 'ok' });
const RUNTIME = { held: { text: 'The runtime has their grant', tone: 'ok' }, none: { text: 'The runtime lacks their grant until their next visit', tone: 'warn' }, unknown: { text: 'Not asked yet', tone: '' } } as const;

export function peopleModel(f: PeopleFacts, o: { readonly tab: PeopleTab; readonly show: PeopleShow }): PeopleModel {
  const a = f.access;
  const live = a.people.filter((p) => !p.disabled);
  const pending = live.filter((p) => p.pending).length;
  const byId = new Map(a.people.map((p) => [p.id, p]));
  const TAB_WORDS: Readonly<Record<PeopleTab, string>> = { people: `People ${live.length}`, agents: `Agents ${f.agents.length}`, teams: `Teams ${a.teams.length}` };
  return {
    tab: o.tab,
    tabs: PEOPLE_TABS.map((t) => ({ id: t, label: TAB_WORDS[t], href: peopleHref({ tab: t }), current: t === o.tab })),
    sum: `${plural(live.length - pending, 'person', 'people')} signed in, ${pending} named and not yet in, ${plural(f.agents.length, 'agent')} at work for them.`,
    ...(o.tab === 'people' ? { people: peopleTab(f, o.show) } : {}),
    ...(o.tab === 'agents' ? { agents: agentsTab(f, byId) } : {}),
    ...(o.tab === 'teams' ? { teams: { rows: a.teams.map((t) => ({ id: t.id, name: t.name, slug: t.slug, ...(t.group ? { group: t.group } : {}), members: t.members.map((label) => ({ id: a.people.find((p) => p.label === label)?.id ?? label, label })), workspaces: plural(t.workspaces, 'workspace') })), people: live.map((p) => ({ id: p.id, label: p.label })) } } : {}),
  };
}

function peopleTab(f: PeopleFacts, show: PeopleShow): NonNullable<PeopleModel['people']> {
  const a = f.access;
  const is = (p: PersonRow, s: PeopleShow): boolean => (s === 'all' ? true : s === 'disabled' ? p.disabled : !p.disabled && (s === 'pending' ? p.pending : !p.pending));
  const words: Readonly<Record<PeopleShow, string>> = { all: 'Everyone', in: 'Signed in', pending: 'Not yet in', disabled: 'Disabled' };
  return {
    show,
    filters: (['all', 'in', 'pending', 'disabled'] as const).map((s) => ({ id: s, label: words[s], n: a.people.filter((p) => is(p, s)).length, href: peopleHref({ show: s }), on: s === show })),
    rows: a.people
      .filter((p) => is(p, show))
      .map((p) => {
        const x = f.people.get(p.id);
        const mine = a.deputies.find((d) => d.ruler === p.label);
        const theirs = a.deputies.filter((d) => d.deputy === p.label);
        const deputy = [mine ? `${mine.deputy} stands in for them until ${mine.until}` : '', theirs.length ? `They stand in for ${theirs.map((d) => d.ruler).join(', ')}` : ''].filter(Boolean).join('. ');
        return {
          id: p.id,
          name: p.name,
          label: p.label,
          href: `/admin/people/${encodeURIComponent(p.id)}`,
          status: statusOf(p),
          roles: [...(p.system ? [ROLE_WORDS[p.system]] : []), ...(p.reader && p.system !== 'platform' ? ['Reads everything'] : []), ...(p.makesWorkspaces && p.system !== 'platform' ? ['Makes team workspaces'] : [])],
          addresses: (x?.addresses ?? []).filter((ad) => ad !== p.label),
          teams: p.teams.join(', '),
          ...(deputy ? { deputy } : {}),
          runtime: RUNTIME[x?.runtime ?? 'unknown'],
          since: iso(x?.pendingSince ?? x?.createdAt) ?? '',
        };
      }),
  };
}

function agentsTab(f: PeopleFacts, byId: ReadonlyMap<string, PersonRow>): NonNullable<PeopleModel['agents']> {
  const rows = f.agents.map((g): AgentLine => {
    const who = byId.get(g.userId);
    const seen = iso(g.lastUsedAt);
    return {
      id: g.id,
      name: g.name,
      host: g.host ?? '',
      client: g.client,
      person: who?.label ?? 'a person who left',
      ...(who ? { personHref: `/admin/people/${encodeURIComponent(who.id)}` } : {}),
      ...(seen ? { seen } : {}),
      unnamed: appId(g.name, g.client),
      tokens: f.tokens.filter((t) => t.agentId === g.id).map((t) => ({ id: t.id, name: t.name, ...(t.lastUsedAt ? { seen: t.lastUsedAt.toISOString() } : {}), ...(t.expiresAt ? { expires: t.expiresAt.toISOString() } : {}) })),
      delegations: f.delegations.filter((d) => d.agentId === g.id).map((d) => ({ number: d.number, over: d.over, ends: d.ends, routines: f.routines.filter((r) => r.delegation === d.number).map((r) => `${r.name}${r.paused ? ' (paused)' : ''}`) })),
    };
  });
  const unnamed = rows.filter((r) => r.unnamed).length;
  return { rows: [...rows].sort((x, y) => Number(y.unnamed) - Number(x.unnamed)), unnamed: unnamed ? `${plural(unnamed, 'agent')} ${unnamed === 1 ? 'goes' : 'go'} by an app's id only. Give ${unnamed === 1 ? 'it a name' : 'each a name'} people can read.` : '' };
}
