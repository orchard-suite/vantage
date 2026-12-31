/**
 * Which terms a reader sees, and in what order (VAN-3099). A term belongs
 * to a scope: its workspace's owner scope (or the estate, for a workspace
 * with none), the program the workspace serves, or the workspace alone,
 * as its glossary says. Read from a workspace, the terms that reach it are
 * the workspace's own, its owner scope's and each scope above, its
 * program's own (never the program's ancestors, VAN-3017), and the
 * estate's, nearest first. Read from nowhere, the widest scope comes
 * first. A reader sees a term only in a workspace they may open; nothing
 * new is granted.
 */
import { termMatches } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces } from '../authz.ts';
import type { Db } from '../db/db.ts';
import type { TermRow } from './store.ts';

/** The scope of a workspace with none: the whole estate. */
export const ESTATE = 'estate';

/** The few facts of a workspace a term's scope is read from. */
export interface TermWorkspace {
  readonly id: string;
  readonly slug: string;
  readonly scope: string | null;
  readonly program: string | null;
}

/** A term as a reader sees it: where it lives, the scope it belongs to, and how far that is from where they read. */
export interface Term extends TermRow {
  readonly workspace: string;
  readonly document: string;
  /** `estate`, a scope id, or `workspace:<slug>`. */
  readonly scope: string;
  /** The scope as a person says it: "Payments (department)". */
  readonly scopeText: string;
  /** Steps from where the reader reads, nearest 0; from nowhere, the depth of its scope. */
  readonly distance: number;
  /** Its heading on the hub. */
  readonly url: string;
  /** Where an agent reads and patches it: the page's section, or the view in the YAML for a page written there. */
  readonly address: string;
}

interface ScopeNode {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly parent: string | null;
}

/** Who reads: a person, or a copy that leaves the hub and reads every team workspace (VAN-0005). */
export type TermReader = Principal | { readonly orgId: string; readonly copy: true };

const isCopy = (r: TermReader): r is { readonly orgId: string; readonly copy: true } => 'copy' in r;

/** The scope a term belongs to, from its glossary's mode and its workspace's place in the tree. */
export function termScope(mode: TermRow['scope_mode'], ws: Pick<TermWorkspace, 'slug' | 'scope' | 'program'>): string {
  if (mode === 'workspace') return `workspace:${ws.slug}`;
  if (mode === 'program' && ws.program) return ws.program;
  return ws.scope ?? ESTATE;
}

/** The scopes that reach a workspace, nearest first: the workspace, its owner, the program it serves, the owner's ancestors, the estate. */
export function chainOf(ws: Pick<TermWorkspace, 'slug' | 'scope' | 'program'>, tree: ReadonlyMap<string, ScopeNode>): string[] {
  const up: string[] = [];
  for (let at = ws.scope ? tree.get(ws.scope) : undefined; at && !up.includes(at.id); at = at.parent ? tree.get(at.parent) : undefined) up.push(at.id);
  if (ws.scope && !up.length) up.push(ws.scope);
  const program = ws.program && !up.includes(ws.program) ? [ws.program] : [];
  return [`workspace:${ws.slug}`, ...up.slice(0, 1), ...program, ...up.slice(1), ESTATE];
}

/** The organization's scopes, by id. */
export const scopeTree = async (db: Db, orgId: string): Promise<Map<string, ScopeNode>> => new Map((await db.query<ScopeNode>('select id, name, kind, parent from scopes where org_id = $1', [orgId])).map((s) => [s.id, s]));

/** How deep a scope sits: the estate 0, the tree's root 1, a workspace's own deepest of all. */
function depthOf(scope: string, tree: ReadonlyMap<string, ScopeNode>): number {
  if (scope === ESTATE) return 0;
  if (scope.startsWith('workspace:')) return 1000;
  let n = 0;
  const seen = new Set<string>();
  for (let at = tree.get(scope); at && !seen.has(at.id); at = at.parent ? tree.get(at.parent) : undefined) {
    seen.add(at.id);
    n++;
  }
  return Math.max(n, 1);
}

function scopeWords(scope: string, tree: ReadonlyMap<string, ScopeNode>): string {
  if (scope === ESTATE) return 'the estate';
  if (scope.startsWith('workspace:')) return `the space ${scope.slice('workspace:'.length)}`;
  const s = tree.get(scope);
  return s ? `${s.name} (${s.kind})` : scope;
}

/** Every term the reader sees, as read from a workspace: only the terms whose scope reaches it, nearest first; from nowhere, every term, widest scope first. */
export type TermsFrom = (at?: TermWorkspace) => Term[];

/** Reads the terms a reader sees once, to be read from any number of workspaces. */
export async function termsFrom(ctx: AppContext, reader: TermReader): Promise<TermsFrom> {
  const orgId = reader.orgId;
  const spaces: TermWorkspace[] = isCopy(reader)
    ? await ctx.dbRead.query<TermWorkspace>("select id, slug, scope, program from workspaces where org_id = $1 and kind = 'team' and disabled_at is null", [orgId])
    : (await accessibleWorkspaces(ctx.db, reader)).filter((w) => w.disabled_at === null);
  if (!spaces.length) return () => [];
  const byId = new Map(spaces.map((w) => [w.id, w]));
  const rows = await ctx.dbRead.query<TermRow & { workspace_id: string; doc_slug: string }>(
    'select t.*, d.workspace_id, d.slug as doc_slug from glossary_terms t join documents d on d.id = t.document_id where t.org_id = $1 and d.workspace_id = any($2::text[])',
    [orgId, [...byId.keys()]],
  );
  if (!rows.length) return () => [];
  const tree = await scopeTree(ctx.dbRead, orgId);
  return (at) => {
    const chain = at ? chainOf(at, tree) : undefined;
    const out: Term[] = [];
    for (const r of rows) {
      const ws = byId.get(r.workspace_id)!;
      const scope = termScope(r.scope_mode, ws);
      const distance = chain ? chain.indexOf(scope) : depthOf(scope, tree);
      if (distance < 0) continue;
      const { workspace_id: _w, doc_slug, ...row } = r;
      out.push({
        ...row,
        workspace: ws.slug,
        document: doc_slug,
        scope,
        scopeText: scopeWords(scope, tree),
        distance,
        url: `${ctx.config.PUBLIC_URL}/w/${encodeURIComponent(ws.slug)}/${encodeURIComponent(doc_slug)}#${encodeURIComponent(r.view_id)}/${encodeURIComponent(r.term_id)}`,
        address: r.file ? `${ws.slug}/${doc_slug}/${r.file}#${r.term_id}` : `${ws.slug}/${doc_slug}#views.${r.view_id}`,
      });
    }
    return out.sort((a, b) => a.distance - b.distance || a.name.localeCompare(b.name) || a.workspace.localeCompare(b.workspace) || a.position - b.position);
  };
}

/**
 * Every term the reader sees, nearest first. With `at`, only the terms
 * whose scope reaches that workspace; without, every term, widest scope
 * first.
 */
export async function visibleTerms(ctx: AppContext, reader: TermReader, at?: TermWorkspace): Promise<Term[]> {
  return (await termsFrom(ctx, reader))(at);
}

/** The terms a word names, nearest first. */
export function termsNamed(terms: readonly Term[], word: string): Term[] {
  return terms.filter((t) => termMatches({ id: t.term_id, name: t.name, aliases: t.aliases }, word));
}

/** A term's definition in one line for a title on hover: its name, and its first words. */
export function termTitle(t: Pick<Term, 'name' | 'definition' | 'defined'>, max = 280): string {
  const plain = t.definition.replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, '$1').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim();
  const words = plain.length > max ? `${plain.slice(0, max - 1).trimEnd()}…` : plain;
  return `${t.name}${t.defined ? '' : ' (not yet defined)'}${words ? `: ${words}` : ''}`;
}
