/**
 * The Spaces panel beside the rail (VAN-5017): Starred (the reader's
 * favorite spaces and the organization's pins, VAN-5012, dragged to order
 * them) with the starred documents under them, then every space the reader may open under its program and team
 * as the scope tree holds them, a mirror under its sister. The open space
 * shows its lines: Room, Work by kind, Records, Docs, and its other parts
 * folded under More. At its foot, a new team workspace and how to connect
 * an agent.
 */
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { familyFor } from './people-faces.ts';
import { agentBox } from './agent-box.ts';
import { favoriteList, type Favorite } from '../favorites/model.ts';
import type { FrameNode, FrameOptions, FrameWorkspace } from './frame.ts';
import type { ShellScope, ShellSpace } from './shell-data.ts';
import type { DocumentForm } from '../documents/form.ts';
import type { IconName } from './icons.ts';

/** The icon each form of document wears, in the panel, the Library, and the document page. */
export const FORM_ICON: Record<DocumentForm, IconName> = { diagram: 'diagram', pages: 'page', deck: 'deck', roadmap: 'road', style: 'gear', kind: 'gear' };

const cur = (on: boolean): string => (on ? ' aria-current="page"' : '');
const esc = escapeHtml;

/** A space's tile: its first letter on its family's tint. */
export function spaceTile(w: Pick<FrameWorkspace, 'slug' | 'name'>): string {
  return `<span class="spacetile fam-${familyFor(w.slug)}" aria-hidden="true">${esc(w.name.replace(/[^\p{L}\p{N}]/gu, '').charAt(0).toUpperCase() || '?')}</span>`;
}

type FavMark = Pick<Favorite, 'pinned' | 'removable'>;
const STAR_LABEL = { add: 'Star {}', remove: 'Unstar {}', hide: 'Hide {} from your Starred', unhide: 'Show {} in your Starred again' } as const;

/** The act beside a space: a star, pressed when it is starred; a pin mark for one the organization pins, a button only when the reader may hide it. */
function starButton(slug: string, name: string, fav: FavMark | undefined, hidden: boolean): string {
  if (fav?.pinned && !fav.removable) return `<span class="sp-act sp-pin" title="Pinned for everyone">${ico('pin', 14)}</span>`;
  const what = fav?.pinned ? 'hide' : hidden ? 'unhide' : fav ? 'remove' : 'add';
  const label = esc(STAR_LABEL[what].replace('{}', name));
  return `<button type="button" class="sp-act sp-star" data-fav-act="${what}" data-fav-slug="${esc(slug)}" aria-pressed="${fav !== undefined}" aria-label="${label}" title="${label}">${ico(fav?.pinned || hidden ? 'pin' : 'star', 14)}</button>`;
}

interface Ctx {
  readonly o: FrameOptions;
  /** The open space and the line lit in it; the space's own row is lit when no line is. */
  readonly open?: string;
  readonly node?: FrameNode;
  readonly spaces: Readonly<Record<string, ShellSpace>>;
  readonly favs: Map<string, FavMark>;
  readonly hidden: ReadonlySet<string>;
  readonly mirrors: ReadonlyMap<string, readonly FrameWorkspace[]>;
}

function line(icon: string, label: string, href: string, on: boolean, ct?: number | string, extra = ''): string {
  return `<a class="nv" href="${esc(href)}"${cur(on)}>${icon}<span class="t">${label}</span>${ct !== undefined ? `<span class="ct">${esc(String(ct))}</span>` : ''}</a>${extra}`;
}

/** The open space's lines. */
function spaceLines(c: Ctx, w: FrameWorkspace, s: ShellSpace | undefined): string {
  const base = `/w/${encodeURIComponent(w.slug)}`;
  const tab = (t: string, more = ''): string => `${base}?tab=${t}${more}`;
  const n = c.node;
  const kindLabel = (k: { prefix: string; name: string }): string => `<span class="key">${esc(k.prefix)}</span>${esc(k.name)}`;
  const kinds = s?.kinds ?? [];
  const regs = s?.registries ?? [];
  let h = line(ico('layers', 14), 'Room', base, n === 'room');
  if (kinds.length === 1) h += line(ico('board', 14), kindLabel(kinds[0]!), tab('work', `&kind=${encodeURIComponent(kinds[0]!.prefix)}`), n === 'work' || n === `work:${kinds[0]!.prefix}`, kinds[0]!.count);
  else if (kinds.length > 1) h += line(ico('board', 14), 'Work', tab('work'), n === 'work', undefined, `<div class="tree">${kinds.map((k) => line('', kindLabel(k), tab('work', `&kind=${encodeURIComponent(k.prefix)}`), n === `work:${k.prefix}`, k.count)).join('')}</div>`);
  const seal = '<span class="seal" aria-hidden="true"></span>';
  const records = (prefix?: string): string => `${base}/records${prefix ? `?registry=${encodeURIComponent(prefix)}` : ''}`;
  if (regs.length === 1) h += line(seal, `Records <span class="key">${esc(regs[0]!.prefix)}</span>`, records(), n === 'records' || n === `records:${regs[0]!.prefix}`, regs[0]!.count);
  else if (regs.length > 1) h += line(seal, 'Records', records(), n === 'records', undefined, `<div class="tree">${regs.map((r) => line('', `<span class="key">${esc(r.prefix)}</span>${esc(r.name)}`, records(r.prefix), n === `records:${r.prefix}`, r.count)).join('')}</div>`);
  if (s?.standard !== undefined) h += line(ico('standard', 14), 'Standard', `${base}/standard`, n === 'standard', `ed. ${s.standard}`);
  const docs = c.o.docs?.length ? `<div class="tree">${c.o.docs.map((d) => line(ico(d.icon, 14), esc(d.name), `${base}/${encodeURIComponent(d.slug)}`, n === `doc:${d.slug}`)).join('')}</div>` : '';
  h += line(ico('book', 14), 'Docs', `/library?space=${encodeURIComponent(w.slug)}`, n === 'docs', w.count || undefined, docs);
  const parts: [string, string][] = [
    ...(kinds.length ? ([['runs', 'Runs'], ['analytics', 'Analytics']] as [string, string][]) : []),
    ...(s?.journal ? ([['journal', 'Journal']] as [string, string][]) : []),
    // Its members, connectors, publications, and activity are its settings, under the Settings nav (settings-nav.ts).
    ['settings', 'Settings'],
  ];
  const inMore = parts.some(([t]) => n === `part:${t}`);
  h += `<details class="tn tn-more"${inMore ? ' open' : ''}><summary class="nv">${ico('right', 12).replace('<svg', '<svg class="tw"')}<span class="t">More</span></summary><div class="tree">${parts.map(([t, label]) => line('', label, t === 'runs' ? `/floor?space=${encodeURIComponent(w.slug)}` : t === 'settings' ? `/settings/spaces/${encodeURIComponent(w.slug)}` : tab(t), n === `part:${t}`)).join('')}</div></details>`;
  if (s?.author) h += `<button type="button" class="nv add" data-create data-create-space="${esc(w.slug)}">${ico('plus', 14)}<span class="t">Add</span></button>`;
  return `<div class="tree">${h}</div>`;
}

/** A space's row with its star, then its lines when it is the open space, then its mirrors. */
function spaceRow(c: Ctx, w: FrameWorkspace): string {
  const open = c.open === w.slug;
  const s = c.spaces[w.slug];
  const mirror = w.mirror ? `<span class="src-mark" title="A live mirror of a Jira project" role="img" aria-label="Live Jira mirror">${ico('jira', 14)}</span>` : '';
  const star = c.o.user.favorites ? starButton(w.slug, w.name, c.favs.get(w.slug), c.hidden.has(w.slug)) : '';
  const row = `<div class="side-row"><a class="nv sp-row" href="/w/${encodeURIComponent(w.slug)}"${cur(open && c.node === undefined)}>${spaceTile(w)}<span class="t">${esc(w.name)}</span>${mirror}</a>${star}</div>`;
  const under = c.mirrors.get(w.slug) ?? [];
  return `${row}${open ? spaceLines(c, w, s) : ''}${under.length ? `<div class="tree">${under.map((m) => spaceRow(c, m)).join('')}</div>` : ''}`;
}

const SCOPE_ICON = { organization: 'org', department: 'users', team: 'users', program: 'program' } as const;

/** The scope tree with each space under the program it serves, else the scope it belongs to; a scope on the way to the open space is open. */
function scopeTree(c: Ctx, scopes: readonly ShellScope[], placed: ReadonlyMap<string, readonly FrameWorkspace[]>): string {
  const kids = new Map<string | undefined, ShellScope[]>();
  const ids = new Set(scopes.map((s) => s.id));
  for (const s of scopes) {
    const up = s.parent !== undefined && ids.has(s.parent) ? s.parent : undefined;
    kids.set(up, [...(kids.get(up) ?? []), s]);
  }
  const holds = (id: string, slug: string | undefined): boolean => slug !== undefined && ((placed.get(id) ?? []).some((w) => w.slug === slug) || (kids.get(id) ?? []).some((k) => holds(k.id, slug)));
  const node = (s: ShellScope): string => {
    const spaces = placed.get(s.id) ?? [];
    const sub = kids.get(s.id) ?? [];
    // A program whose one space shares its name draws the space in its place.
    if (!sub.length && spaces.length === 1 && spaces[0]!.name.toLowerCase() === s.name.toLowerCase()) return spaceRow(c, spaces[0]!);
    const name = s.kind === 'program' && spaces.some((w) => w.name.toLowerCase() === s.name.toLowerCase()) ? `${s.name} program` : s.name;
    const icon = ico(SCOPE_ICON[s.kind as keyof typeof SCOPE_ICON] ?? 'program', 14);
    const open = s.parent === undefined || !ids.has(s.parent) || holds(s.id, c.open);
    return `<details class="tn"${open ? ' open' : ''}><summary class="nv">${ico('right', 12).replace('<svg', '<svg class="tw"')}${icon}<span class="t">${esc(name)}</span></summary><div class="tree">${sub.map(node).join('')}${spaces.map((w) => spaceRow(c, w)).join('')}</div></details>`;
  };
  return (kids.get(undefined) ?? []).map(node).join('');
}

/** Starred: the reader's own favorites in their order, dragged or moved with Alt and an arrow, and the organization's pins. */
function starred(c: Ctx, bySlug: ReadonlyMap<string, FrameWorkspace>): string {
  const state = c.o.user.favorites;
  if (!state) return '';
  const rows = favoriteList(state, new Set(bySlug.keys()))
    .map((f) => {
      const w = bySlug.get(f.slug)!;
      return `<div class="side-row" data-fav="${esc(f.slug)}"${f.pinned ? ' data-pinned' : ' data-own draggable="true"'}><a class="nv sp-row" href="/w/${encodeURIComponent(w.slug)}">${spaceTile(w)}<span class="t">${esc(w.name)}</span></a>${starButton(f.slug, w.name, f, false)}</div>`;
    })
    .join('');
  // One star for any kind of thing: the starred documents sit under the starred spaces, each with its space beside it.
  const stars = c.o.user.shell?.starred ?? [];
  const docs = stars.length ? `<nav class="spx-list" aria-label="Starred documents">${stars.map((d) => `<a class="nv" href="${esc(d.href)}">${ico(FORM_ICON[d.form], 14)}<span class="t">${esc(d.name)} <span class="sub">${esc(d.space)}</span></span></a>`).join('')}</nav>` : '';
  const hidden = esc(state.setting.hideable ? state.own.hidden.join(' ') : '');
  const body = rows ? `<nav class="spx-list" aria-label="Starred" data-favorites data-hidden="${hidden}">${rows}</nav>` : stars.length ? `<div data-favorites data-hidden="${hidden}"></div>` : `<p class="side-hint" data-favorites data-hidden="${hidden}">Star a space or a document to keep it here.</p>`;
  return `<div class="spx-sec">Starred</div>${body}${docs}`;
}

/** The panel, server drawn; `open` is the space the page is in. */
export function spacesPanel(o: FrameOptions, open: string | undefined, node: FrameNode | undefined): string {
  const nav = o.user.shell;
  const state = o.user.favorites;
  const favs = new Map<string, FavMark>();
  const bySlug = new Map(o.workspaces.map((w) => [w.slug, w]));
  if (state) for (const f of favoriteList(state, new Set(bySlug.keys()))) favs.set(f.slug, f);
  const mirrors = new Map<string, FrameWorkspace[]>();
  for (const w of o.workspaces) if (w.sister && bySlug.has(w.sister)) mirrors.set(w.sister, [...(mirrors.get(w.sister) ?? []), w]);
  const c: Ctx = { o, ...(open ? { open } : {}), ...(node ? { node } : {}), spaces: nav?.spaces ?? {}, favs, hidden: new Set(state?.setting.hideable ? state.own.hidden : []), mirrors };
  const scopes = nav?.scopes ?? [];
  const scopeIds = new Set(scopes.map((s) => s.id));
  const placed = new Map<string, FrameWorkspace[]>();
  const loose: FrameWorkspace[] = [];
  for (const w of o.workspaces) {
    if (w.sister && bySlug.has(w.sister)) continue;
    const s = c.spaces[w.slug];
    const at = s?.program !== undefined && scopeIds.has(s.program) ? s.program : s?.scope !== undefined && scopeIds.has(s.scope) ? s.scope : undefined;
    if (at) placed.set(at, [...(placed.get(at) ?? []), w]);
    else loose.push(w);
  }
  const tree = `${scopeTree(c, scopes, placed)}${loose.map((w) => spaceRow(c, w)).join('')}`;
  const make = o.user.makesWorkspaces
    ? `<details class="new-ws"><summary class="nv">${ico('plus', 14)}<span class="t">New team workspace</span></summary><form data-new-workspace><label class="sr-only" for="new-ws-name">Workspace name</label><input class="field" id="new-ws-name" name="name" maxlength="200" placeholder="Workspace name" autocomplete="off" required><p class="f-hint">You own it. Invite people next.</p><p class="f-hint bad" role="alert" hidden></p><button class="btn primary sm">Make it</button></form></details>`
    : '';
  const agent = `<details class="agent-pop"><summary class="nv">${ico('code', 14)}<span class="t">Connect an agent</span>${ico('chevron', 14)}</summary>${agentBox(o.agents)}</details>`;
  return `<aside class="spaces" id="spaces" aria-label="Spaces"><div class="spx-head"><b>Spaces</b><span class="hint"><kbd>[</kbd> to hide</span><button type="button" class="ib spx-close" data-panel-toggle aria-label="Close Spaces">${ico('close', 14)}</button></div>
<label class="spx-filter">${ico('search', 14)}<input type="search" placeholder="Filter by title" aria-label="Filter spaces by title" data-spaces-filter></label>
${nav?.prefs['panel.starred'] === 'hide' ? '' : starred(c, bySlug)}<div class="spx-sec">${scopes.length ? 'Scopes and spaces' : 'Spaces'}</div><nav class="spx-list" aria-label="Spaces">${tree}</nav>
<div class="spx-foot">${make}${agent}</div></aside>`;
}
