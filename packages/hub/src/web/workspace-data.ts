/**
 * What the workspace page shows beyond its diagrams: its connectors, its
 * publications, who holds a role in it, and what happened
 * in it lately (from the audit log).
 */
import type { MemberRole } from './space-words.ts';
import { stakeholdersIn } from '../filers.ts';
import { FOLDER_SEP, folderPaths, folderTree, foldersOf } from '../documents/folders.ts';
import { hiddenFolders } from '../documents/folder-moves.ts';
import type { Reader } from '../access/narrowing.ts';
import type { Db } from '../db/db.ts';
import { areaRowsSeen, unseenBy } from '../audit.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import type { AppContext } from '../context.ts';
import { agentLabel } from '../auth/agents.ts';
import { workspaceConnectors, type SourceRow } from '../sources/repo.ts';
import { IN_USE } from '../pages/aside.ts';
import { nextRunAt, pendingRuns, runRefusal } from '../sources/runs.ts';
import { deploymentsBySource, type ReadDeployments } from './admin-work.ts';
import { listPublications, SOURCE_NAME, type PublicationRow } from '../publishing/repo.ts';

export interface Member {
  /** The grant behind it; the owner of a personal space has none and cannot be removed. */
  readonly grant?: string;
  /** The user, team or org id the grant names. */
  readonly subject?: string;
  readonly kind: 'user' | 'team' | 'org';
  readonly name: string;
  readonly detail: string;
  readonly role: MemberRole;
  /** Where the grant came from: set by hand, or kept by the scope tree's sync, with why (VAN-2015). */
  readonly origin?: { readonly from: 'hand' } | { readonly from: 'tree' | 'role'; readonly via: string };
  /** The workspace's owner: one row, whether or not they also hold a grant. */
  readonly owner?: true;
  /** Their grant lets them start builders here (VAN-2045); the owner may with none. */
  readonly starts?: true;
  /** How a members call names them: a person's email or team:<slug>; none for the organization or a person known by no email. */
  readonly who?: string;
  /** A stakeholder nobody named: they manage the space's owner (VAN-3155). */
  readonly manages?: true;
}

export interface WorkspaceSource {
  readonly source: SourceRow;
  /** Diagrams in this workspace whose head version reads the connector. */
  readonly bound: number;
  /** A run of it waiting or running in the shared pool. */
  readonly pending?: 'queued' | 'running';
  /** When the hub runs it next in the pool; null when it runs on a runner of its own. */
  readonly next: Date | null;
  /** Why it cannot be run from here now, or undefined when an author may. */
  readonly runRefused?: string;
  /** The catalog deployments it read for delivery paths (VAN-3059), when it reads any. */
  readonly deployments?: ReadDeployments;
}

export interface WorkspacePublication {
  readonly publication: PublicationRow;
  /** What it sends: a document's name, or a bundle's site. */
  readonly sourceName: string;
}

export interface Activity {
  readonly at: Date;
  readonly who: string;
  readonly what: string;
  /** The diagram, publication or connector it touched, by name, when there is one. */
  readonly subject: string | null;
}

const isEmail = (a: string | null): a is string => a !== null && /^[^\s@:]+@[^\s@:]+$/.test(a);

/** Who holds a role in the workspace, its owner first and once, then authors, then viewers, then the stakeholders (VAN-3155) and the filers (VAN-2027) it names. */
async function heldBy(db: Db, ws: AccessibleWorkspace): Promise<Member[]> {
  const rows = await db.query<{ grant_id: string; subject_id: string; kind: Member['kind']; role: Member['role']; name: string | null; detail: string | null; email: string | null; origin: 'hand' | 'tree' | 'role'; via: string | null; starts: boolean }>(
    `select g.id as grant_id, g.subject_id, g.subject_kind as kind, g.role, g.origin, g.via, g.starts,
            coalesce(u.display_name, u.subject, t.name, o.name) as name,
            coalesce(u.email, t.slug, o.id) as detail,
            coalesce(u.email, (select min(a.address) from person_addresses a where a.user_id = u.id and a.address like '%@%' and a.address not like '%:%')) as email
       from (select id, subject_id, subject_kind, role, origin, via, starts from grants where workspace_id = $1
             union all select id, subject_id, subject_kind, role, 'hand', null, false from filers where workspace_id = $1) g
       left join users u on g.subject_kind = 'user' and u.id = g.subject_id
       left join teams t on g.subject_kind = 'team' and t.id = g.subject_id
       left join orgs o on g.subject_kind = 'org' and o.id = g.subject_id
      order by (g.role = 'author') desc, (g.role = 'filer'), (g.role = 'stakeholder'), g.subject_kind desc, name`,
    [ws.id],
  );
  const whoOf = (r: (typeof rows)[number]): string | undefined => (r.kind === 'team' && r.detail ? `team:${r.detail}` : r.kind === 'user' && isEmail(r.email) ? r.email : undefined);
  const members: Member[] = rows.map((r) => {
    const who = whoOf(r);
    return { grant: r.grant_id, subject: r.subject_id, kind: r.kind, role: r.role, name: r.name ?? '(unknown)', detail: r.detail ?? '', origin: r.origin === 'hand' ? { from: 'hand' } : { from: r.origin, via: r.via ?? (r.origin === 'tree' ? 'the tree' : 'their role') }, ...(who ? { who } : {}), ...(r.starts ? { starts: true as const } : {}), ...(r.kind === 'user' && r.subject_id === ws.owner_user_id ? { owner: true as const } : {}) };
  });
  const at = members.findIndex((m) => m.owner);
  if (at >= 0) return [{ ...members[at]!, role: 'author' }, ...members.slice(0, at), ...members.slice(at + 1)];
  if (!ws.owner_user_id) return members;
  // An owner holds author by owning it, with or without a grant of their own.
  const owner = await db.query<{ name: string | null; email: string | null }>('select coalesce(display_name, subject) as name, email from users where id = $1', [ws.owner_user_id]);
  return owner[0] ? [{ kind: 'user', role: 'author', subject: ws.owner_user_id, name: owner[0].name ?? 'Owner', detail: owner[0].email ?? 'owner', ...(isEmail(owner[0].email) ? { who: owner[0].email } : {}), owner: true }, ...members] : members;
}

/** The members of a space, with the managers of its owner who are stakeholders though nobody named them, among its stakeholders. */
export async function workspaceMembers(db: Db, ws: AccessibleWorkspace): Promise<Member[]> {
  const [held, stakes] = await Promise.all([heldBy(db, ws), stakeholdersIn(db, ws.org_id, ws.id)]);
  const ids = stakes.filter((s) => s.manages).map((s) => s.id);
  if (!ids.length) return held;
  const rows = await db.query<{ id: string; name: string; email: string | null }>('select id, coalesce(display_name, email, subject) as name, email from users where id = any($1::text[]) order by 2', [ids]);
  const managers = rows.map((r): Member => ({ subject: r.id, kind: 'user', role: 'stakeholder', name: r.name, detail: r.email ?? '', ...(isEmail(r.email) ? { who: r.email } : {}), manages: true }));
  const at = held.findIndex((m) => m.role === 'filer');
  return at < 0 ? [...held, ...managers] : [...held.slice(0, at), ...managers, ...held.slice(at)];
}

export async function workspaceSources(ctx: Pick<AppContext, 'db' | 'connectors' | 'config'>, ws: AccessibleWorkspace, now = new Date()): Promise<WorkspaceSource[]> {
  const sources = await workspaceConnectors(ctx.db, ws.id);
  if (!sources.length) return [];
  const docs = await ctx.db.query<{ bind_sources: string[] | null }>('select bind_sources from documents where workspace_id = $1', [ws.id]);
  const pending = await pendingRuns(ctx.db, sources.map((s) => s.id));
  const read = await deploymentsBySource(ctx.db, ws.org_id);
  return Promise.all(sources.map(async (source) => {
    const p = pending.get(source.id);
    const refused = await runRefusal(source, ctx);
    return { source, bound: docs.filter((d) => (d.bind_sources ?? []).includes(source.slug)).length, next: nextRunAt(source, now), ...(p ? { pending: p } : {}), ...(refused ? { runRefused: refused } : {}), ...(read.get(source.id) ? { deployments: read.get(source.id)! } : {}) };
  }));
}

export async function workspacePublications(db: Db, ws: AccessibleWorkspace): Promise<WorkspacePublication[]> {
  const pubs = await listPublications(db, ws.id);
  if (!pubs.length) return [];
  const names = await db.query<{ id: string; name: string }>(`select p.id, ${SOURCE_NAME} as name from publications p left join documents d on d.id = p.document_id left join bundles b on b.id = p.bundle_id where p.workspace_id = $1`, [ws.id]);
  const byId = new Map(names.map((n) => [n.id, n.name]));
  return pubs.map((publication) => ({ publication, sourceName: byId.get(publication.id) ?? 'a deleted diagram' }));
}

/** Audit lines about the workspace, its diagrams and its publications, newest first, never an admin's look at the reader (VAN-2036 point 6); who is a person's name where we know it, with the job or the agent that acted for them before it (VAN-2009). */
export async function workspaceActivity(db: Db, ws: AccessibleWorkspace, reader: string, limit = 40): Promise<Activity[]> {
  const rows = await db.query<{ at: Date; who: string; what: string; subject: string | null; person: string | null; job: string | null; agent: string | null; host: string | null }>(
    `select a.at, a.who, a.what,
            coalesce(d.name, p.name, a.details->>'ref', a.details->>'name', a.details->>'owner') as subject,
            coalesce(u.display_name, u.subject) as person,
            ji.template as job, ag.name as agent, ag.host
       from audit a
       left join documents d on a.target = 'document:' || d.id
       left join publications p on a.target = 'publication:' || p.id
       left join decisions dc on a.target = 'decision:' || dc.id
       left join decision_registries dr on dr.id = dc.registry_id
       left join users u on u.id = split_part(a.who, ' ', 1)
       left join agents ag on ag.id = a.agent
       left join job_fires jf on jf.org_id = a.org_id and jf.run = a.run
       left join job_installs ji on ji.id = jf.install_id
      where a.org_id = $1
        and (a.target = $2 or d.workspace_id = $3 or p.workspace_id = $3 or dr.workspace_id = $3)
        and ${unseenBy('a', '$5')}
        and ${areaRowsSeen('a', true)}
      order by a.at desc
      limit $4`,
    [ws.org_id, `workspace:${ws.id}`, ws.id, limit, reader],
  );
  return rows.map((r) => {
    const person = r.person ?? (r.who.split(' ')[0] || 'Someone');
    const actor = r.job ? `The ${r.job} job` : r.agent ? agentLabel({ name: r.agent, host: r.host }) : undefined;
    return { at: r.at, who: actor ? `${actor} for ${person}` : person, what: r.what, subject: r.subject };
  });
}

export interface WorkspaceFolder {
  readonly id: string;
  /** Its names from the top folder down to it. */
  readonly name: string;
  /** Its own name. */
  readonly leaf: string;
  /** The folder it sits in, by id; null at the top. */
  readonly parent: string | null;
  /** The documents its list shows, the folders inside it included. */
  readonly count: number;
  /** Itself and every folder inside it, by id. */
  readonly tree: readonly string[];
  /** The page template it names itself. */
  readonly template: string | null;
}

/** The folders of a workspace a reader may see: one restricted away from them, and what is inside it, is not there (VAN-2012). */
export async function workspaceFolders(db: Db, ws: AccessibleWorkspace, p: Reader): Promise<WorkspaceFolder[]> {
  const all = await foldersOf(db, ws.id);
  const hidden = await hiddenFolders(db, p, ws.id, all);
  const folders = all.filter((f) => !hidden.has(f.id));
  const held = new Map((await db.query<{ id: string; n: string }>(`select folder_id as id, count(*)::text as n from documents d where workspace_id = $1 and folder_id is not null and ${IN_USE} group by folder_id`, [ws.id])).map((r) => [r.id, Number(r.n)]));
  const paths = folderPaths(folders);
  const out = folders.map((f) => {
    const tree = [...folderTree(folders, f.id)];
    return { id: f.id, name: paths.get(f.id)!.join(FOLDER_SEP), leaf: f.name, parent: f.parent_id, count: tree.reduce((n, id) => n + (held.get(id) ?? 0), 0), tree, template: f.template };
  });
  return out.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}

export interface PendingInvite {
  readonly id: string;
  readonly email: string;
  readonly role: MemberRole;
  readonly at: Date;
}

export async function workspaceInvites(db: Db, ws: AccessibleWorkspace): Promise<PendingInvite[]> {
  const rows = await db.query<{ id: string; email: string; role: PendingInvite['role']; created_at: Date }>('select id, email, role, created_at from invites where workspace_id = $1 and accepted_at is null order by created_at desc', [ws.id]);
  return rows.map((r) => ({ id: r.id, email: r.email, role: r.role, at: r.created_at }));
}
