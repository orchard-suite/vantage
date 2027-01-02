/**
 * A workspace's audience from the scope tree (VAN-2015). The owner's teams
 * author; the nearest scope of each viewer kind above the owner, and the
 * program the workspace serves, read; a general workspace is open to the
 * organization and a restricted one to its owner alone. The sync keeps
 * the grants the tree makes and never touches one a person set by hand.
 */
import { stakeholdersIn, type FilerRole } from '../filers.ts';
import type { AppContext } from '../context.ts';
import { maybe, type Db } from '../db/db.ts';
import type { Role } from '../auth/principal.ts';
import { randomId } from '../crypto.ts';
import { teamForGroup } from '../auth/identity.ts';
import { listScopes, type Scope } from './repo.ts';
import { scopeSetting, type AccessSetting } from './setting.ts';
import { levelOf, type Level } from './level.ts';

/** One grant the tree wants: a group's team, or the whole organization, with why. */
export interface Wanted {
  readonly role: Role;
  readonly subject: { readonly kind: 'team'; readonly group: string } | { readonly kind: 'org' };
  /** Why the tree grants it: owner, a viewer kind's scope, the program, or the level. */
  readonly via: string;
}

export interface Placed {
  readonly scope: string | null;
  readonly program: string | null;
  readonly level: Level;
}

const RANK: Record<Role, number> = { viewer: 1, author: 2 };

/** The grants a workspace's place in the tree gives it. */
export function audienceOf(tree: readonly Scope[], ws: Placed, access: Pick<AccessSetting, 'viewers'> & Partial<Pick<AccessSetting, 'programs'>>): Wanted[] {
  const byId = new Map(tree.map((s) => [s.id, s]));
  const children = new Map<string, Scope[]>();
  for (const s of tree) if (s.parent !== undefined) children.set(s.parent, [...(children.get(s.parent) ?? []), s]);
  const viewerKinds = new Set(access.viewers);
  // A program's people reach a workspace through the program it serves, never by sitting below its owner.
  const programKinds = new Set(access.programs ?? []);
  const inProgram = (s: Scope): boolean => programKinds.has(s.kind);
  // Every scope from `id` down, stopping before a scope `stop` refuses; each scope once, so a loop ends.
  const below = (id: string, stop: (s: Scope) => boolean = () => false): Scope[] => {
    const out: Scope[] = [];
    const seen = new Set<string>();
    const walk = (s: Scope | undefined): void => {
      if (!s || seen.has(s.id)) return;
      seen.add(s.id);
      out.push(s);
      for (const c of children.get(s.id) ?? []) if (!stop(c)) walk(c);
    };
    walk(byId.get(id));
    return out;
  };
  const above = (id: string): Scope[] => {
    const out: Scope[] = [];
    for (let at = byId.get(id); at && !out.includes(at); at = at.parent !== undefined ? byId.get(at.parent) : undefined) out.push(at);
    return out;
  };
  const wanted = new Map<string, Wanted>();
  const add = (role: Role, groups: readonly string[], via: string): void => {
    for (const group of groups) {
      const had = wanted.get(group);
      if (!had || RANK[role] > RANK[had.role]) wanted.set(group, { role, subject: { kind: 'team', group }, via });
    }
  };
  const groupsOf = (scopes: readonly Scope[]): string[] => scopes.flatMap((s) => s.groups ?? []);
  if (ws.scope !== null && byId.has(ws.scope)) {
    add('author', groupsOf(below(ws.scope, (s) => viewerKinds.has(s.kind) || inProgram(s))), `owner ${ws.scope}`);
    if (ws.level !== 'restricted') {
      for (const kind of access.viewers) {
        const at = above(ws.scope).find((s) => s.kind === kind);
        if (at) add('viewer', groupsOf(below(at.id, inProgram)), `${kind} ${at.id}`);
      }
    }
  }
  if (ws.program !== null && byId.has(ws.program) && ws.level !== 'restricted') {
    const program = below(ws.program);
    const ids = new Set(program.map((s) => s.id));
    const steward = byId.get(ws.program)!.steward;
    const serving = tree.filter((s) => (s.serves ?? []).some((x) => ids.has(x)));
    add('viewer', groupsOf([...program, ...(steward !== undefined && byId.has(steward) ? [byId.get(steward)!] : []), ...serving]), `program ${ws.program}`);
  }
  const out = [...wanted.values()].sort((a, b) => RANK[b.role] - RANK[a.role] || key(a).localeCompare(key(b)));
  return ws.level === 'general' ? [...out, { role: 'viewer', subject: { kind: 'org' }, via: 'level general' }] : out;
}

const key = (w: Wanted): string => (w.subject.kind === 'team' ? w.subject.group : 'org');

interface GrantRow {
  readonly id: string;
  readonly workspace_id: string;
  readonly role: Role;
  readonly subject_kind: 'user' | 'team' | 'org';
  readonly subject_id: string;
  readonly origin: 'hand' | 'tree' | 'role';
  readonly via: string | null;
}

export interface AccessSync {
  readonly workspaces: number;
  readonly added: number;
  readonly changed: number;
  readonly removed: number;
  /** Grants the tree wanted that a role set by hand already covers. */
  readonly handSet: number;
}

/**
 * Brings every team workspace's tree grants in line with the tree, in one
 * transaction. With no access setting the tree wants nothing, so its old
 * grants are taken back and hand-set ones stay. A stakeholder is a role
 * set by hand like any other (VAN-3155), so the tree gives them nothing
 * beside it; a filer the tree makes a member is a filer no more.
 */
export async function syncAccess(ctx: Pick<AppContext, 'db' | 'log'>, orgId: string): Promise<AccessSync> {
  const setting = await scopeSetting(ctx.db, orgId);
  const tree = setting.access ? await listScopes(ctx.db, orgId, setting.source) : [];
  const result = await ctx.db.transaction(async (tx) => {
    const spaces = await tx.query<{ id: string; scope: string | null; program: string | null; level: string | null }>("select id, scope, program, level from workspaces where org_id = $1 and kind = 'team' and disabled_at is null", [orgId]);
    const grants = await tx.query<GrantRow>('select g.id, g.workspace_id, g.role, g.subject_kind, g.subject_id, g.origin, g.via from grants g join workspaces w on w.id = g.workspace_id where w.org_id = $1', [orgId]);
    const staked = new Set((await tx.query<{ k: string }>("select f.workspace_id || ' ' || f.subject_kind || ' ' || f.subject_id as k from filers f where f.org_id = $1 and f.role = 'stakeholder'", [orgId])).map((r) => r.k));
    const counts = { workspaces: 0, added: 0, changed: 0, removed: 0, handSet: 0 };
    for (const ws of spaces) {
      const want = setting.access ? audienceOf(tree, { scope: ws.scope, program: ws.program, level: levelOf(ws.level) }, setting.access) : [];
      const held = grants.filter((g) => g.workspace_id === ws.id);
      const keep = new Set<string>();
      let touched = false;
      for (const w of want) {
        const subjectId = w.subject.kind === 'org' ? orgId : await teamForGroup(tx, orgId, w.subject.group, ctx.log);
        const at = held.find((g) => g.subject_kind === w.subject.kind && g.subject_id === subjectId);
        if ((at && at.origin !== 'tree') || staked.has(`${ws.id} ${w.subject.kind} ${subjectId}`)) {
          counts.handSet++;
          continue;
        }
        if (at) {
          keep.add(at.id);
          if (at.role === w.role && at.via === w.via) continue;
          await tx.query('update grants set role = $2, via = $3 where id = $1', [at.id, w.role, w.via]);
          counts.changed++;
        } else {
          await tx.query("insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id, origin, via) values ($1, $2, $3, $4, $5, $6, 'tree', $7)", [randomId(), orgId, ws.id, w.role, w.subject.kind, subjectId, w.via]);
          counts.added++;
        }
        touched = true;
      }
      const stale = held.filter((g) => g.origin === 'tree' && !keep.has(g.id));
      if (stale.length) {
        await tx.query('delete from grants where id = any($1::text[])', [stale.map((g) => g.id)]);
        counts.removed += stale.length;
        touched = true;
      }
      if (touched) counts.workspaces++;
    }
    await tx.query("delete from filers f using grants g where f.org_id = $1 and f.role = 'filer' and f.subject_kind = 'team' and g.workspace_id = f.workspace_id and g.subject_kind = 'team' and g.subject_id = f.subject_id", [orgId]);
    return counts;
  });
  ctx.log.info('scopes.access.synced', { orgId, on: setting.access !== undefined, ...result });
  return result;
}

/** A workspace's grants as its profile names them, its stakeholders (VAN-3155) and its filers (VAN-2027) last: each role, who, and where it came from. */
export async function audienceLines(db: Db, workspaceId: string): Promise<string[]> {
  const rows = await db.query<{ role: Role | FilerRole; starts: boolean; kind: string; name: string | null; origin: 'hand' | 'tree' | 'role'; via: string | null }>(
    `select g.role, g.starts, g.subject_kind as kind, coalesce(u.email, u.display_name, t.name, o.name) as name, g.origin, g.via
       from (select subject_kind, subject_id, role, starts, origin, via, workspace_id from grants
             union all select subject_kind, subject_id, role, false, 'hand', null, workspace_id from filers) g
       left join users u on g.subject_kind = 'user' and u.id = g.subject_id
       left join teams t on g.subject_kind = 'team' and t.id = g.subject_id
       left join orgs o on g.subject_kind = 'org' and o.id = g.subject_id
      where g.workspace_id = $1
      order by (g.role = 'author') desc, (g.role = 'filer'), (g.role = 'stakeholder'), g.subject_kind, name`,
    [workspaceId],
  );
  const at = await maybe<{ org_id: string }>(db, 'select org_id from workspaces where id = $1', [workspaceId]);
  const managers = at ? (await stakeholdersIn(db, at.org_id, workspaceId)).filter((s) => s.manages).map((s) => s.id) : [];
  const names = managers.length ? await db.query<{ name: string }>('select coalesce(email, display_name, subject) as name from users where id = any($1::text[]) order by 1', [managers]) : [];
  const lines = rows.map((r) => `${r.role} ${r.kind === 'org' ? 'the whole organization' : `${r.kind} ${r.name ?? '(unknown)'}`} (${r.origin === 'hand' ? 'set by hand' : r.origin === 'role' ? `through their role: ${r.via ?? 'role'}` : `from the tree: ${r.via ?? 'tree'}`}${r.starts ? ', may start builders' : ''})`);
  // Nobody named these, and they read the space's queue and roadmap all the same, so they are listed with those it names.
  return [...lines, ...names.map((n) => `stakeholder user ${n.name} (manages its owner)`)];
}
