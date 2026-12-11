/**
 * The Library's model from what the reader may open (VAN-5017): every
 * document of theirs but a kind's definition, the records decided lately,
 * each space they belong to
 * with where it sits, and the narrowed space's folders. The page narrows
 * and groups it (library-model.ts).
 */
import { mayDeleteDocument, type AccessibleWorkspace } from '../authz.ts';
import type { HomeDocument } from './home-data.ts';
import type { WorkspaceFolder } from './workspace-data.ts';
import type { ShellScope } from './shell-data.ts';
import type { BundleCard } from '../bundles/cards.ts';
import { partsLabel } from '../documents/form-words.ts';
import { isMine, isOwn, spaceName } from './library.ts';
import type { LibraryDoc, LibraryForm, LibraryModel, LibraryQuery, LibraryRecord, LibrarySpace } from './library-model.ts';

export interface LibrarySource {
  readonly userId: string;
  readonly admin: boolean;
  readonly workspaces: readonly AccessibleWorkspace[];
  readonly documents: readonly HomeDocument[];
  readonly query: LibraryQuery;
  /** The scopes above the reader's spaces, for where each sits. */
  readonly scopes: readonly ShellScope[];
  /** The reader's starred spaces, in their order. */
  readonly starredSpaces: readonly string[];
  /** The narrowed space's folders. */
  readonly folders?: readonly WorkspaceFolder[];
  readonly bundles: readonly BundleCard[];
  readonly records: readonly LibraryRecord[];
  /** The first instant of today on the hub's clock. */
  readonly todayStart: Date;
}

/** Where a space sits: the scopes above it, root first. */
function scopePath(scopes: readonly ShellScope[], w: AccessibleWorkspace, name: string): string[] {
  const byId = new Map(scopes.map((x) => [x.id, x]));
  const out: string[] = [];
  for (let at = byId.get(w.program ?? w.scope ?? ''); at && out.length < 6; at = at.parent !== undefined ? byId.get(at.parent) : undefined) out.unshift(at.name);
  // A program that shares its space's name says it once, in the space's own name.
  return out.filter((n, i) => !(i === out.length - 1 && n.toLowerCase() === name.toLowerCase()));
}

function space(w: AccessibleWorkspace, m: LibrarySource): LibrarySpace {
  const name = spaceName(w, m.userId);
  return { slug: w.slug, name, path: scopePath(m.scopes, w, name), author: w.role === 'author', mine: isMine(w, m.userId), own: isOwn(w, m.userId), restricted: w.kind === 'area' && w.owner_user_id === m.userId };
}

function doc(d: HomeDocument, w: AccessibleWorkspace, m: LibrarySource): LibraryDoc {
  const who = d.author ?? d.owner;
  return {
    id: d.id,
    slug: d.slug,
    name: d.name,
    form: d.form as LibraryForm,
    space: w.slug,
    folderId: d.folderId,
    starred: d.starred,
    updatedAt: d.updatedAt.toISOString(),
    ...(who ? { who } : {}),
    held: partsLabel(d.form, d.parts),
    thumb: d.hasThumb && d.form !== 'roadmap',
    rendered: d.rendered,
    drift: d.drift,
    sources: d.sources,
    deletable: mayDeleteDocument({ userId: m.userId, ...(m.admin ? { system: 'platform' as const } : {}) }, w, d.createdBy),
  };
}

export function libraryModel(m: LibrarySource): LibraryModel {
  const byId = new Map(m.workspaces.map((w) => [w.id, w]));
  const documents = m.documents.flatMap((d) => {
    const w = byId.get(d.workspaceId);
    return w && d.form !== 'kind' ? [doc(d, w, m)] : [];
  });
  return {
    query: m.query,
    documents,
    records: m.records,
    todayStart: m.todayStart.toISOString(),
    spaces: m.workspaces.map((w) => space(w, m)),
    starredSpaces: m.starredSpaces,
    ...(m.folders ? { folders: m.folders.map((f) => ({ id: f.id, name: f.name, leaf: f.leaf, parent: f.parent, count: f.count, tree: f.tree })) } : {}),
    bundles: m.bundles,
  };
}
