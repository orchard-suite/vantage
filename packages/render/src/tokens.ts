/**
 * The design tokens: one palette for the chrome and the picture, in light
 * and dark, so the viewer, the hub pages, and the rendered SVG read as one
 * surface (VAN-5010), in the Survey look (VAN-5045).
 *
 * Paper and ink: dark is a warm graphite, light a warm paper, never a
 * neutral gray. Hairlines and space group things; only what a person acts
 * on is raised. Blue, the logo's vantage point, for the primary act and
 * focus; rose for what marks and is never clicked (VAN-5083). Color carries a field's meaning or stays neutral: the lanes a
 * person acts in, add, change, and remove, and health. A display serif for
 * what matters, a sans for the interface, mono for what a person copies.
 * Motion short and eased.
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
  /** A chart's bar that stands behind the accent: what was counted, beside the accent's part of it. */
  readonly bar: string;
  /** The outline of a mark in the bad tone that must stand apart from an empty one on the panel. */
  readonly badMark: string;
  /** The badge on the logo of a step that failed. */
  readonly badBadge: string;
  readonly onAccent: string;
  /** The highlight stroke in the picture: hovered or pinned boxes and edges. */
  readonly hi: string;
  /** Rose: what marks and is never clicked, such as the answer lane's diamond (VAN-5045). */
  readonly mark: string;
  /** Sprout's own color: its leaf wherever it shows awake, and its rail button while its dock is open. */
  readonly leaf: string;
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
  /** What a person must do with an ask, as the diamond beside it and its word: approve, answer, decide, do, and upkeep (`tidy`). */
  readonly lane: Readonly<Record<Lane, string>>;
  /** A change, each always beside its sign so color is never alone: add, change, remove, replace. */
  readonly change: Readonly<Record<'add' | 'chg' | 'del' | 'rep', string>>;
  /** How a program, a goal, or a run is going. */
  readonly health: Readonly<Record<'ok' | 'risk' | 'off', string>>;
  /** An agent run's state on the Agents day, as its bar and dot: working, waiting on its person (striped with `waitDeep`), stopped, and done. */
  readonly run: Readonly<Record<'work' | 'wait' | 'waitDeep' | 'stop' | 'done', string>>;
  /** The five groups a sprint, an epic, or a program counts its work in, as each group's dot and its share of the bar (VAN-3211). */
  readonly group: Readonly<Record<WorkGroup, string>>;
  /** A map tile with nothing to flag, and the ink on a tile a lens colors (VAN-3180 point 10). */
  readonly tile: string;
  readonly onFill: string;
  /** The stripes over a map tile: thin where a lens has nothing to say, wide on work in no epic. */
  readonly stripe: string;
}

/** Where a piece of work stands for the person who steers it: it needs them, a builder has it, it can start, it waits, or it shipped. */
export type WorkGroup = 'you' | 'building' | 'ready' | 'waiting' | 'shipped';

export type Lane = 'approve' | 'answer' | 'decide' | 'do' | 'tidy';

export interface Tone {
  readonly bg: string;
  readonly ink: string;
  readonly line: string;
  /** The tone as a small solid mark on the panel: one segment of a run's strip, the late part of a timer's bar. */
  readonly fill: string;
}

export const LIGHT: Surfaces = {
  bg: '#f4f1ea',
  panel: '#fffdf8',
  raise: '#ffffff',
  sunken: '#ece8de',
  well: '#e6e1d5',
  message: '#f1ede4',
  hover: '#efebe2',
  press: '#e6e1d5',
  ink: '#1d1b17',
  ink2: '#3b3832',
  muted: '#5c574d',
  faint: '#66615a',
  line: '#e3ddd0',
  line2: '#d3ccbc',
  grid: '#dcd5c6',
  accent: '#2d5bd2',
  accentHover: '#3868dc',
  accentInk: '#2148a8',
  accentSoft: '#e4ebfa',
  bar: '#cfc8b9',
  badMark: '#d27a6a',
  badBadge: '#b3352b',
  onAccent: '#ffffff',
  hi: '#b0356a',
  mark: '#b0356a',
  leaf: '#2f8a55',
  warn: { bg: '#f7ecd4', ink: '#5e4208', line: '#e3cc98', fill: '#c9952e' },
  bad: { bg: '#f8e3de', ink: '#7f2218', line: '#ebb4aa', fill: '#d0624f' },
  ok: { bg: '#e2efe3', ink: '#1b5636', line: '#a9d3b4', fill: '#3f9a63' },
  lift: '0 1px 2px rgba(60,50,30,.05)',
  shadow1: '0 0 0 1px rgba(60,50,30,.07), 0 1px 2px rgba(60,50,30,.05)',
  shadow2: '0 0 0 1px rgba(60,50,30,.08), 0 4px 12px rgba(60,50,30,.06), 0 18px 40px -22px rgba(60,50,30,.25)',
  shadow3: '0 0 0 1px rgba(60,50,30,.09), 0 8px 20px rgba(60,50,30,.08), 0 28px 64px rgba(60,50,30,.18)',
  scrim: 'rgba(29,27,23,.42)',
  severity: { critical: '#b3352b', high: '#c2471f', medium: '#8a5d00', low: '#1f6a9e', info: '#66615a' },
  lane: { approve: '#8a5d00', answer: '#b0356a', decide: '#6a45c0', do: '#23733f', tidy: '#67625a' },
  change: { add: '#23733f', chg: '#8a5d00', del: '#b3352b', rep: '#963c7f' },
  health: { ok: '#23733f', risk: '#8a5d00', off: '#b3352b' },
  run: { work: '#2f9e6a', wait: '#d6912a', waitDeep: '#a86d16', stop: '#d64545', done: '#9aa0ab' },
  group: { you: '#b0356a', building: '#23733f', ready: '#8a5d00', waiting: '#b3352b', shipped: '#65706a' },
  tile: '#e6e1d5',
  onFill: '#ffffff',
  stripe: '#3c321e2e',
};

export const DARK: Surfaces = {
  bg: '#0f1012',
  panel: '#16171a',
  raise: '#1c1d21',
  sunken: '#121315',
  well: '#0b0c0d',
  message: '#1c1d21',
  hover: '#1f2024',
  press: '#26262a',
  ink: '#eeece6',
  ink2: '#c9c6bd',
  muted: '#a29e94',
  faint: '#8e8a81',
  line: '#26262a',
  line2: '#34343a',
  grid: '#222226',
  accent: '#6f9cf6',
  accentHover: '#86adf8',
  accentInk: '#a9c4ff',
  accentSoft: '#172036',
  bar: '#5b5850',
  badMark: '#7a3a33',
  badBadge: '#f07067',
  onAccent: '#0a1326',
  hi: '#f08cb6',
  mark: '#f08cb6',
  leaf: '#5fd08a',
  warn: { bg: '#2b2213', ink: '#f2dcae', line: '#66502a', fill: '#d4a548' },
  bad: { bg: '#311b19', ink: '#f6c9c2', line: '#7a3a33', fill: '#d2685a' },
  ok: { bg: '#15261b', ink: '#bfe6cc', line: '#2f5c3e', fill: '#4fa673' },
  lift: '0 1px 0 rgba(255,255,255,.03)',
  shadow1: '0 0 0 1px rgba(0,0,0,.55), 0 1px 2px rgba(0,0,0,.4)',
  shadow2: '0 1px 0 rgba(255,255,255,.04) inset, 0 0 0 1px #26262a, 0 18px 40px -18px rgba(0,0,0,.6)',
  shadow3: '0 0 0 1px rgba(255,255,255,.07), 0 8px 13px #0f1012, 0 0 68px #0f1012',
  scrim: 'rgba(0,0,0,.6)',
  severity: { critical: '#f07067', high: '#f0764a', medium: '#e8b04a', low: '#6cb6e8', info: '#a29e94' },
  lane: { approve: '#e8b04a', answer: '#f08cb6', decide: '#b79cf0', do: '#6fcf8e', tidy: '#8f8b81' },
  change: { add: '#6fcf8e', chg: '#e8b04a', del: '#f07067', rep: '#e98fd0' },
  health: { ok: '#6fcf8e', risk: '#e8b04a', off: '#f07067' },
  run: { work: '#4cc38a', wait: '#e5a84b', waitDeep: '#b9842f', stop: '#e86a6a', done: '#6f7480' },
  group: { you: '#f08cb6', building: '#6fcf8e', ready: '#e8b04a', waiting: '#f07067', shipped: '#7d8a82' },
  tile: '#2b2d33',
  onFill: '#141210',
  stripe: '#00000038',
};

/** The path and family stroke colors the chrome reuses for chips, badges, and diff stories. */
export const PATH_COLORS = {
  light: { slate: '#8b95a5', blue: '#3b6fd6', violet: '#7c5cd6', emerald: '#2f9e6a', lime: '#4f7d1f', amber: '#d6912a', red: '#d64545', teal: '#2a9d9d', pink: '#d64a93', orange: '#d6682a', navy: '#25346b', sky: '#5db4e6', plum: '#7d2f78', brown: '#8a5a3c' },
  dark: { slate: '#9aa3b2', blue: '#6b9cf5', violet: '#a68cf5', emerald: '#4cc38a', lime: '#8fc45a', amber: '#e5a84b', red: '#e86a6a', teal: '#4cc3c3', pink: '#e86aa8', orange: '#f0764a', navy: '#4a5cae', sky: '#a5daf7', plum: '#a34d9e', brown: '#b98a68' },
} as const;

/**
 * The order a chart takes the families in, one a series (VAN-5072), written as `--series-1` on: neighbours read apart
 * to a color-blind reader too. No green, amber, orange, or red: those say a value is good, worth a look, or bad
 * (`chart/meaning.ts`), so a team or a region never wears one.
 */
export const CHART_SERIES = ['blue', 'teal', 'violet', 'pink', 'navy', 'sky', 'plum', 'slate'] as const satisfies readonly (keyof (typeof PATH_COLORS)['dark'])[];

/** Whose words fill a person's instructions: the organization's, their persona's, a broad layer, a narrower one, a space's, and their own. Each reads on paper and on ink alike. */
export const WORDS_FROM = { org: '#5b6b86', sty: '#8d6bb8', dom: '#a9a59a', dom2: '#7d786b', spc: '#4f7fd8', you: '#3f9463' } as const;

/** Syntax colors for the YAML editor: keys, strings, numbers, true and false and null, comments, anchors, and punctuation. */
export const CODE_COLORS = {
  light: { key: '#223f7d', string: '#1b5e3f', number: '#8a4b0f', atom: '#7a2f8f', comment: '#6b6963', meta: '#9a3412', punct: '#5c5b54' },
  dark: { key: '#b7cbf5', string: '#9bd8b4', number: '#f2c08a', atom: '#d6b4f0', comment: '#8d8b83', meta: '#f0a27a', punct: '#aba9a1' },
} as const;

/** The picture's face: embedded in every picture and measured by the layout package. */
export const FONT = 'Inter, "Inter Variable", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
/** The interface's face: every control, row, and paragraph of the chrome. */
export const UI_FONT = 'Geist, Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
/** Only what a person copies: keys, paths, hashes. */
export const MONO = '"JetBrains Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace';
/** What matters on a page: headlines, big numbers, a program's name. One weight; never in a diagram, a button, or a menu. */
export const DISPLAY = '"Instrument Serif", "Iowan Old Style", Georgia, serif';

/** Brand only: the cover, sign in, social cards and the logo's own colors. Never in the app chrome or a diagram. */
export const BRAND = {
  blueprint: { light: '#16264a', dark: '#1f3566' },
  onBlueprint: { light: '#f4f3f0', dark: '#ecebe6' },
  coral: '#f0645f',
  amber: '#fcae3d',
  blue: '#4a7ef0',
  /** Claude's own color, for its mark before a model's name. */
  claude: '#d97757',
  /** A forge's mark beside a link to it, and the globe of a site with no icon: each one color, drawn to read on paper and on ink alike. */
  github: '#818b98',
  gitlab: '#fc6d26',
  globe: '#85827a',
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
/** The hand a filmed walk moves: a ring that closes as it presses. */
export const HAND = { rest: `width:26px;height:26px;border-radius:50%;background:${LIGHT.accent}38;border:2px solid ${LIGHT.accent};transition:transform .12s ease,background .12s ease`, press: { transform: 'scale(.62)', background: `${LIGHT.accent}8c` } } as const;
/** What marks a guide's picture: a line round what its step presses, and the numbers its list explains. A picture is taken in light, so it is one fixed color. */
const PEN_INK = '#c2410c';
export const PEN = { ink: PEN_INK, on: '#fff', room: 5, dot: 22, box: `z-index:2147483646;border:2px solid ${PEN_INK};border-radius:10px`, mark: `z-index:2147483647;width:22px;height:22px;border-radius:50%;background:${PEN_INK};color:#fff;font:600 12px/22px Inter,system-ui,sans-serif;text-align:center;box-shadow:0 0 0 2px #fff` } as const;
/** How long the camera glides to a new frame, in milliseconds. */
export const GLIDE_MS = 450;
/** How long a rail button waits under the pointer before its label shows, in milliseconds; its neighbors then show at once. */
export const RAIL_TIP_MS = 300;
/** How a quote's source shows when its link is followed, in milliseconds: two pulses, a hold, and a fade, once. */
/** The pens for marks drawn on a picture. A mark is baked into the picture's pixels, so each pen is a fixed color; `accent` reads the theme's as it draws. */
export const MARK_INK = { accent: 'var(--accent)', red: '#ef4444', orange: '#f59e0b', green: '#22c55e', white: '#ffffff', black: '#000000' } as const;
/** The halo round a text mark, so it reads on any picture: light round the accent and black, dark round the rest. */
export const MARK_HALO = { light: 'rgba(255,255,255,0.85)', dark: 'rgba(0,0,0,0.6)' } as const;
/** How a mark is drawn, in screen pixels at the picture's fitted size. */
export const MARK_SIZE = { stroke: 4, label: 20 } as const;
/** How wide a page of text grows (the `look.read` preference), in pixels: the comfortable column every reader starts with, and the wide one. Full takes the whole page. */
export const READ_WIDTH = { comfortable: 820, wide: 1120 } as const;
/** A page Sprout drew, in the conversation: its frame's least and most height, the most it grows to fit its page, the column it is written for, and how far it zooms full screen. */
export const PAGE_FRAME = { min: 80, max: 2000, maxFit: 20_000, column: 728, zoomMin: 0.5, zoomMax: 2, zoomStep: 0.25 } as const;
/** The theme a page Sprout drew reads, as its own variables: each takes the value of the chat's variable named beside it. */
/** The names an agent's HTML page reads its theme by, each to the hub's own name it takes its value from. */
export const PAGE_THEME: Readonly<Record<string, string>> = {
  '--background': '--panel', '--foreground': '--ink', '--muted': '--sunken', '--muted-foreground': '--muted', '--border': '--line',
  '--card': '--panel', '--card-foreground': '--ink', '--popover': '--raise', '--popover-foreground': '--ink',
  '--primary': '--accent', '--primary-foreground': '--on-accent', '--success': '--ok-ink', '--warning': '--warn-ink', '--destructive': '--bad-ink',
  '--font-sans': '--font', '--font-mono': '--mono', '--radius': '--r-m',
  ...Object.fromEntries(CHART_SERIES.slice(0, 5).map((family, i) => [`--chart-${i + 1}`, `--path-${family}`])),
};
export const QUOTE_PULSE = { pulseMs: 650, holdMs: 1575, fadeMs: 450, peak: 0.45 } as const;

const MARK = BRAND.mark;

/** The plus mark the canvas draws every 48px, as a tile in the given grid color. */
export function plusTile(color: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><path d="M24 19.5v9M19.5 24h9" stroke="${color}" stroke-linecap="round" fill="none"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** The theme-independent tokens: type, radius, motion. */
const STATIC = [
  `--font:${UI_FONT}`,
  `--mono:${MONO}`,
  `--display:${DISPLAY}`,
  '--fs-xs:11px', '--fs-s:12px', '--fs-m:13px', '--fs-l:14px', '--fs-xl:16px', '--fs-2xl:22px', '--fs-3xl:28px',
  '--caps:500 11px/1.2 var(--font)', '--caps-track:.01em',
  '--tight:-.022em', '--w-medium:510', '--w-strong:590',
  '--r-2xs:2px', '--r-mark:3px', '--r-xs:4px', '--r-s:6px', '--r-m:8px', '--r-node:10px', '--r-ml:10px', '--r-l:12px', '--r-card:14px', '--r-xl:16px', '--r-cover:20px', '--r-2xl:24px', '--r-pill:999px',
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
  // What is drawn on an amber disc, dark in either look.
  '--on-amber:#1d1b17',
  // A guide's drawings, the same in either look: flat shapes on a flat ground, and what it lights on a picture.
  '--g-red:#d9483b', '--g-amber:#e8973a', '--g-cream:#fbf6ea', '--g-green:#2f9e6a', '--g-mint:#59b886', '--g-pale:#dfeadd', '--g-violet:#7c5cd6', '--g-teal:#2a9d9d',
  '--g-dot:#cf4033', '--g-dot-ink:#ffffff', '--g-shade:rgba(22,38,74,.5)',
  // A badge, the same in either look, as a thing made of metal and enamel is: each part of the guide's light and dark, the three metals from their shine to their edge, and what is drawn on them (VAN-5102).
  '--bd-start:#4674dc', '--bd-start-2:#1f3f97', '--bd-day:#d9932a', '--bd-day-2:#8f5410', '--bd-write:#2a9d9d', '--bd-write-2:#125c60', '--bd-work:#2f9e6a', '--bd-work-2:#135a3a',
  '--bd-plan:#7f60d8', '--bd-plan-2:#47309a', '--bd-desk:#3d8fc4', '--bd-desk-2:#1a4a78', '--bd-decide:#c94d4d', '--bd-decide-2:#7f1f26', '--bd-agents:#cf4f8f', '--bd-agents-2:#84215a', '--bd-account:#7f8a9b', '--bd-account-2:#454f60',
  '--bd-admin:#5f8d29', '--bd-admin-2:#35560f', '--bd-across:#4a5f8c', '--bd-across-2:#17223a',
  '--bd-m1:#f3cda6', '--bd-m1-2:#b8743c', '--bd-m1-3:#75401b', '--bd-m1-4:#4a2509', '--bd-m2:#ffffff', '--bd-m2-2:#b9bec4', '--bd-m2-3:#747b84', '--bd-m2-4:#3a4048', '--bd-m3:#fff3c4', '--bd-m3-2:#dfae35', '--bd-m3-3:#96690f', '--bd-m3-4:#553905',
  '--bd-glyph:#fffaf0', '--bd-cut:#1a0f05', '--bd-shine:#ffffff', '--bd-ivory:#fffdf8', '--bd-navy:#1f2c44', '--bd-field:#1b2a49', '--bd-deep:#121c32', '--bd-star:#ffe9a6',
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
    `--blueprint:${BRAND.blueprint[brand]}`, `--on-blueprint:${BRAND.onBlueprint[brand]}`, `--claude:${BRAND.claude}`, `--plus:${plusTile(s.grid)}`,
    `--bg:${s.bg}`, `--panel:${s.panel}`, `--raise:${s.raise}`, `--sunken:${s.sunken}`, `--well:${s.well}`, `--message:${s.message}`, `--hover:${s.hover}`, `--press:${s.press}`,
    `--ink:${s.ink}`, `--ink2:${s.ink2}`, `--muted:${s.muted}`, `--faint:${s.faint}`,
    `--line:${s.line}`, `--line2:${s.line2}`, `--grid:${s.grid}`,
    `--accent:${s.accent}`, `--mark:${s.mark}`, `--leaf:${s.leaf}`, `--accent-hover:${s.accentHover}`, `--accent-ink:${s.accentInk}`, `--accent-soft:${s.accentSoft}`, `--bar:${s.bar}`, `--bad-mark:${s.badMark}`, `--bad-badge:${s.badBadge}`, `--on-accent:${s.onAccent}`, `--hi:${s.hi}`,
    `--warn-bg:${s.warn.bg}`, `--warn-ink:${s.warn.ink}`, `--warn-line:${s.warn.line}`, `--warn-fill:${s.warn.fill}`,
    `--bad-bg:${s.bad.bg}`, `--bad-ink:${s.bad.ink}`, `--bad-line:${s.bad.line}`, `--bad-fill:${s.bad.fill}`,
    `--ok-bg:${s.ok.bg}`, `--ok-ink:${s.ok.ink}`, `--ok-line:${s.ok.line}`, `--ok-fill:${s.ok.fill}`,
    `--lift:${s.lift}`, `--shadow:${s.shadow1}`, `--shadow2:${s.shadow2}`, `--shadow3:${s.shadow3}`, `--scrim:${s.scrim}`,
    ...Object.entries(WORDS_FROM).map(([k, v]) => `--from-${k}:${v}`),
    ...Object.entries(s.severity).map(([k, v]) => `--sev-${k}:${v}`),
    ...Object.entries(s.lane).map(([k, v]) => `--lane-${k}:${v}`),
    ...Object.entries(s.group).map(([k, v]) => `--group-${k}:${v}`),
    ...Object.entries(s.change).map(([k, v]) => `--${k}:${v}`),
    ...Object.entries(s.health).map(([k, v]) => `--health-${k}:${v}`),
    `--tile:${s.tile}`, `--on-fill:${s.onFill}`, `--stripe:${s.stripe}`,
    ...Object.entries(s.run).map(([k, v]) => `--run-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}:${v}`),
    ...Object.entries(paths).map(([k, v]) => `--path-${k}:${v}`),
    ...CHART_SERIES.map((family, i) => `--series-${i + 1}:${paths[family]}`),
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
  const lightDecl = `color-scheme:light;${declarations(LIGHT, PATH_COLORS.light, 'light')}`;
  const darkDecl = `color-scheme:dark;${declarations(DARK, PATH_COLORS.dark, 'dark')}`;
  // By the attribute, a part of the page may keep a look of its own: a live thing drawn in a picture wears the picture's.
  return dark === 'attribute' ? `:root{${STATIC}}:root,[data-theme=light]{${lightDecl}}[data-theme=dark]{${darkDecl}}` : `:root{${STATIC};${lightDecl}}${systemDark(darkDecl)}`;
}

/** Dark declarations for a page that follows the system setting unless its root names the reader's pick. */
export function systemDark(decl: string): string {
  return `@media (prefers-color-scheme:dark){:root:not([data-theme=light]){${decl}}}:root[data-theme=dark]{${decl}}`;
}

/** Both looks' surfaces scoped to a selector each, so a preview of a look (a theme pick) draws in that look on any page. */
export function themeSkins(light: string, dark: string): string {
  return `${light}{color-scheme:light;${declarations(LIGHT, PATH_COLORS.light, 'light')}}${dark}{color-scheme:dark;${declarations(DARK, PATH_COLORS.dark, 'dark')}}`;
}

/** One look's page names with their values, never the hub's own names, so a page's own variables cannot loop back through them. */
function pageDeclarations(s: Surfaces, paths: Record<string, string>, brand: 'light' | 'dark'): string {
  const own = new Map(`${STATIC};${declarations(s, paths, brand)}`.split(';').map((d): [string, string] => [d.slice(0, d.indexOf(':')), d.slice(d.indexOf(':') + 1)]));
  return Object.entries(PAGE_THEME).map(([page, hub]) => `${page}:${own.get(hub)}`).join(';');
}

/** The theme an agent's HTML page reads when it is opened on its own: the page names, in the reader's system look. */
export function pageThemeCss(): string {
  return `:root{color-scheme:light;${pageDeclarations(LIGHT, PATH_COLORS.light, 'light')}}@media (prefers-color-scheme:dark){:root{color-scheme:dark;${pageDeclarations(DARK, PATH_COLORS.dark, 'dark')}}}`;
}
