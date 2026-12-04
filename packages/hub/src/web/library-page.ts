/**
 * The Library (VAN-5017): every document the reader may open, grouped by
 * the space that holds it, as picture cards or rows. One page replaces All
 * documents, Starred, Shared with you, and each space's Documents tab:
 * the kind, space, owner, and show filters narrow it, a space's folders
 * appear when the Library is narrowed to that space, and Starred holds the
 * starred documents beside the starred spaces, one star for any kind of
 * thing.
 */
import { mayDeleteDocument, type AccessibleWorkspace } from '../authz.ts';
import type { HomeDocument } from './home-data.ts';
import type { WorkspaceFolder } from './workspace-data.ts';
import type { ShellNav } from './shell-data.ts';
import { FORMS, partsLabel, type DocumentForm } from '../documents/form.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { displayPop, menuButton, pageHeader, personFace, segmented } from './grammar.ts';
import { docUrl, isMine, isOwn, moreMenu, plural, spaceName, starButton, statusPill, when, type Layout, type Sort } from './library.ts';
import { FORM_ICON, spaceTile } from './shell-panel.ts';
import { clockOf } from '../day.ts';
import { bundleStrip, type BundleCard } from './bundle-page.ts';

/** The forms the Library lists; a kind's definition is setup, never a document here (VAN-3068). */
export type LibraryForm = Exclude<DocumentForm, 'kind'>;
export const LIBRARY_FORMS = FORMS.map(([f]) => f as LibraryForm);
const FORM_WORD: Record<LibraryForm, string> = { diagram: 'Diagram', pages: 'Pages', deck: 'Deck', roadmap: 'Roadmap', style: 'Style' };

export type LibraryShow = 'starred' | 'shared';

/** What the address asks the Library to show. */
export interface LibraryQuery {
  readonly kind?: LibraryForm;
  readonly space?: string;
  readonly owner?: string;
  readonly show?: LibraryShow;
  readonly folder?: string;
  readonly sort: Sort;
  readonly layout: Layout;
}

/** Reads the Library's filters from an address's query; anything it does not know is left out. */
export function libraryQuery(q: Readonly<Record<string, string | undefined>>): LibraryQuery {
  const kind = LIBRARY_FORMS.find((f) => f === q['kind']);
  const show = q['show'] === 'starred' || q['show'] === 'shared' ? q['show'] : undefined;
  return {
    ...(kind ? { kind } : {}),
    ...(q['space'] ? { space: q['space'] } : {}),
    ...(q['owner'] ? { owner: q['owner'] } : {}),
    ...(show ? { show } : {}),
    ...(q['folder'] && q['space'] ? { folder: q['folder'] } : {}),
    sort: q['sort'] === 'name' ? 'name' : 'recent',
    layout: q['layout'] === 'list' ? 'list' : 'grid',
  };
}

/** The Library's address with these filters; an empty value takes one away. */
export function libraryHref(q: LibraryQuery, change: Partial<Record<keyof LibraryQuery, string | undefined>> = {}): string {
  const next: Record<string, string | undefined> = { kind: q.kind, space: q.space, owner: q.owner, show: q.show, folder: q.folder, sort: q.sort === 'recent' ? undefined : q.sort, layout: q.layout === 'grid' ? undefined : q.layout, ...change };
  if (!next['space']) delete next['folder'];
  const p = new URLSearchParams();
  for (const key of ['kind', 'space', 'folder', 'owner', 'show', 'sort', 'layout']) if (next[key] && !(key === 'sort' && next[key] === 'recent') && !(key === 'layout' && next[key] === 'grid')) p.set(key, next[key]!);
  const s = p.toString();
  return s ? `/library?${s}` : '/library';
}

export interface LibraryModel {
  readonly userId: string;
  readonly admin: boolean;
  readonly workspaces: readonly AccessibleWorkspace[];
  readonly documents: readonly HomeDocument[];
  readonly query: LibraryQuery;
  readonly nav: ShellNav;
  /** The reader's starred spaces, in their order. */
  readonly starredSpaces: readonly string[];
  /** The narrowed space's folders. */
  readonly folders?: readonly WorkspaceFolder[];
  /** The bundles the reader reads, stewards, or may ask for (VAN-3049). */
  readonly bundles?: readonly BundleCard[];
  readonly now: number;
}

/** The documents the filters keep, before the kind filter (its counts are drawn from these). */
function narrowed(m: LibraryModel, byId: ReadonlyMap<string, AccessibleWorkspace>): HomeDocument[] {
  const q = m.query;
  return m.documents.filter((d) => {
    const w = byId.get(d.workspaceId);
    if (!w || d.form === 'kind') return false;
    if (q.space && w.slug !== q.space) return false;
    if (q.folder && !(d.folderId !== null && (m.folders?.find((f) => f.id === q.folder)?.tree ?? [q.folder]).includes(d.folderId))) return false;
    if (q.owner && d.owner !== q.owner) return false;
    if (q.show === 'starred' && !d.starred) return false;
    if (q.show === 'shared' && isOwn(w, m.userId)) return false;
    return true;
  });
}

/** Where a space sits: the scopes above it, root first. */
function scopePath(nav: ShellNav, slug: string, name: string): string[] {
  const s = nav.spaces[slug];
  const byId = new Map(nav.scopes.map((x) => [x.id, x]));
  const out: string[] = [];
  for (let at = byId.get(s?.program ?? s?.scope ?? ''); at && out.length < 6; at = at.parent !== undefined ? byId.get(at.parent) : undefined) out.unshift(at.name);
  // A program that shares its space's name says it once, in the space's own name.
  return out.filter((n, i) => !(i === out.length - 1 && n.toLowerCase() === name.toLowerCase()));
}

function card(w: AccessibleWorkspace, d: HomeDocument, m: LibraryModel, folders: readonly WorkspaceFolder[] | undefined): string {
  const url = docUrl(w, d);
  const pictured = d.hasThumb && d.form !== 'roadmap';
  const thumb = pictured ? `<img src="${url}/thumb.svg" alt="" loading="lazy" decoding="async">` : `<span class="lc-mark">${ico(FORM_ICON[d.form], 28)}</span>`;
  const who = d.author ?? d.owner;
  const held = partsLabel(d.form, d.parts);
  const del = mayDeleteDocument({ userId: m.userId, admin: m.admin }, w, d.createdBy);
  return `<li class="lc"><a class="cover" href="${url}" aria-label="Open ${escapeHtml(d.name)}"></a><div class="lc-thumb${pictured ? '' : ' none'}">${thumb}${statusPill(d)}</div>
<div class="lc-body"><span class="lc-name">${ico(FORM_ICON[d.form], 14)}<span title="${escapeHtml(d.name)}">${escapeHtml(d.name)}</span></span><span class="lc-path">${escapeHtml(w.slug)}/${escapeHtml(d.slug)}</span><span class="lc-foot">${who ? `${personFace(who, 'sm')}<span class="nm">${escapeHtml(who.split(/\s+/)[0]!)}</span>` : ''}<span title="${clockOf(d.updatedAt)}">${when(d.updatedAt, m.now)}</span>${held ? `<span class="hide-s">${escapeHtml(held)}</span>` : ''}</span></div>
<div class="lc-acts">${moreMenu(d, folders, del, w.kind === 'area' && w.owner_user_id === m.userId)}${starButton(d)}</div></li>`;
}

function row(w: AccessibleWorkspace, d: HomeDocument, m: LibraryModel, folders: readonly WorkspaceFolder[] | undefined): string {
  const url = docUrl(w, d);
  const who = d.author ?? d.owner;
  const del = mayDeleteDocument({ userId: m.userId, admin: m.admin }, w, d.createdBy);
  return `<li class="lr"><a class="lr-main" href="${url}"><span class="lr-ico">${ico(FORM_ICON[d.form], 14)}</span><span class="lr-name">${escapeHtml(d.name)}</span><span class="lr-path hide-s">${escapeHtml(w.slug)}/${escapeHtml(d.slug)}</span><span class="lr-held hide-s">${escapeHtml(partsLabel(d.form, d.parts))}</span>${statusPill(d)}<span class="lr-who hide-s">${who ? personFace(who, 'sm') : ''}</span><span class="lr-when" title="${clockOf(d.updatedAt)}">${when(d.updatedAt, m.now)}</span></a>${moreMenu(d, folders, del, w.kind === 'area' && w.owner_user_id === m.userId)}${starButton(d)}</li>`;
}

/** One space's documents under its head: its tile, name, where it sits, how many, and the way into it. */
function group(w: AccessibleWorkspace, docs: readonly HomeDocument[], m: LibraryModel): string {
  const author = w.role === 'author';
  const folders = author && m.query.space === w.slug ? (m.folders ?? []) : author ? [] : undefined;
  const name = spaceName(w, m.userId);
  const path = scopePath(m.nav, w.slug, name);
  const head = `<div class="lg-head">${spaceTile({ slug: w.slug, name })}<h2><a href="/w/${encodeURIComponent(w.slug)}">${escapeHtml(name)}</a></h2>${path.length ? `<span class="lg-path hide-s">${path.map(escapeHtml).join(` ${ico('right', 10)} `)}</span>` : ''}<span class="lg-ct">${plural(docs.length, 'document')}</span><span class="sp"></span><a class="btn sm" href="/w/${encodeURIComponent(w.slug)}">Open space</a></div>`;
  const add = author && m.query.layout === 'grid' ? `<li class="lc lc-new"><button type="button" data-new-doc="${escapeHtml(w.slug)}">${ico('plus', 16)}<span><b>New document</b><span>in ${escapeHtml(name)}</span></span></button></li>` : '';
  const items = m.query.layout === 'list' ? `<ul class="lrows">${docs.map((d) => row(w, d, m, folders)).join('')}</ul>` : `<ul class="lcards">${docs.map((d) => card(w, d, m, folders)).join('')}${add}</ul>`;
  return `<section class="lgroup" aria-label="${escapeHtml(name)}">${head}${items}</section>`;
}

/** Starred: the starred documents and spaces as small tiles, one star for any kind of thing. */
function starredStrip(m: LibraryModel, byId: ReadonlyMap<string, AccessibleWorkspace>): string {
  const bySlug = new Map(m.workspaces.map((w) => [w.slug, w]));
  const spaces = m.starredSpaces.map((s) => bySlug.get(s)).filter((w): w is AccessibleWorkspace => w !== undefined);
  const docs = m.documents.filter((d) => d.starred && byId.has(d.workspaceId) && d.form !== 'kind');
  const n = spaces.length + docs.length;
  if (!n) return '';
  const tiles = [
    ...docs.slice(0, 8).map((d) => {
      const w = byId.get(d.workspaceId)!;
      return `<a class="st" href="${docUrl(w, d)}">${ico(FORM_ICON[d.form], 14)}<span><b>${escapeHtml(d.name)}</b><span>${escapeHtml(FORM_WORD[d.form as LibraryForm] ?? 'Document')} in ${escapeHtml(spaceName(w, m.userId))}</span></span></a>`;
    }),
    ...spaces.slice(0, 8).map((w) => `<a class="st" href="/w/${encodeURIComponent(w.slug)}">${spaceTile({ slug: w.slug, name: spaceName(w, m.userId) })}<span><b>${escapeHtml(spaceName(w, m.userId))}</b><span>Space</span></span></a>`),
  ].join('');
  const all = docs.length ? `<a class="link" href="${libraryHref(m.query, { show: 'starred' })}">Starred documents</a>` : '';
  return `<section class="lstar" aria-labelledby="lstar-h"><div class="lstar-h">${ico('star', 14)}<h2 id="lstar-h">Starred</h2><span class="ct">${n}</span><span class="hint hide-s">one star for any kind of thing</span><span class="sp"></span>${all}</div><div class="lstar-row">${tiles}</div></section>`;
}

/** The narrowed space's folders: every document, each folder, and for an author a new one, a rename, and a removal. */
function folderBar(m: LibraryModel, w: AccessibleWorkspace, count: number): string {
  const folders = m.folders ?? [];
  const author = w.role === 'author';
  if (!folders.length && !author) return '';
  const api = `/api/v1/workspaces/${encodeURIComponent(w.slug)}/folders`;
  const chip = (href: string, label: string, n: number, on: boolean): string => `<a class="chip${on ? ' on' : ''}" href="${escapeHtml(href)}"${on ? ' aria-current="page"' : ''}>${label}<span class="n">${n}</span></a>`;
  const make = author ? `<details class="new-folder"><summary class="chip">${ico('plus', 13)}New folder</summary><form class="inline-form" data-submit="${api}" data-next="${escapeHtml(libraryHref(m.query, { folder: undefined }))}"><input class="field" name="name" maxlength="80" placeholder="Folder name" aria-label="Folder name" required><button class="btn primary sm">Make it</button></form></details>` : '';
  const current = folders.find((f) => f.id === m.query.folder);
  const manage = author && current ? `<div class="folder-manage"><form class="inline-form" data-submit="${api}/${encodeURIComponent(current.id)}" data-method="PATCH"><input class="field" name="name" maxlength="80" value="${escapeHtml(current.name)}" aria-label="Folder name" required><button class="btn sm">Rename</button></form><button class="btn ghost sm" type="button" data-delete="${api}/${encodeURIComponent(current.id)}" data-next="${escapeHtml(libraryHref(m.query, { folder: undefined }))}">${ico('trash', 14)}Remove folder</button><span class="f-hint">Removing a folder keeps its documents in the space.</span></div>` : '';
  return `<div class="folders"><div class="folder-chips" role="group" aria-label="Folders">${chip(libraryHref(m.query, { folder: undefined }), `${ico('grid', 13)}Every document`, count, !m.query.folder)}${folders.map((f) => chip(libraryHref(m.query, { folder: f.id }), `${ico('layers', 13)}${escapeHtml(f.name)}`, f.count, f.id === m.query.folder)).join('')}${make}</div>${manage}</div>`;
}

/** The filter row: the kinds with their counts, then space, owner, and what to show. */
function filters(m: LibraryModel, kept: readonly HomeDocument[], byId: ReadonlyMap<string, AccessibleWorkspace>): string {
  const q = m.query;
  const count = (f: LibraryForm): number => kept.filter((d) => d.form === f).length;
  const kinds = segmented('Type', [{ label: `All ${kept.length}`, href: libraryHref(q, { kind: undefined }), pressed: !q.kind }, ...LIBRARY_FORMS.filter((f) => count(f) || q.kind === f).map((f) => ({ label: `${FORM_WORD[f]} ${count(f)}`, icon: FORM_ICON[f], href: libraryHref(q, { kind: f }), pressed: q.kind === f }))]);
  const spaces = [...new Set(m.documents.filter((d) => d.form !== 'kind').map((d) => d.workspaceId))].map((id) => byId.get(id)).filter((w): w is AccessibleWorkspace => w !== undefined).sort((a, b) => spaceName(a, m.userId).localeCompare(spaceName(b, m.userId)));
  const owners = [...new Set(m.documents.map((d) => d.owner).filter((o): o is string => Boolean(o)))].sort((a, b) => a.localeCompare(b));
  const spaceMenu = spaces.length > 1 || q.space ? menuButton({ label: `Space: ${q.space ? escapeLabel(spaces.find((w) => w.slug === q.space), m.userId) : 'Any'}`, ariaLabel: 'Space', align: 'right', items: [{ label: 'In any space', href: libraryHref(q, { space: undefined }), checked: !q.space }, ...spaces.map((w) => ({ label: spaceName(w, m.userId), href: libraryHref(q, { space: w.slug }), checked: q.space === w.slug }))] }) : '';
  const ownerMenu = owners.length > 1 || q.owner ? menuButton({ label: `Owner: ${q.owner ?? 'Anyone'}`, ariaLabel: 'Owner', align: 'right', items: [{ label: 'Owned by anyone', href: libraryHref(q, { owner: undefined }), checked: !q.owner }, ...owners.map((o) => ({ label: o, href: libraryHref(q, { owner: o }), checked: q.owner === o }))] }) : '';
  const showMenu = menuButton({ label: `Show: ${q.show === 'starred' ? 'Starred' : q.show === 'shared' ? 'Shared with me' : 'Everything'}`, ariaLabel: 'Show', align: 'right', items: [{ label: 'Every document', href: libraryHref(q, { show: undefined }), checked: !q.show }, { label: 'Starred', href: libraryHref(q, { show: 'starred' }), checked: q.show === 'starred' }, { label: 'Shared with me', href: libraryHref(q, { show: 'shared' }), checked: q.show === 'shared' }] });
  return `<div class="lfilters">${kinds}<span class="sp"></span>${spaceMenu}${ownerMenu}${showMenu}</div>`;
}

const escapeLabel = (w: AccessibleWorkspace | undefined, userId: string): string => (w ? spaceName(w, userId) : 'Any');

/** The page body and its title. */
export function libraryBody(m: LibraryModel): { title: string; body: string } {
  const byId = new Map(m.workspaces.map((w) => [w.id, w]));
  const q = m.query;
  const kept = narrowed(m, byId);
  const shown = q.kind ? kept.filter((d) => d.form === q.kind) : kept;
  const sorted = q.sort === 'name' ? [...shown].sort((a, b) => a.name.localeCompare(b.name)) : shown;
  const all = m.documents.filter((d) => d.form !== 'kind' && byId.has(d.workspaceId));
  const spaceCount = new Set(all.map((d) => d.workspaceId)).size;
  const here = q.space ? m.workspaces.find((w) => w.slug === q.space) : undefined;
  const writable = here?.role === 'author' ? here : m.workspaces.find((w) => w.role === 'author' && isMine(w, m.userId)) ?? m.workspaces.find((w) => w.role === 'author');
  const display = displayPop('lib-display', `<div class="dp-row"><span class="caps">Sort</span>${segmented('Sort', [{ label: 'Last changed', icon: 'clock', href: libraryHref(q, { sort: 'recent' }), pressed: q.sort === 'recent' }, { label: 'Name', icon: 'sort', href: libraryHref(q, { sort: 'name' }), pressed: q.sort === 'name' }])}</div><div class="dp-row"><span class="caps">Layout</span>${segmented('Layout', [{ label: 'Cards', icon: 'grid', href: libraryHref(q, { layout: 'grid' }), pressed: q.layout === 'grid' }, { label: 'List', icon: 'list', href: libraryHref(q, { layout: 'list' }), pressed: q.layout === 'list' }])}</div>`);
  const newDoc = writable ? `<button type="button" class="btn sm" data-new-doc="${escapeHtml(writable.slug)}">${ico('plus', 14)}New document</button>` : '';
  // Narrowed to a space, the Library carries what its Docs did: download every document, and for an author, import a drawing.
  const spaceActs = here ? `<a class="btn sm" href="/api/v1/workspaces/${encodeURIComponent(here.slug)}/export" download>${ico('export', 14)}Download all</a>${here.role === 'author' ? `<a class="btn sm" href="/import/${encodeURIComponent(here.slug)}">${ico('import', 14)}Import</a>` : ''}` : '';
  const inHere = here ? all.filter((d) => d.workspaceId === here.id).length : 0;
  const head = pageHeader({ tile: { form: here ? 'docs' : 'library' }, title: here ? 'Docs' : 'Library', sub: here ? [`${plural(inHere, 'document')} in ${escapeHtml(spaceName(here, m.userId))}`, `<a class="link" href="/library">Every space</a>`] : [`${plural(all.length, 'document')} you can see`, spaceCount > 1 ? `in ${plural(spaceCount, 'space')}` : ''], actions: `${spaceActs}${newDoc}${display}` });
  const filtered = Boolean(q.kind || q.space || q.owner || q.show || q.folder);
  const groups: string[] = [];
  const order: AccessibleWorkspace[] = [];
  const bySpace = new Map<string, HomeDocument[]>();
  for (const d of sorted) {
    const list = bySpace.get(d.workspaceId);
    if (list) list.push(d);
    else {
      bySpace.set(d.workspaceId, [d]);
      order.push(byId.get(d.workspaceId)!);
    }
  }
  // Your own space first, then by name, so the groups stay put as documents change.
  order.sort((a, b) => Number(isMine(b, m.userId)) - Number(isMine(a, m.userId)) || spaceName(a, m.userId).localeCompare(spaceName(b, m.userId)));
  for (const w of order) groups.push(group(w, bySpace.get(w.id)!, m));
  const empty = !all.length
    ? `<div class="lempty"><b>No documents yet.</b><p>Diagrams, pages, decks, and roadmaps show up here. Your agent can make one.</p>${writable ? `<button type="button" class="btn primary" data-new-doc="${escapeHtml(writable.slug)}">${ico('plus', 14)}New document</button>` : ''}</div>`
    : `<div class="lempty"><b>${q.show === 'starred' ? 'No starred documents here.' : q.show === 'shared' ? 'Nothing shared with you here.' : 'Nothing matches these filters.'}</b><p>${q.show === 'starred' ? 'Star a document from its card and it stays here, and in Starred in the Spaces panel.' : 'Try another kind or space.'}</p><a class="btn sm" href="/library">Show everything</a></div>`;
  const folderRow = here ? folderBar(m, here, m.documents.filter((d) => d.workspaceId === here.id && d.form !== 'kind').length) : '';
  const title = q.show === 'starred' ? 'Starred' : q.show === 'shared' ? 'Shared with you' : here ? `${spaceName(here, m.userId)} documents` : 'Library';
  const body = `<div class="libpage">${head}${filters(m, kept, byId)}${filtered ? '' : starredStrip(m, byId)}${filtered ? '' : bundleStrip(m.bundles ?? [])}${folderRow}${groups.length ? groups.join('') : empty}</div><div class="toast toast-float" id="toast" role="status" hidden><span></span></div>`;
  return { title, body };
}

/** "+ New document" opens create on a diagram in the space it names. */
export const LIBRARY_PAGE_SCRIPT = `document.addEventListener('click',function(e){var b=e.target.closest('[data-new-doc]');if(!b||!window.vtCreate)return;e.preventDefault();window.vtCreate({form:'diagram',space:b.getAttribute('data-new-doc')})});`;
