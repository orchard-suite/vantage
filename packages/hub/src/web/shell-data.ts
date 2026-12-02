/**
 * What the frame needs about the reader beyond their name (VAN-5017), read
 * once per page request: their preferences, the scope tree their spaces sit
 * in, and each space they may open with its kinds of work and its
 * registries, so the Spaces panel draws the tree and the open space's
 * lines, and create offers every place the reader may file in.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { memberWorkspaces, type AccessibleWorkspace } from '../authz.ts';
import { scopeSetting } from '../scopes/setting.ts';
import { listScopes } from '../scopes/repo.ts';
import { kindsIn } from '../tracking/kinds.ts';
import { listRegistries } from '../decisions/read.ts';
import { keepsJournal } from '../journal/text.ts';
import { readPrefs } from '../prefs/repo.ts';
import { defaultPrefs, type Prefs } from '../prefs/model.ts';
import type { DocumentForm } from '../documents/form.ts';

export interface ShellScope {
  readonly id: string;
  readonly name: string;
  /** The estate's word for the level: organization, department, team, program. */
  readonly kind: string;
  readonly parent?: string;
}

export interface ShellSpace {
  readonly slug: string;
  /** The scope it belongs to and the program it serves; either may be absent. */
  readonly scope?: string;
  readonly program?: string;
  /** Its kinds of work, by prefix and name. */
  readonly kinds: readonly { readonly prefix: string; readonly name: string }[];
  /** Its decision registries, by prefix and name, with the categories a record is filed under. */
  readonly registries: readonly { readonly prefix: string; readonly name: string; readonly categories: readonly { readonly digit: number; readonly name: string }[] }[];
  /** The reader may write here: file items, records, and documents. */
  readonly author: boolean;
  /** It keeps a journal (a personal space, or a team space that turned one on). */
  readonly journal: boolean;
  /** The reader owns it: their personal space, or a team space they hold. */
  readonly own: boolean;
}

/** A document the reader starred, for Starred in the Spaces panel: one star for any kind of thing. */
export interface ShellStar {
  readonly name: string;
  readonly href: string;
  readonly form: DocumentForm;
  /** The name of the space that holds it. */
  readonly space: string;
}

export interface ShellNav {
  readonly prefs: Prefs;
  /** The documents the reader starred, newest star first. */
  readonly starred: readonly ShellStar[];
  /** The scopes above the reader's spaces, parents first. */
  readonly scopes: readonly ShellScope[];
  readonly spaces: Readonly<Record<string, ShellSpace>>;
}

/** The frame's model for a reader with nothing loaded: every preference at its default, no tree. */
export const EMPTY_NAV: ShellNav = { prefs: defaultPrefs(), starred: [], scopes: [], spaces: {} };

/** The scopes on the way from the root to any of `ids`, parents first; every other scope is left out. */
export function scopesAbove(all: readonly ShellScope[], ids: Iterable<string>): ShellScope[] {
  const byId = new Map(all.map((s) => [s.id, s]));
  const keep = new Set<string>();
  for (const id of ids) {
    for (let at = byId.get(id); at && !keep.has(at.id); at = at.parent !== undefined ? byId.get(at.parent) : undefined) keep.add(at.id);
  }
  return all.filter((s) => keep.has(s.id));
}

function spaceOf(w: AccessibleWorkspace, userId: string, kinds: ShellSpace['kinds'], registries: ShellSpace['registries']): ShellSpace {
  return {
    slug: w.slug,
    ...(w.scope !== null ? { scope: w.scope } : {}),
    ...(w.program !== null ? { program: w.program } : {}),
    kinds,
    registries,
    author: w.role === 'author',
    journal: keepsJournal(w),
    own: w.owner_user_id === userId,
  };
}

/** The reader's frame model. A caller with no person behind it (a connector) gets the empty one. */
export async function shellNav(ctx: AppContext, p: Principal): Promise<ShellNav> {
  const workspaces = await memberWorkspaces(ctx.db, p);
  const [setting, prefs, kinds, registries, starred] = await Promise.all([
    scopeSetting(ctx.dbRead, p.orgId),
    readPrefs(ctx.dbRead, p.userId),
    kindsIn(ctx.dbRead, p.orgId, workspaces.map((w) => w.id)),
    listRegistries(ctx, p),
    starredDocuments(ctx, p.userId, workspaces),
  ]);
  const all = (await listScopes(ctx.dbRead, p.orgId, setting.source)).map((s) => ({ id: s.id, name: s.name, kind: s.kind, ...(s.parent !== undefined ? { parent: s.parent } : {}) }));
  const used = workspaces.flatMap((w) => [w.scope, w.program]).filter((x): x is string => x !== null);
  const spaces = Object.fromEntries(
    workspaces.map((w) => [
      w.slug,
      spaceOf(
        w,
        p.userId,
        kinds.filter((k) => k.workspace_id === w.id).map((k) => ({ prefix: k.prefix, name: k.name })),
        registries.filter((r) => r.workspaceId === w.id).map((r) => ({ prefix: r.prefix, name: r.name, categories: r.categories.map((c) => ({ digit: c.digit, name: c.name })) })),
      ),
    ]),
  );
  return { prefs, starred, scopes: scopesAbove(all, used), spaces };
}

/** At most this many starred documents ride in the panel; the Library's Starred holds every one. */
export const STARRED_IN_PANEL = 12;

/** The documents the reader starred in spaces they may open, newest star first. */
async function starredDocuments(ctx: AppContext, userId: string, workspaces: readonly AccessibleWorkspace[]): Promise<ShellStar[]> {
  if (!workspaces.length) return [];
  const names = new Map(workspaces.map((w) => [w.id, w.kind === 'personal' && w.owner_user_id === userId ? 'Your space' : w.name]));
  const rows = await ctx.dbRead.query<{ name: string; slug: string; wslug: string; wid: string; form: DocumentForm | null }>(
    `select d.name, d.slug, w.slug as wslug, w.id as wid, d.form from stars s join documents d on d.id = s.document_id join workspaces w on w.id = d.workspace_id
      where s.user_id = $1 and d.workspace_id = any($2::text[]) order by s.created_at desc, d.name limit $3`,
    [userId, workspaces.map((w) => w.id), STARRED_IN_PANEL],
  );
  return rows.map((r) => ({ name: r.name, href: `/w/${encodeURIComponent(r.wslug)}/${encodeURIComponent(r.slug)}`, form: r.form ?? 'diagram', space: names.get(r.wid) ?? r.wslug }));
}
