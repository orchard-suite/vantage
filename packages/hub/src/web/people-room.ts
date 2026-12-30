/**
 * What the Control room's sheets say of a person and of the agents
 * (VAN-5048): the addresses a person is known by, their deputy, whether the
 * runtime holds their grant (VAN-3114), and what they reach and hold
 * (VAN-2017); and every agent with its person, the delegations it holds,
 * the routines on them, and when it last called the hub.
 */
import type { PersonRow, Reach } from '../governance/access.ts';
import { plural } from './library.ts';
import type { PeopleFacts } from './people-data.ts';
import { nameOf } from './people.ts';

export interface PersonFacts {
  /** The addresses they are known by past the one their account goes by. */
  readonly addresses: readonly string[];
  /** Who stands in for them, and for whom they do, in sentences. */
  readonly deputy?: string;
  /** Whether the runtime holds their grant, for someone who signed in. */
  readonly runtime?: string;
}

export interface AgentLine {
  readonly id: string;
  readonly name: string;
  readonly host: string;
  readonly person: string;
  /** When it last called the hub, as an instant; absent when it never did. */
  readonly seen?: string;
  /** A name that is only its app's id, which a person cannot read. */
  readonly unnamed: boolean;
  readonly delegations: readonly { readonly number: number; readonly over: string; readonly ends: string; readonly routines: readonly string[] }[];
}

/** A name a person cannot read: one long run of letters and digits with no space, such as an app's client id. */
const appId = (name: string, client: string): boolean => name === client || /^[A-Za-z0-9_.:-]{16,}$/.test(name);
const RUNTIME = { held: 'The runtime has their grant', none: 'The runtime lacks their grant until their next visit', unknown: 'Nobody asked the runtime for their grant yet' } as const;

export function personFacts(f: PeopleFacts, p: PersonRow): PersonFacts {
  const x = f.people.get(p.id);
  const mine = f.access.deputies.find((d) => d.ruler === p.label);
  const theirs = f.access.deputies.filter((d) => d.deputy === p.label);
  const deputy = [mine ? `${mine.deputy} stands in for them until ${mine.until}` : '', theirs.length ? `They stand in for ${theirs.map((d) => d.ruler).join(', ')}` : ''].filter(Boolean).join('. ');
  return {
    addresses: (x?.addresses ?? []).filter((ad) => ad !== p.label),
    ...(deputy ? { deputy } : {}),
    ...(p.disabled || p.pending ? {} : { runtime: RUNTIME[x?.runtime ?? 'unknown'] }),
  };
}

/** What a person rules, and what acts in their name, each in a line. */
export function holdsOf(r: Reach): { readonly rules: readonly { readonly name: string; readonly slug: string; readonly what: string }[]; readonly held: readonly { readonly name: string; readonly line: string }[] } {
  return {
    rules: r.rules.map((x) => ({ slug: x.workspace.slug, name: x.workspace.name, what: x.plain && x.lines ? 'Rules every record' : x.plain ? 'Rules the records that set no line' : 'Rules the records that set a line' })),
    held: [
      ...r.delegations.map((d) => ({ name: d.agent, line: `Acts alone for ${nameOf(d.forPerson)} over ${d.over}, until ${d.ends}` })),
      ...r.tokens.map((t) => ({ name: t.name, line: `A key (${t.kind}): ${t.reach}` })),
      ...r.deputies.map((d) => ({ name: nameOf(d.deputy), line: `Stands in for ${nameOf(d.ruler)} until ${d.until}` })),
    ],
  };
}

export function agentLines(f: PeopleFacts): { readonly rows: readonly AgentLine[]; readonly unnamed: string } {
  const byId = new Map(f.access.people.map((p) => [p.id, p]));
  const rows = f.agents.map((g): AgentLine => ({
    id: g.id,
    name: g.name,
    host: g.host ?? '',
    person: byId.get(g.userId)?.label ?? 'a person who left',
    ...(g.lastUsedAt ? { seen: g.lastUsedAt.toISOString() } : {}),
    unnamed: appId(g.name, g.client),
    delegations: f.delegations.filter((d) => d.agentId === g.id).map((d) => ({ number: d.number, over: d.over, ends: d.ends, routines: f.routines.filter((r) => r.delegation === d.number).map((r) => `${r.name}${r.paused ? ' (paused)' : ''}`) })),
  }));
  const unnamed = rows.filter((r) => r.unnamed).length;
  return { rows: [...rows].sort((x, y) => Number(y.unnamed) - Number(x.unnamed)), unnamed: unnamed ? `${plural(unnamed, 'agent')} ${unnamed === 1 ? 'goes' : 'go'} by an app's id only. Give ${unnamed === 1 ? 'it a name' : 'each a name'} people can read.` : '' };
}
