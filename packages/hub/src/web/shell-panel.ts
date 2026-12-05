/**
 * The Spaces panel beside the rail (VAN-5017): the reader's own space;
 * Starred (their favorite spaces and the organization's pins, VAN-5012,
 * dragged to order them) with the starred documents under them; then every
 * space they may open, flat under one heading per scope (shell-groups.ts),
 * each heading the scope's team space; then what they hid. The open space
 * shows its lines: Room, its Boards (one per kind, folded), Goals, Records, Standard, Docs, Jobs, and its other parts
 * folded under More. At its foot, a new team workspace and how to connect
 * an agent.
 */
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { familyFor } from './people-faces.ts';
import { agentBox } from './agent-box.ts';
import { favoriteList, type Favorite } from '../favorites/list.ts';
import type { FrameNode, FrameOptions, FrameWorkspace } from './frame.ts';
import type { ShellSpace } from './shell-data.ts';
import { panelGroups, type PanelGroup } from './shell-groups.ts';
import { personFace } from './grammar.ts';
import { AREA_NAME } from '../areas/words.ts';
import type { DocumentForm } from '../documents/form.ts';
import { ONE_PER_SPACE } from '../tracking/kind-words.ts';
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
}

function line(icon: string, label: string, href: string, on: boolean, ct?: number | string, extra = ''): string {
  return `<a class="nv" href="${esc(href)}"${cur(on)}>${icon}<span class="t">${label}</span>${ct !== undefined ? `<span class="ct">${esc(String(ct))}</span>` : ''}</a>${extra}`;
}

/** A kind's name inside its own space: the space's name taken off its front, the rest capitalized. */
export function shortKind(kind: string, space: string): string {
  const rest = kind.toLowerCase().startsWith(`${space.toLowerCase()} `) ? kind.slice(space.length + 1).trim() : kind;
  return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : kind;
}

/** The open space's lines. */
function spaceLines(c: Ctx, w: FrameWorkspace, s: ShellSpace | undefined, inner = ''): string {
  const base = `/w/${encodeURIComponent(w.slug)}`;
  const tab = (t: string, more = ''): string => `${base}?tab=${t}${more}`;
  const n = c.node;
  // Inside the space, a kind reads by its job when the space keeps one kind for it (VAN-3103), else by its name without the space's own.
  const kindLabel = (k: ShellSpace['kinds'][number]): string => `<span class="key">${esc(k.prefix)}</span>${esc((k.job && ONE_PER_SPACE[k.job]) ?? shortKind(k.name, w.name))}`;
  // Goals are not work (VAN-3085): their kinds leave the Boards for one Goals line.
  const kinds = (s?.kinds ?? []).filter((k) => !k.goal);
  const goals = (s?.kinds ?? []).filter((k) => k.goal);
  const regs = s?.registries ?? [];
  let h = line(ico('layers', 14), 'Room', base, n === 'room');
  // The journal is a main line of a space that keeps one, never under More (VAN-2025).
  if (s?.journal) h += line(ico('clock', 14), 'Journal', tab('journal'), n === 'part:journal');
  if (kinds.length === 1) h += line(ico('board', 14), kindLabel(kinds[0]!), tab('work', `&kind=${encodeURIComponent(kinds[0]!.prefix)}`), n === 'work' || n === `work:${kinds[0]!.prefix}`, kinds[0]!.count);
  else if (kinds.length > 1) {
    // Boards folds like More, open while the page is one of them.
    const onBoard = n === 'work' || kinds.some((k) => n === `work:${k.prefix}`);
    const rows = kinds.map((k) => line('', kindLabel(k), tab('work', `&kind=${encodeURIComponent(k.prefix)}`), n === `work:${k.prefix}`, k.count)).join('');
    h += `<details class="tn tn-more"${onBoard ? ' open' : ''}><summary class="nv">${ico('right', 12).replace('<svg', '<svg class="tw"')}${ico('board', 14)}<span class="t">Boards</span><span class="ct">${kinds.length}</span></summary><div class="tree">${rows}${line('', 'All boards', tab('work'), n === 'work')}</div></details>`;
  }
  // A personal space's Goals line is its owner's goals in every workspace (VAN-3108), so it shows with no goal kind of its own and counts none.
  if (goals.length || s?.personal) h += line(ico('target', 14), 'Goals', `${base}/goals`, n === 'goals' || goals.some((k) => n === `work:${k.prefix}`), s?.personal ? undefined : goals.reduce((t, k) => t + k.count, 0));
  const seal = '<span class="seal" aria-hidden="true"></span>';
  const records = (prefix?: string): string => `${base}/records${prefix ? `?registry=${encodeURIComponent(prefix)}` : ''}`;
  if (regs.length === 1) h += line(seal, `Records <span class="key">${esc(regs[0]!.prefix)}</span>`, records(), n === 'records' || n === `records:${regs[0]!.prefix}`, regs[0]!.count);
  else if (regs.length > 1) h += line(seal, 'Records', records(), n === 'records', undefined, `<div class="tree">${regs.map((r) => line('', `<span class="key">${esc(r.prefix)}</span>${esc(r.name)}`, records(r.prefix), n === `records:${r.prefix}`, r.count)).join('')}</div>`);
  if (s?.standard !== undefined) h += line(ico('standard', 14), 'Standard', `${base}/standard`, n === 'standard', `ed. ${s.standard}`);
  // Docs opens the space's documents in the Library; the ones the reader starred ride in Starred.
  h += line(ico('book', 14), 'Docs', `/library?space=${encodeURIComponent(w.slug)}`, n === 'docs', w.count || undefined);
  // Every space shows its jobs where people work (VAN-3112), with how many are on.
  h += line(ico('play', 14), 'Jobs', `${base}/jobs`, n === 'jobs', s?.jobs ? `${s.jobs.on} on` : undefined);
  h += inner;
  const parts: [string, string][] = [
    ...(kinds.length ? ([['runs', 'Runs'], ['analytics', 'Analytics']] as [string, string][]) : []),
    // Its members, connectors, publications, and activity are its settings, under the Settings nav (settings-nav.ts).
    ['settings', 'Settings'],
  ];
  const inMore = parts.some(([t]) => n === `part:${t}`);
  h += `<details class="tn tn-more"${inMore ? ' open' : ''}><summary class="nv">${ico('right', 12).replace('<svg', '<svg class="tw"')}<span class="t">More</span></summary><div class="tree">${parts.map(([t, label]) => line('', label, t === 'runs' ? `/floor?space=${encodeURIComponent(w.slug)}` : t === 'settings' ? `/settings/spaces/${encodeURIComponent(w.slug)}` : tab(t), n === `part:${t}`)).join('')}</div></details>`;
  if (s?.author) h += `<button type="button" class="nv add" data-create data-create-space="${esc(w.slug)}">${ico('plus', 14)}<span class="t">Add</span></button>`;
  return `<div class="tree">${h}</div>`;
}

/** The panel with no line lit: the person's own lines while the page is in their area. */
function quiet(c: Ctx): Ctx {
  const { node: _node, ...rest } = c;
  return rest;
}

/** The restricted area's line among its person's own (VAN-2025): shown only while their space or the area is open, and its own lines under it while it is open. */
function areaLine(c: Ctx, area: FrameWorkspace, open: boolean): string {
  return `${line(ico('lock', 14), AREA_NAME, `/w/${encodeURIComponent(area.slug)}`, open && c.node === undefined)}${open ? spaceLines(c, area, c.spaces[area.slug]) : ''}`;
}

/** The act beside a space that puts it out of sight, or brings it back. */
function hideButton(slug: string, name: string, hidden: boolean): string {
  const label = esc(`${hidden ? 'Show' : 'Hide'} ${name}${hidden ? ' in your Spaces' : ' from your Spaces'}`);
  return `<button type="button" class="sp-act sp-hide" data-space-act="${hidden ? 'show' : 'hide'}" data-space-slug="${esc(slug)}" aria-label="${label}" title="${label}">${ico(hidden ? 'eye' : 'eyeoff', 14)}</button>`;
}

/** A space's row with its acts, then its lines when it is the open space; `lead` draws in place of its tile. */
function spaceRow(c: Ctx, w: FrameWorkspace, opts: { readonly cls?: string; readonly lead?: string; readonly label?: string; readonly hidden?: boolean; readonly area?: FrameWorkspace } = {}): string {
  const inArea = opts.area !== undefined && c.open === opts.area.slug;
  const open = c.open === w.slug || inArea;
  const star = c.o.user.favorites && !opts.hidden ? starButton(w.slug, w.name, c.favs.get(w.slug), c.hidden.has(w.slug)) : '';
  const hide = opts.lead === undefined ? hideButton(w.slug, w.name, opts.hidden === true) : '';
  const name = opts.label ?? w.name;
  const row = `<div class="side-row${star && hide ? ' two' : ''}"><a class="nv sp-row${opts.cls ? ` ${opts.cls}` : ''}" href="/w/${encodeURIComponent(w.slug)}" title="${esc(name)}"${cur(c.open === w.slug && c.node === undefined)}>${opts.lead ?? spaceTile(w)}<span class="t">${esc(name)}</span></a>${hide}${star}</div>`;
  return `${row}${open ? spaceLines(inArea ? quiet(c) : c, w, c.spaces[w.slug], opts.area ? areaLine(c, opts.area, inArea) : '') : ''}`;
}

const SCOPE_ICON = { organization: 'org', department: 'users', team: 'users' } as const;

/** One heading and the spaces under it: the heading is the scope's team space, or plain when it has none in sight. */
function group(c: Ctx, g: PanelGroup): string {
  const name = g.scope?.name ?? 'Other spaces';
  const head = g.head
    ? spaceRow(c, g.head, { cls: 'sp-head', label: name })
    : `<div class="spx-scope" title="${esc(name)}">${ico(SCOPE_ICON[g.scope?.kind as keyof typeof SCOPE_ICON] ?? 'spaces', 14)}<span class="t">${esc(name)}</span></div>`;
  return `<div class="spx-grp">${head}${g.rows.length ? `<div class="grp-rows">${g.rows.map((w) => spaceRow(c, w)).join('')}</div>` : ''}</div>`;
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
  const c: Ctx = { o, ...(open ? { open } : {}), ...(node ? { node } : {}), spaces: nav?.spaces ?? {}, favs, hidden: new Set(state?.setting.hideable ? state.own.hidden : []) };
  const hand = nav?.prefs['spaces.hidden'] ?? { hide: [], show: [] };
  const p = panelGroups(o.workspaces, c.spaces, nav?.scopes ?? [], hand, open);
  // The restricted area is a part of the reader's own space (VAN-2025): it rides under it, never under a heading.
  const you = p.yours ? spaceRow(c, p.yours, { cls: 'sp-you', lead: personFace(o.user.name, 'sm'), label: 'Your space', ...(p.area ? { area: p.area } : {}) }) : '';
  const out = p.hidden.length
    ? `<details class="tn spx-hidden"><summary class="nv">${ico('eye', 14)}<span class="t">Show hidden</span><span class="ct">${p.hidden.length}</span></summary><div class="grp-rows">${p.hidden.map((w) => spaceRow(c, w, { hidden: true })).join('')}</div></details>`
    : '';
  const make = o.user.makesWorkspaces
    ? `<details class="new-ws"><summary class="nv">${ico('plus', 14)}<span class="t">New team workspace</span></summary><form data-new-workspace><label class="sr-only" for="new-ws-name">Workspace name</label><input class="field" id="new-ws-name" name="name" maxlength="200" placeholder="Workspace name" autocomplete="off" required><p class="f-hint">You own it. Invite people next.</p><p class="f-hint bad" role="alert" hidden></p><button class="btn primary sm">Make it</button></form></details>`
    : '';
  const agent = `<details class="agent-pop"><summary class="nv">${ico('code', 14)}<span class="t">Connect an agent</span>${ico('chevron', 14)}</summary>${agentBox(o.agents)}</details>`;
  return `<aside class="spaces" id="spaces" aria-label="Spaces" data-spaces-hidden="${esc(JSON.stringify(hand))}"><div class="spx-head"><b>Spaces</b><span class="hint"><kbd>[</kbd> to hide</span><button type="button" class="ib spx-close" data-panel-toggle aria-label="Close Spaces">${ico('close', 14)}</button></div>
<label class="spx-filter">${ico('search', 14)}<input type="search" placeholder="Filter by title" aria-label="Filter spaces by title" data-spaces-filter></label>
${you ? `<nav class="spx-list" aria-label="Your space">${you}</nav>` : ''}${nav?.prefs['panel.starred'] === 'hide' ? '' : starred(c, bySlug)}<nav class="spx-list spx-groups" aria-label="Spaces">${p.groups.map((g) => group(c, g)).join('')}${out}</nav>
<div class="spx-foot">${make}${agent}</div></aside>`;
}
