/**
 * What the Changes room reads (VAN-5048 point 4): the organization's audit
 * log, people apart from machines. An act by a person is one row; what a
 * machine does (a connector reading in, a publication sending, a worker's
 * sweep) is counted per source and hour. Each act whose inverse the hub
 * can still run carries it as an Undo, with what it puts back.
 */
import type { Db } from '../db/db.ts';
import { dayOf, instantOf, wallOf } from '../day.ts';
import { areaRowsSeen, unseenBy } from '../audit.ts';
import { DIRECTORY, DIRECTORY_ACTS, MACHINE_ACTS } from './change-words.ts';
import type { ChangesFilter, Undo } from './changes-shape.ts';

/** An act by a person, as the audit keeps it, with names for its ids. */
export interface PersonAct {
  readonly id: string;
  readonly at: Date;
  readonly what: string;
  /** The person, by address or name. */
  readonly who: string;
  readonly via?: string;
  /** What it touched, by name; undefined for the organization itself. */
  readonly target?: string;
  /** The person the act was about (added to a team, taken out), by address or name. */
  readonly whom?: string;
  /** The things it moved, by name: tools given or taken. */
  readonly things?: string;
  readonly undo?: Undo;
}

/** A machine source's acts in one hour. */
export interface MachineHour {
  readonly hour: Date;
  readonly what: string;
  readonly source: string;
  readonly n: number;
  readonly failed: number;
}

/** What the reader asks the log for: a window, the filters, and how many acts by people to list. */
export interface ChangesAsk extends ChangesFilter {
  /** Who reads: an admin's look at them stays out (VAN-2036 point 6). */
  readonly reader: string;
  /** Whether the reader sees restricted areas: a Platform admin alone (VAN-2039). */
  readonly seesAreas: boolean;
  readonly since: Date;
  readonly until?: Date;
  /** Only these acts, as the Control room asks for an admin's. */
  readonly whats?: readonly string[];
  /** Only these kinds (the first part of an act's name). */
  readonly kinds?: readonly string[];
  readonly limit: number;
}

interface Row {
  readonly id: string;
  readonly at: Date;
  readonly who: string;
  readonly what: string;
  readonly target: string;
  readonly details: Record<string, unknown>;
  readonly agent: string | null;
}

/** A machine's act: a worker or the hub's own, or a run it does whoever it names. */
export const MACHINE = `((a.surface in ('worker', 'system') and a.what <> all('{${DIRECTORY_ACTS.join(',')}}'::text[])) or a.what = any('{${MACHINE_ACTS.join(',')}}'::text[]))`;

/** The first instant of a YYYY-MM-DD in the estate's zone, and of the day after; undefined when it names no day. */
export function dayBounds(day: string): { readonly since: Date; readonly until: Date } | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return undefined;
  const wall = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return dayOf(instantOf(wall)) === day ? { since: instantOf(wall), until: instantOf(wall + 86_400_000) } : undefined;
}

/** The where clause and its parameters for a window and its filters, from `$2` on (`$1` is the organization). */
function where(ask: ChangesAsk): {
  readonly sql: string;
  readonly params: unknown[];
} {
  const params: unknown[] = [ask.since];
  const add = (v: unknown): string => `$${params.push(v) + 1}`;
  const parts = ['a.org_id = $1', 'a.at >= $2'];
  parts.push(unseenBy('a', add(ask.reader)), areaRowsSeen('a', ask.seesAreas));
  if (ask.until) parts.push(`a.at < ${add(ask.until)}`);
  if (ask.whats) parts.push(`a.what = any(${add([...ask.whats])}::text[])`);
  if (ask.kinds) parts.push(`split_part(a.what, '.', 1) = any(${add([...ask.kinds])}::text[])`);
  if (ask.who) parts.push(`split_part(a.who, ' ', 1) = ${add(ask.who)}`);
  if (ask.workspace) {
    const w = add(ask.workspace);
    parts.push(`(a.target = 'workspace:' || ${w}
      or a.target in (select 'document:' || id from documents where workspace_id = ${w})
      or a.target in (select 'connector:' || id from sources where workspace_id = ${w})
      or a.target in (select 'publication:' || id from publications where workspace_id = ${w}))`);
  }
  return { sql: parts.join(' and '), params };
}

/** The acts by people the window and filters hold, newest first, at most `limit`, and whether more matched. */
export async function peopleActs(db: Db, orgId: string, ask: ChangesAsk): Promise<{ readonly acts: readonly PersonAct[]; readonly more: boolean }> {
  const w = where(ask);
  const rows = await db.query<Row>(`select a.id, a.at, a.who, a.what, a.target, a.details, a.agent from audit a where ${w.sql} and not ${MACHINE} order by a.at desc limit ${ask.limit + 1}`, [orgId, ...w.params]);
  const shown = rows.slice(0, ask.limit);
  const names = await namesOf(db, orgId, shown);
  const undos = await undosOf(db, orgId, shown, names);
  return {
    acts: shown.map((r): PersonAct => {
      const by = r.who.split(' ')[0]!;
      const via = r.agent ? names.agent.get(r.agent) : / via token /.test(r.who) ? 'a token' : undefined;
      const target = targetName(r, names);
      const whom = typeof r.details.userId === 'string' ? names.user.get(r.details.userId) : undefined;
      return {
        ...(whom ? { whom } : {}),
        ...(r.what.startsWith('tool.') ? { things: listed(strings(r.details.names)) } : {}),
        id: r.id,
        at: new Date(r.at),
        what: r.what,
        who: by === DIRECTORY ? 'The directory' : (names.user.get(by) ?? by),
        ...(via ? { via } : {}),
        ...(target ? { target } : {}),
        ...(undos.has(r.id) ? { undo: undos.get(r.id)! } : {}),
      };
    }),
    more: rows.length > shown.length,
  };
}

/** What machines did in the window, one line per act, source, and hour, newest first. */
export async function machineHours(db: Db, orgId: string, ask: ChangesAsk): Promise<readonly MachineHour[]> {
  const w = where(ask);
  const rows = await db.query<{
    hour: Date;
    what: string;
    target: string;
    n: number;
    failed: number;
  }>(
    `select date_trunc('hour', a.at) as hour, a.what, a.target, count(*)::int as n, count(*) filter (where a.details ->> 'status' = 'failed')::int as failed
       from audit a where ${w.sql} and ${MACHINE} group by 1, 2, 3 order by 1 desc, 4 desc limit ${ask.limit}`,
    [orgId, ...w.params],
  );
  const names = await namesOf(
    db,
    orgId,
    rows.map((r) => ({ who: '', target: r.target, details: {}, agent: null })),
  );
  return rows.map((r) => ({
    hour: new Date(r.hour),
    what: r.what,
    source: targetName({ target: r.target, details: {} }, names) ?? 'The hub',
    n: r.n,
    failed: r.failed,
  }));
}

/** Past any act the log holds, for a window with no end. */
const FAR = new Date('9999-01-01T00:00:00Z');

/** Who acted in the window and which kinds of act it holds, for the filters. */
export async function changeOptions(
  db: Db,
  orgId: string,
  ask: ChangesAsk,
): Promise<{
  readonly people: readonly { id: string; label: string }[];
  readonly kinds: readonly string[];
  readonly workspaces: readonly { id: string; label: string }[];
}> {
  const [who, kinds, spaces] = await Promise.all([
    db.query<{ id: string; label: string }>(`select distinct u.id, coalesce(lower(u.email), u.display_name, u.subject) as label from audit a join users u on u.id = split_part(a.who, ' ', 1) where a.org_id = $1 and a.at >= $2 and a.at < $3 and ${unseenBy('a', '$4')} and ${areaRowsSeen('a', ask.seesAreas)} and not ${MACHINE} order by 2`, [
      orgId,
      ask.since,
      ask.until ?? FAR,
      ask.reader,
    ]),
    db.query<{ kind: string }>(`select distinct split_part(a.what, '.', 1) as kind from audit a where a.org_id = $1 and a.at >= $2 and a.at < $3 and ${unseenBy('a', '$4')} and ${areaRowsSeen('a', ask.seesAreas)} order by 1`, [orgId, ask.since, ask.until ?? FAR, ask.reader]),
    db.query<{ id: string; label: string }>(`select id, name as label from workspaces where org_id = $1${ask.seesAreas ? '' : " and not (kind = 'area' and level = 'restricted')"} order by lower(name)`, [orgId]),
  ]);
  return { people: who, kinds: kinds.map((k) => k.kind), workspaces: spaces };
}

interface Names {
  readonly user: ReadonlyMap<string, string>;
  readonly agent: ReadonlyMap<string, string>;
  readonly thing: ReadonlyMap<string, string>;
  readonly off: ReadonlyMap<string, { readonly slug: string; readonly docs: number }>;
}

/** The names behind every id the rows hold: people, agents, and what each act touched. */
async function namesOf(db: Db, orgId: string, rows: readonly Pick<Row, 'who' | 'target' | 'details' | 'agent'>[]): Promise<Names> {
  const ids = (kind: string): string[] => [...new Set(rows.map((r) => new RegExp(`^${kind}:(.+)$`).exec(r.target)?.[1]).filter((x): x is string => !!x))];
  const people = [...new Set([...rows.map((r) => r.who.split(' ')[0]!), ...ids('user'), ...rows.map((r) => (typeof r.details.userId === 'string' ? r.details.userId : '')).filter(Boolean)])];
  const named = (sql: string, list: string[]): Promise<{ id: string; label: string }[]> => (list.length ? db.query<{ id: string; label: string }>(sql, [orgId, list]) : Promise.resolve([]));
  const [users, agents, spaces, docs, conns, pubs, teams] = await Promise.all([
    named('select id, coalesce(lower(email), display_name, subject) as label from users where org_id = $1 and id = any($2::text[])', people),
    named('select id, name as label from agents where org_id = $1 and id = any($2::text[])', [...new Set(rows.map((r) => r.agent).filter((x): x is string => !!x))]),
    ids('workspace').length
      ? db.query<{
          id: string;
          label: string;
          slug: string;
          off: boolean;
          docs: number;
        }>('select w.id, w.name as label, w.slug, w.disabled_at is not null as off, (select count(*)::int from documents d where d.workspace_id = w.id) as docs from workspaces w where w.org_id = $1 and w.id = any($2::text[])', [orgId, ids('workspace')])
      : Promise.resolve([]),
    named('select d.id, d.name as label from documents d join workspaces w on w.id = d.workspace_id where w.org_id = $1 and d.id = any($2::text[])', ids('document')),
    named('select id, name as label from sources where org_id = $1 and id = any($2::text[])', ids('connector')),
    named('select p.id, p.name as label from publications p join workspaces w on w.id = p.workspace_id where w.org_id = $1 and p.id = any($2::text[])', ids('publication')),
    named('select id, name as label from teams where org_id = $1 and id = any($2::text[])', ids('team')),
  ]);
  const thing = new Map<string, string>();
  for (const [kind, list] of [
    ['workspace', spaces],
    ['document', docs],
    ['connector', conns],
    ['publication', pubs],
    ['team', teams],
    ['user', users],
  ] as const)
    for (const x of list) thing.set(`${kind}:${x.id}`, x.label);
  return {
    user: new Map(users.map((u) => [u.id, u.label])),
    agent: new Map(agents.map((a) => [a.id, a.label])),
    thing,
    off: new Map(spaces.filter((w) => w.off).map((w) => [w.id, { slug: w.slug, docs: w.docs }])),
  };
}

/** What an act touched, by name: a thing the hub names, or the key the act kept; undefined for the organization. */
function targetName(r: Pick<Row, 'target' | 'details'>, names: Names): string | undefined {
  const known = names.thing.get(r.target);
  if (known) return known;
  const key = [r.details.ref, r.details.key, r.details.name].find((x): x is string => typeof x === 'string');
  if (key) return key;
  const kind = /^([a-z_-]+):/.exec(r.target)?.[1];
  if (!kind || kind === 'org' || kind === 'estate') return undefined;
  return `${/^[aeiou]/.test(kind) ? 'an' : 'a'} ${kind.replace(/_/g, ' ')}`;
}

/**
 * The Undo for each act whose inverse still holds, by act id: an archive or
 * a delete while the workspace is off, a reorganization nobody undid, and a
 * team change while the person is still in or out. Only the newest act on a
 * thing offers one, so an Undo never puts back what a later act changed.
 */
async function undosOf(db: Db, orgId: string, rows: readonly Row[], names: Names): Promise<ReadonlyMap<string, Undo>> {
  const out = new Map<string, Undo>();
  const seen = new Set<string>();
  const reorgs = rows.filter((r) => r.what === 'reorganize').map((r) => r.target.slice('reorganization:'.length));
  const teamRows = rows.filter((r) => r.what === 'team.member.add' || r.what === 'team.member.remove');
  const [open, members] = await Promise.all([
    reorgs.length ? db.query<{ id: string }>('select id from reorganizations where org_id = $1 and id = any($2::text[]) and undone_by is null', [orgId, reorgs]) : Promise.resolve([]),
    teamRows.length ? db.query<{ team_id: string; user_id: string }>('select team_id, user_id from team_members where org_id = $1 and team_id = any($2::text[])', [orgId, teamRows.map((r) => r.target.slice('team:'.length))]) : Promise.resolve([]),
  ]);
  const undoable = new Set(open.map((r) => r.id));
  const member = new Set(members.map((m) => `${m.team_id} ${m.user_id}`));
  for (const r of rows) {
    const keys = r.what.startsWith('team.member') ? [`${r.target} ${String(r.details.userId)}`] : isToolAct(r.what) ? strings(r.details.tools).map((t) => `${r.target} tool ${t}`) : [r.target];
    const later = keys.some((k) => seen.has(k));
    for (const k of keys) seen.add(k);
    if (later) continue;
    const undo = undoOf(r, names, undoable, member);
    if (undo) out.set(r.id, undo);
  }
  return out;
}

const isToolAct = (what: string): boolean => what === 'tool.give' || what === 'tool.take';
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const listed = (names: readonly string[]): string => (names.length > 3 ? `${names.slice(0, 2).join(', ')}, and ${names.length - 2} more` : names.join(', ').replace(/, ([^,]*)$/, ' and $1'));

function undoOf(r: Row, names: Names, reorgs: ReadonlySet<string>, member: ReadonlySet<string>): Undo | undefined {
  const [kind, id = ''] = r.target.split(/:(.*)/s) as [string, string?];
  if ((r.what === 'workspace.archive' || r.what === 'workspace.disable') && kind === 'workspace') {
    const off = names.off.get(id);
    if (!off) return undefined;
    const name = names.thing.get(r.target) ?? off.slug;
    return {
      label: 'Restore it',
      method: 'POST',
      url: `/api/v1/admin/workspaces/${encodeURIComponent(off.slug)}/restore`,
      puts: `${name} comes back as it was: ${off.docs ? `its ${off.docs === 1 ? '1 document' : `${off.docs} documents`}, ` : 'its '}members, grants, and settings, with any purge called off.`,
    };
  }
  if (r.what === 'reorganize' && reorgs.has(id)) {
    const moves = Array.isArray(r.details.moves) ? r.details.moves.filter((m): m is string => typeof m === 'string') : [];
    const back = moves.slice(0, 3).map((m) => m.split(' -> ').reverse().join(' back to '));
    return {
      label: 'Undo',
      method: 'POST',
      url: `/api/v1/reorganizations/${encodeURIComponent(id)}/undo`,
      puts: `Moves ${moves.length === 1 ? '1 thing' : `${moves.length} things`} back where they were${back.length ? `: ${back.join('; ')}${moves.length > back.length ? '; and the rest' : ''}` : ''}. Old addresses keep working.`,
    };
  }
  if (isToolAct(r.what)) {
    const [whom, what] = [names.thing.get(r.target) ?? 'them', listed(strings(r.details.names))];
    return { label: 'Undo', method: 'POST', url: `/api/v1/admin/tools/undo/${encodeURIComponent(r.id)}`, puts: r.what === 'tool.give' ? `Takes ${what} back from ${whom}.` : `Gives ${what} to ${whom} again.`, platform: true };
  }
  if (kind === 'team' && typeof r.details.userId === 'string') {
    const person = names.user.get(r.details.userId) ?? 'The person';
    const team = names.thing.get(r.target) ?? 'the team';
    const url = `/api/v1/admin/teams/${encodeURIComponent(id)}/members/${encodeURIComponent(r.details.userId)}`;
    const now = member.has(`${id} ${r.details.userId}`);
    if (r.what === 'team.member.add' && now)
      return {
        label: 'Undo',
        method: 'DELETE',
        url,
        puts: `${person} leaves ${team} again, and loses what the team opens.`,
      };
    if (r.what === 'team.member.remove' && !now)
      return {
        label: 'Undo',
        method: 'PUT',
        url,
        puts: `${person} is back in ${team}, with what the team opens.`,
      };
  }
  return undefined;
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** A time of day as a person reads it, in the estate's zone: 2:05 PM. */
export function clockText(at: Date): string {
  const w = wallOf(at);
  const h = w.getUTCHours();
  return `${h % 12 || 12}:${pad(w.getUTCMinutes())} ${h < 12 ? 'AM' : 'PM'}`;
}
