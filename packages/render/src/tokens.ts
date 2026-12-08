/**
 * The design tokens: one palette for the chrome and the picture, in light
 * and dark, so the viewer, the hub pages, and the rendered SVG read as one
 * surface (VAN-5010).
 *
 * Dark is a near-black ladder: each surface one small step above the one
 * under it, edges drawn as hairlines rather than shadows, and a white wash
 * for hover. Light is the same ladder on a soft grey shell with white
 * panels. One indigo accent, for focus, links, the selected thing, and the
 * primary action, and nowhere else. Keys and technical values set in
 * monospace. Motion short and eased.
 */

export interface Surfaces {
  /** The canvas behind the picture and the page behind the hub. */
  readonly bg: string;
  /** Chrome: sidebar, header, dock, cards. */
  readonly panel: string;
  /** Floating things: the inspector, menus, the story card, dialogs. */
  readonly raise: string;
  /** Inputs and wells. */
  readonly sunken: string;
  /** The tray a miniature picture sits in: card thumbnails and list minis. Deeper than the page, so a picture's white boxes still read at a tenth of their size. */
  readonly well: string;
  /** What a person said in a conversation: the bubble their words sit in, on a panel. */
  readonly message: string;
  readonly hover: string;
  readonly press: string;
  readonly ink: string;
  readonly ink2: string;
  readonly muted: string;
  readonly faint: string;
  readonly line: string;
  readonly line2: string;
  /** The plus marks on the canvas. */
  readonly grid: string;
  readonly accent: string;
  readonly accentHover: string;
  /** The accent as text on panel. */
  readonly accentInk: string;
  readonly accentSoft: string;
  readonly onAccent: string;
  /** The highlight stroke in the picture: hovered or pinned boxes and edges. */
  readonly hi: string;
  readonly warn: Tone;
  readonly bad: Tone;
  readonly ok: Tone;
  /** Resting depth for a bordered card or tile: a soft drop and no ring, since the card's own border draws its edge. */
  readonly lift: string;
  readonly shadow1: string;
  readonly shadow2: string;
  readonly shadow3: string;
  /** Scrim behind drawers and dialogs. */
  readonly scrim: string;
  /** Open item severities, worst first: the badge on a box and the dot beside an item in the panel. */
  readonly severity: Readonly<Record<'critical' | 'high' | 'medium' | 'low' | 'info', string>>;
}

export interface Tone {
  readonly bg: string;
  readonly ink: string;
  readonly line: string;
}

export const LIGHT: Surfaces = {
  bg: '#f4f4f5',
  panel: '#ffffff',
  raise: '#ffffff',
  sunken: '#f4f4f6',
  well: '#ececef',
  message: '#f4f4f6',
  hover: '#f0f0f2',
  press: '#e7e7ea',
  ink: '#16171a',
  ink2: '#3b3d44',
  muted: '#575a63',
  faint: '#696c74',
  line: '#e6e6e9',
  line2: '#d4d4d9',
  grid: '#d9d9de',
  accent: '#4a5fd8',
  accentHover: '#3e51c4',
  accentInk: '#3a4dbd',
  accentSoft: '#eceefc',
  onAccent: '#ffffff',
  hi: '#4a5fd8',
  warn: { bg: '#fbf1dc', ink: '#5e4208', line: '#e8cf95' },
  bad: { bg: '#fbe7e4', ink: '#7f2218', line: '#efb3ab' },
  ok: { bg: '#e4f3ea', ink: '#1b5636', line: '#a8d8bb' },
  lift: '0 1px 2px rgba(16,17,20,.04)',
  shadow1: '0 0 0 1px rgba(16,17,20,.06), 0 1px 2px rgba(16,17,20,.05)',
  shadow2: '0 0 0 1px rgba(16,17,20,.07), 0 4px 12px rgba(16,17,20,.06), 0 12px 32px rgba(16,17,20,.08)',
  shadow3: '0 0 0 1px rgba(16,17,20,.08), 0 8px 20px rgba(16,17,20,.08), 0 28px 64px rgba(16,17,20,.16)',
  scrim: 'rgba(16,17,20,.42)',
  severity: { critical: '#c62828', high: '#d35400', medium: '#a16207', low: '#3a56c8', info: '#6b6e77' },
};

export const DARK: Surfaces = {
  bg: '#08090a',
  panel: '#0f1011',
  raise: '#17181a',
  sunken: '#0b0c0d',
  well: '#08090a',
  message: '#17181a',
  hover: '#17181a',
  press: '#1e1f22',
  ink: '#f7f8f8',
  ink2: '#d0d6e0',
  muted: '#8a8f98',
  faint: '#7b7f88',
  line: '#1c1d20',
  line2: '#2a2b2f',
  grid: '#1b1c1f',
  accent: '#5e6ad2',
  accentHover: '#6c78e0',
  accentInk: '#a9b2f5',
  accentSoft: '#1a1c33',
  onAccent: '#ffffff',
  hi: '#9aa6f7',
  warn: { bg: '#2d2410', ink: '#f4dfb0', line: '#6a5020' },
  bad: { bg: '#33191a', ink: '#f6c9c2', line: '#7a3632' },
  ok: { bg: '#12291b', ink: '#bfe6cc', line: '#2a5e3d' },
  lift: '0 1px 0 rgba(255,255,255,.02)',
  shadow1: '0 0 0 1px rgba(0,0,0,.6), 0 1px 2px rgba(0,0,0,.4)',
  shadow2: '0 0 0 1px rgba(255,255,255,.06), 0 4px 24px rgba(0,0,0,.45)',
  shadow3: '0 0 0 1px rgba(255,255,255,.08), 0 8px 13px #08090a, 0 0 68px #08090a',
  scrim: 'rgba(0,0,0,.6)',
  severity: { critical: '#eb5757', high: '#f2774a', medium: '#e0a42a', low: '#7180f0', info: '#8a8f98' },
};

/** The path and family stroke colors the chrome reuses for chips, badges, and diff stories. */
export const PATH_COLORS = {
  light: { slate: '#8b95a5', blue: '#3b6fd6', violet: '#7c5cd6', emerald: '#2f9e6a', amber: '#d6912a', red: '#d64545', teal: '#2a9d9d', pink: '#d64a93' },
  dark: { slate: '#9aa3b2', blue: '#6b9cf5', violet: '#a68cf5', emerald: '#4cc38a', amber: '#e5a84b', red: '#e86a6a', teal: '#4cc3c3', pink: '#e86aa8' },
} as const;

/** Syntax colors for the YAML editor: keys, strings, numbers, true and false and null, comments, anchors, and punctuation. */
export const CODE_COLORS = {
  light: { key: '#223f7d', string: '#1b5e3f', number: '#8a4b0f', atom: '#7a2f8f', comment: '#6b6963', meta: '#9a3412', punct: '#5c5b54' },
  dark: { key: '#b7cbf5', string: '#9bd8b4', number: '#f2c08a', atom: '#d6b4f0', comment: '#8d8b83', meta: '#f0a27a', punct: '#aba9a1' },
} as const;

export const FONT = 'Inter, "Inter Variable", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
export const MONO = '"JetBrains Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace';
/** The brand voice: site, onboarding, empty states, and the hub's page titles. Never in a diagram, a button or a menu. */
export const DISPLAY = '"Bricolage Grotesque", "Avenir Next", system-ui, sans-serif';

/** Brand only: the cover, sign in, social cards and the logo's own colors. Never in the app chrome or a diagram. */
export const BRAND = {
  blueprint: { light: '#16264a', dark: '#1f3566' },
  onBlueprint: { light: '#f4f3f0', dark: '#ecebe6' },
  coral: '#f0645f',
  amber: '#fcae3d',
  blue: '#4a7ef0',
  /** The full color mark's gradients (the Sunrise palette): its two nodes, their links, the blue vantage point, the shine, and the drop under them. The sign-in art and the empty states draw the same three shapes. */
  mark: {
    coral: ['#ff8a7a', '#e0435a'],
    amber: ['#ffcb5c', '#f0901e'],
    coralLink: ['#e8505f', '#ff8c80'],
    amberLink: ['#f5a12e', '#ffd07a'],
    blue: ['#9cc0ff', '#4a7ef0', '#2448b8'],
    shine: '#ffffff',
    drop: '#0b1a3a',
  },
} as const;

/** The motion curve every eased transition uses, for code that sets one from script. */
export const EASE = 'cubic-bezier(.2,.7,.2,1)';
/** How long the camera glides to a new frame, in milliseconds. */
export const GLIDE_MS = 450;
/** How a quote's source shows when its link is followed, in milliseconds: two pulses, a hold, and a fade, once. */
/** The pens for marks drawn on a picture. A mark is baked into the picture's pixels, so each pen is a fixed color; `accent` reads the theme's as it draws. */
export const MARK_INK = { accent: 'var(--accent)', red: '#ef4444', orange: '#f59e0b', green: '#22c55e', white: '#ffffff', black: '#000000' } as const;
/** The halo round a text mark, so it reads on any picture: light round the accent and black, dark round the rest. */
export const MARK_HALO = { light: 'rgba(255,255,255,0.85)', dark: 'rgba(0,0,0,0.6)' } as const;
/** How a mark is drawn, in screen pixels at the picture's fitted size. */
export const MARK_SIZE = { stroke: 4, label: 20 } as const;
/** A page Sprout drew, in the conversation: its frame's least and most height, the most it grows to fit its page, the column it is written for, and how far it zooms full screen. */
export const PAGE_FRAME = { min: 80, max: 2000, maxFit: 20_000, column: 728, zoomMin: 0.5, zoomMax: 2, zoomStep: 0.25 } as const;
/** The theme a page Sprout drew reads, as its own variables: each takes the value of the chat's variable named beside it. */
export const PAGE_THEME = { '--background': '--panel', '--foreground': '--ink', '--muted-foreground': '--muted', '--border': '--line', '--primary': '--accent', '--success': '--ok-ink', '--warning': '--warn-ink', '--destructive': '--bad-ink', '--font-sans': '--font', '--font-mono': '--mono' } as const;
export const QUOTE_PULSE = { pulseMs: 650, holdMs: 1575, fadeMs: 450, peak: 0.45 } as const;

const MARK = BRAND.mark;

/** The plus mark the canvas draws every 48px, as a tile in the given grid color. */
export function plusTile(color: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><path d="M24 19.5v9M19.5 24h9" stroke="${color}" stroke-linecap="round" fill="none"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** The theme-independent tokens: type, radius, motion. */
const STATIC = [
  `--font:${FONT}`,
  `--mono:${MONO}`,
  `--display:${DISPLAY}`,
  '--fs-xs:11px', '--fs-s:12px', '--fs-m:13px', '--fs-l:14px', '--fs-xl:16px', '--fs-2xl:22px', '--fs-3xl:28px',
  '--caps:500 11px/1.2 var(--font)', '--caps-track:.01em',
  '--tight:-.022em', '--w-medium:510', '--w-strong:590',
  '--r-2xs:2px', '--r-xs:4px', '--r-s:6px', '--r-m:8px', '--r-node:10px', '--r-ml:10px', '--r-l:12px', '--r-xl:16px', '--r-2xl:24px', '--r-pill:999px',
  '--control-h:32px', '--grid-pitch:48px',
  `--logo-coral:${BRAND.coral}`, `--logo-amber:${BRAND.amber}`, `--logo-blue:${BRAND.blue}`,
  // The mark's three shapes drawn large: the sign-in art and the empty states.
  `--art-coral:linear-gradient(135deg,${MARK.coral[0]},${MARK.coral[1]})`, `--art-amber:linear-gradient(225deg,${MARK.amber[0]},${MARK.amber[1]})`, `--art-blue:radial-gradient(circle at 34% 28%,${MARK.blue[0]},${MARK.blue[1]} 55%,${MARK.blue[2]})`,
  '--art-shadow:0 18px 40px rgba(0,0,0,.28)',
  '--art-shadow-coral:0 12px 30px rgba(224,67,90,.25)', '--art-shadow-amber:0 12px 30px rgba(240,144,30,.25)', '--art-shadow-blue:0 12px 30px rgba(43,79,156,.28)',
  '--blueprint-dot:rgba(244,243,240,.14)',
  // The raised edge on a primary button, the line between its split halves, and a button pressed on a toast.
  '--bevel:inset 0 1px 0 rgba(255,255,255,.2),0 0 0 1px rgba(0,0,0,.12),0 1px 2px rgba(0,0,0,.18)', '--on-accent-line:rgba(255,255,255,.22)', '--on-ink-press:rgba(255,255,255,.12)',
  '--halo:0 0 0 3px var(--accent-soft)', '--halo-bad:0 0 0 3px var(--bad-bg)',
  '--star:#e8a317',
  `--ease:${EASE}`, '--ease-in:cubic-bezier(.4,0,.6,1)',
  '--d-1:120ms', '--d-2:180ms', '--d-3:260ms', `--d-glide:${GLIDE_MS}ms`, '--d-flash:1.6s',
  // A block that arrives in a streaming answer fades in once.
  '--d-fade:600ms',
  // Nothing repaints forever: a spinner turns a set number of times and rests as an open ring, a skeleton shines a few passes and rests, the sign-in art settles once.
  '--d-spin:.7s', '--spin-turns:8', '--d-shine:1.4s', '--shine-passes:3', '--d-art:900ms',
  '--ring:0 0 0 2px var(--panel),0 0 0 4px var(--accent)',
  '--knob:#ffffff',
].join(';');

function declarations(s: Surfaces, paths: Record<string, string>, brand: 'light' | 'dark'): string {
  const code = CODE_COLORS[brand];
  return [
    `--blueprint:${BRAND.blueprint[brand]}`, `--on-blueprint:${BRAND.onBlueprint[brand]}`, `--plus:${plusTile(s.grid)}`,
    `--bg:${s.bg}`, `--panel:${s.panel}`, `--raise:${s.raise}`, `--sunken:${s.sunken}`, `--well:${s.well}`, `--message:${s.message}`, `--hover:${s.hover}`, `--press:${s.press}`,
    `--ink:${s.ink}`, `--ink2:${s.ink2}`, `--muted:${s.muted}`, `--faint:${s.faint}`,
    `--line:${s.line}`, `--line2:${s.line2}`, `--grid:${s.grid}`,
    `--accent:${s.accent}`, `--accent-hover:${s.accentHover}`, `--accent-ink:${s.accentInk}`, `--accent-soft:${s.accentSoft}`, `--on-accent:${s.onAccent}`, `--hi:${s.hi}`,
    `--warn-bg:${s.warn.bg}`, `--warn-ink:${s.warn.ink}`, `--warn-line:${s.warn.line}`,
    `--bad-bg:${s.bad.bg}`, `--bad-ink:${s.bad.ink}`, `--bad-line:${s.bad.line}`,
    `--ok-bg:${s.ok.bg}`, `--ok-ink:${s.ok.ink}`, `--ok-line:${s.ok.line}`,
    `--lift:${s.lift}`, `--shadow:${s.shadow1}`, `--shadow2:${s.shadow2}`, `--shadow3:${s.shadow3}`, `--scrim:${s.scrim}`,
    ...Object.entries(s.severity).map(([k, v]) => `--sev-${k}:${v}`),
    ...Object.entries(paths).map(([k, v]) => `--path-${k}:${v}`),
    ...Object.entries(code).map(([k, v]) => `--code-${k}:${v}`),
  ].join(';');
}

/**
 * The CSS custom properties. `dark` names how dark mode is selected: by the
 * viewer's `data-theme` attribute alone, or, for the hub pages, by the
 * reader's system setting unless the root names the look they picked
 * (`data-theme` light or dark).
 */
export function tokenCss(dark: 'attribute' | 'system'): string {
  const light = `:root{color-scheme:light;${STATIC};${declarations(LIGHT, PATH_COLORS.light, 'light')}}`;
  const darkDecl = `color-scheme:dark;${declarations(DARK, PATH_COLORS.dark, 'dark')}`;
  return dark === 'attribute' ? `${light}[data-theme=dark]{${darkDecl}}` : `${light}${systemDark(darkDecl)}`;
}

/** Dark declarations for a page that follows the system setting unless its root names the reader's pick. */
export function systemDark(decl: string): string {
  return `@media (prefers-color-scheme:dark){:root:not([data-theme=light]){${decl}}}:root[data-theme=dark]{${decl}}`;
}

/** Both looks' surfaces scoped to a selector each, so a preview of a look (a theme pick) draws in that look on any page. */
export function themeSkins(light: string, dark: string): string {
  return `${light}{color-scheme:light;${declarations(LIGHT, PATH_COLORS.light, 'light')}}${dark}{color-scheme:dark;${declarations(DARK, PATH_COLORS.dark, 'dark')}}`;
}
