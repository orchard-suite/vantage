/**
 * The object grammar every hub page draws with (VAN-5017): the key chip,
 * the mark tile and page header, faces for people, agents, other systems
 * and nobody, the menu button, the segmented control, the hover card a key
 * chip opens, the peek beside a list, and the Display popover's container.
 * The styles are look-grammar.ts and the behavior grammar-script.ts; the
 * ring and the seal stay in marks.ts. GRAMMAR.md says when to use each.
 */
import { escapeHtml } from './html.ts';
import { ico, type IconName } from './icons.ts';
import { familyFor, initials } from './people-faces.ts';
import { nameOf, nameShow } from './people.ts';
import { ring, seal } from './marks.ts';
import type { Row } from '../tracking/read.ts';

const attr = (s: string): string => escapeHtml(s);

/** What a key chip's hover card says: the thing's title, its mark, and a short line under it. */
export interface KeyCard {
  readonly title?: string;
  /** The item's ring class, or a record's seal status. */
  readonly mark?: { readonly ring: Row['class'] | 'proposed' } | { readonly seal: 'proposed' | 'accepted' | 'superseded' | 'deprecated' | 'declined' };
  readonly line?: string;
}

/**
 * A key chip: the key in monospace, muted, never broken across lines, and
 * always a link. A key with no page of its own links to the search for it.
 * With a card, hovering or focusing it opens its hover card.
 */
export function keyChip(key: string, href?: string, card?: KeyCard): string {
  const to = href ?? `/search?q=${encodeURIComponent(key)}`;
  const c = card?.title ? ` data-card-title="${attr(card.title)}"${card.line ? ` data-card-line="${attr(card.line)}"` : ''}${card.mark ? ` data-card-mark="${attr('ring' in card.mark ? `ring ${card.mark.ring}` : `seal ${card.mark.seal}`)}"` : ''}` : '';
  return `<a class="key" href="${attr(to)}"${c}>${escapeHtml(key)}</a>`;
}

/** The forms a page header's 28px tile shows. */
export type Tile =
  | { readonly form: 'work' | 'records' | 'standard' | 'exception' | 'docs' | 'desk' | 'floor' | 'library' | 'search' | 'settings' }
  | { readonly form: 'space'; readonly name: string; readonly slug: string; readonly letter?: string }
  | { readonly form: 'item'; readonly ring: Row['class'] | 'proposed' }
  | { readonly form: 'record'; readonly seal: 'proposed' | 'accepted' | 'superseded' | 'deprecated' | 'declined' }
  | { readonly form: 'person'; readonly who: string }
  | { readonly form: 'agent'; readonly label: string; readonly live?: boolean }
  /** A page with no form of its own (a settings section): its icon. */
  | { readonly form: 'icon'; readonly icon: IconName };

const TILE_ICON: Record<string, IconName> = { work: 'board', records: 'record', standard: 'standard', exception: 'shield', docs: 'book', desk: 'desk', floor: 'floor', library: 'book', search: 'search', settings: 'gear' };

/** The 28px mark tile at the head of a page: an icon by form, a space's letter, a ring, a seal, or a face. */
export function markTile(t: Tile): string {
  switch (t.form) {
    case 'space':
      return `<span class="ptile space fam-${familyFor(t.slug)}" aria-hidden="true">${escapeHtml((t.letter ?? t.name.replace(/[^\p{L}\p{N}]/gu, '').charAt(0)).toUpperCase())}</span>`;
    case 'item':
      return `<span class="ptile" aria-hidden="true">${ring(t.ring)}</span>`;
    case 'record':
      return `<span class="ptile" aria-hidden="true">${seal(t.seal)}</span>`;
    case 'person':
      return `<span class="ptile face" aria-hidden="true">${personFace(t.who, 'lg')}</span>`;
    case 'agent':
      return `<span class="ptile face" aria-hidden="true">${agentFace(t.label, t.live ?? false, 'lg')}</span>`;
    case 'icon':
      return `<span class="ptile" aria-hidden="true">${ico(t.icon, 16)}</span>`;
    default:
      return `<span class="ptile" aria-hidden="true">${ico(TILE_ICON[t.form]!, 16)}</span>`;
  }
}

export interface PageHeader {
  readonly tile: Tile;
  /** The title, as text. */
  readonly title: string;
  /** The larger title, for a landing (a space, the Desk). */
  readonly large?: boolean;
  /** The one subtitle line: each part HTML, set apart by gaps, never by dots. */
  readonly sub?: readonly string[];
  /** Buttons at the right, HTML. */
  readonly actions?: string;
}

/** A page's header: its mark tile, its title in the display face, one subtitle line, and its actions. */
export function pageHeader(h: PageHeader): string {
  const sub = h.sub?.filter(Boolean).length ? `<div class="psub">${h.sub.filter(Boolean).map((s) => `<span>${s}</span>`).join('')}</div>` : '';
  return `<header class="phead">${markTile(h.tile)}<h1${h.large ? ' class="l"' : ''}>${escapeHtml(h.title)}</h1>${sub}${h.actions ? `<div class="pacts">${h.actions}</div>` : ''}</header>`;
}

export type FaceSize = 'sm' | 'md' | 'lg';
const sized = (size: FaceSize): string => (size === 'md' ? '' : ` ${size}`);

/** A person's round face: their initials on their family's tint, their name on hover. */
export function personFace(raw: string, size: FaceSize = 'md'): string {
  const name = nameOf(raw);
  return `<span class="avatar face fam-${familyFor(name)}${sized(size)}" title="${attr(name)}" role="img" aria-label="${attr(name)}"><span aria-hidden="true">${escapeHtml(initials(name))}</span></span>`;
}

/** An agent's two lowercase letters: the first two of its program word, "vantage on a laptop" is va. */
export function agentLetters(label: string): string {
  const word = label.trim().split(/[\s·@/:-]+/)[0] ?? '';
  return (word.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2) || 'ag').toLowerCase();
}

/** An agent's square face with its two lowercase letters; a dot while it works. */
export function agentFace(label: string, live = false, size: FaceSize = 'md'): string {
  return `<span class="ag-face fam-${familyFor(agentLetters(label))}${sized(size)}${live ? ' live' : ''}" title="${attr(label)}" role="img" aria-label="${attr(label)}"><span aria-hidden="true">${escapeHtml(agentLetters(label))}</span></span>`;
}

/** Another system (Orrery, GitHub, Jira, Dispatch): a square outline with two capitals. */
export function systemFace(name: string, size: FaceSize = 'md'): string {
  return `<span class="sysface${sized(size)}" title="${attr(name)}" role="img" aria-label="${attr(name)}"><span aria-hidden="true">${escapeHtml(initials(name))}</span></span>`;
}

/** No one: a dashed empty face. */
export function nobodyFace(size: FaceSize = 'md'): string {
  return `<span class="face-none${sized(size)}" title="Nobody" aria-hidden="true"></span>`;
}

/** "Nobody", with its face: what a page says where no one owns or holds a thing. */
export function nobody(size: FaceSize = 'sm'): string {
  return `<span class="who-line">${nobodyFace(size)}<span class="nobody">Nobody</span></span>`;
}

/**
 * A person with their face and name, for rows and properties: the full
 * name, the first name, or the face alone, as the reader set it (their
 * `names.show` preference); the face alone keeps the name for a reader.
 */
export function personLine(raw: string, size: FaceSize = 'sm'): string {
  const name = nameOf(raw);
  const show = nameShow();
  const text = show === 'face' ? `<span class="sr-only">${escapeHtml(name)}</span>` : `<span>${escapeHtml(show === 'first' ? (name.split(/\s+/)[0] ?? name) : name)}</span>`;
  return `<span class="who-line">${personFace(raw, size)}${text}</span>`;
}

export interface MenuItem {
  readonly label: string;
  /** A link the item opens; else it is a choice the menu reports with its value. */
  readonly href?: string;
  readonly value?: string;
  /** The current choice of a menu that picks one. */
  readonly checked?: boolean;
  readonly icon?: IconName;
  /** A mark drawn before the label in place of an icon, as HTML: a person's face, an agent's. */
  readonly lead?: string;
}

/**
 * A menu button: bordered, with a chevron, that opens a role=menu popover.
 * Never a native select. A pick of a choice sets the label, closes the menu,
 * and fires `vt-pick` on the `.select` with `detail.value`.
 */
export function menuButton(o: { readonly label: string; readonly items: readonly MenuItem[]; readonly name?: string; readonly ariaLabel?: string; readonly align?: 'left' | 'right' }): string {
  const pick = o.items.some((i) => i.checked !== undefined);
  const items = o.items
    .map((i) => {
      const icon = i.lead ?? (i.icon ? ico(i.icon, 14) : '');
      if (i.href) return `<a role="menuitem" href="${attr(i.href)}">${icon}${escapeHtml(i.label)}</a>`;
      return `<button type="button" role="${pick ? 'menuitemradio' : 'menuitem'}"${pick ? ` aria-checked="${i.checked === true}"` : ''} data-value="${attr(i.value ?? i.label)}">${icon}${escapeHtml(i.label)}</button>`;
    })
    .join('');
  const current = o.items.find((i) => i.checked)?.label ?? o.label;
  return `<div class="select${o.align === 'left' ? ' left' : ''}"${o.name ? ` data-name="${attr(o.name)}"` : ''}><button type="button" class="selbtn" aria-haspopup="menu" aria-expanded="false"${o.ariaLabel ? ` aria-label="${attr(o.ariaLabel)}"` : ''}><span class="lbl">${escapeHtml(current)}</span>${ico('chevron', 12)}</button><div class="menu" role="menu">${items}</div></div>`;
}

export interface SegOption {
  readonly label: string;
  /** A link per option, for a choice the page reads from its address; else a button with this value. */
  readonly href?: string;
  readonly value?: string;
  readonly pressed?: boolean;
  readonly icon?: IconName;
  /** How many the option holds, drawn under its label: a queue's tabs. */
  readonly count?: number;
}

/** A segmented control: fits its content on a desktop and fills the width on a phone. Buttons fire `vt-pick` with `detail.value`. */
export function segmented(label: string, options: readonly SegOption[], name?: string): string {
  const parts = options.map((o) => {
    const inner = `${o.icon ? ico(o.icon, 14) : ''}${o.count !== undefined ? `<span class="seg-l">${escapeHtml(o.label)}</span><span class="seg-n">${o.count}</span>` : escapeHtml(o.label)}`;
    return o.href ? `<a href="${attr(o.href)}"${o.pressed ? ' aria-current="page"' : ''}>${inner}</a>` : `<button type="button" aria-pressed="${o.pressed === true}" data-value="${attr(o.value ?? o.label)}">${inner}</button>`;
  });
  return `<div class="seg vt-seg" role="group" aria-label="${attr(label)}"${name ? ` data-name="${attr(name)}"` : ''}>${parts.join('')}</div>`;
}

/**
 * A list with a peek beside it: a row with `data-peek="<url>"` opens the
 * thing's pane (its page with ?pane=1) in the panel; J and K step, Enter
 * opens the full page, Esc closes. Below 1100px the peek lays over the page.
 * The peek's body is itself a `main` container, so a pane lays out for the
 * peek's width, as it would on a narrow page.
 */
export function peekSplit(list: string): string {
  return `<div class="work-split">${list}<aside class="peek" aria-label="Peek" tabindex="-1"><div class="peek-h"><button type="button" class="ib" data-peek-step="-1" aria-label="Previous">${ico('left', 14)}</button><button type="button" class="ib" data-peek-step="1" aria-label="Next">${ico('right', 14)}</button><span class="sp"></span><a class="btn sm" data-peek-open href="#">${ico('enter', 14)}Open</a><button type="button" class="ib" data-peek-close aria-label="Close">${ico('close', 14)}</button></div><div class="peek-b" aria-live="polite"></div></aside></div>`;
}

/** The Display popover's container: a bordered button that opens a dialog; the contents are the view's own. */
export function displayPop(id: string, contents: string, label = 'Display'): string {
  return `<div class="pop-at"><button type="button" class="btn sm" data-pop="${attr(id)}" aria-expanded="false" aria-controls="${attr(id)}">${ico('sliders', 14)}${escapeHtml(label)}</button><div class="pop" id="${attr(id)}" role="dialog" aria-label="${attr(`${label} options`)}">${contents}</div></div>`;
}
