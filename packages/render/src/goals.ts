/**
 * Draws a placed goal tree (VAN-5054). Every color comes from the picture's
 * theme: a ring wears the one accent in two shades, what work under the
 * goal brought and what its owner attested; a goal behind its pace and a
 * low confidence take red. Runs in a browser too, so a page can draw goals
 * from live items with the same code an export uses.
 */
import { layoutGoals, RULES, type GoalMark, type GoalTreeData, type GoalTreeLayout, type GoalTreeOptions, type Label } from '@vantage/layout/core';
import { esc } from './svg.ts';
import { THEMES, type Theme, type ThemeName } from './theme.ts';

const G = RULES.goals;

const n = (v: number): string => String(Math.round(v * 10) / 10);

function text(l: Label, size: number, fill: string, weight = 400): string {
  return `<text x="${n(l.x)}" y="${n(l.y)}" font-size="${size}" font-weight="${weight}" fill="${fill}"${l.anchor && l.anchor !== 'start' ? ` text-anchor="${l.anchor}"` : ''}>${esc(l.text)}</text>`;
}

const link = (url: string | undefined, body: string): string => (url ? `<a href="${esc(url)}" target="_top">${body}</a>` : body);

/** A part of a ring, from one share of the way round to another, starting at the top. */
function arc(m: Extract<GoalMark, { t: 'goal' }>, from: number, to: number, stroke: string, opacity = 1): string {
  const r = m.r - m.band / 2;
  const round = 2 * Math.PI * r;
  const len = Math.max(0, Math.min(1, to) - from) * round;
  if (len <= 0) return '';
  return `<circle cx="${n(m.cx)}" cy="${n(m.cy)}" r="${n(r)}" fill="none" stroke="${stroke}" stroke-width="${n(m.band)}" stroke-dasharray="${n(len)} ${n(round - len)}" stroke-dashoffset="${n(-from * round)}" transform="rotate(-90 ${n(m.cx)} ${n(m.cy)})"${opacity < 1 ? ` opacity="${opacity}"` : ''}/>`;
}

function mark(m: GoalMark, theme: Theme, layout: GoalTreeLayout): string {
  const s = G.density[layout.density];
  switch (m.t) {
    case 'goal': {
      const red = theme.families.red.stroke;
      const track = `<circle cx="${n(m.cx)}" cy="${n(m.cy)}" r="${n(m.r - m.band / 2)}" fill="${theme.canvas}" stroke="${theme.containerStroke}" stroke-opacity="0.5" stroke-width="${n(m.band)}"/>`;
      const rings = m.parts ? arc(m, 0, m.parts.attributed, theme.accent) + arc(m, m.parts.attributed, m.parts.attributed + m.parts.attested, theme.accent, 0.42) : '';
      // The tick at its pace crosses the ring, a little past each edge.
      const a = (m.pace ?? 0) * 2 * Math.PI - Math.PI / 2;
      const tick = m.pace === undefined ? '' : `<line x1="${n(m.cx + Math.cos(a) * (m.r - m.band - 1.5))}" y1="${n(m.cy + Math.sin(a) * (m.r - m.band - 1.5))}" x2="${n(m.cx + Math.cos(a) * (m.r + 2))}" y2="${n(m.cy + Math.sin(a) * (m.r + 2))}" stroke="${m.behind ? red : theme.ink}" stroke-width="${layout.density === 'dense' ? 1.2 : 1.8}" stroke-linecap="round"/>`;
      // Confidence sits at the ring's lower right, ringed in the canvas so it reads on the ring.
      const sure = m.confidence ? `<circle cx="${n(m.cx + m.r * 0.72)}" cy="${n(m.cy + m.r * 0.72)}" r="${n(Math.max(2, m.band - 1))}" fill="${theme.families[m.confidence === 'high' ? 'emerald' : m.confidence === 'medium' ? 'amber' : 'red'].stroke}" stroke="${theme.canvas}" stroke-width="1.5"/>` : '';
      const pct = m.pct ? text(m.pct, s.pct, m.behind ? red : m.parts ? theme.ink : theme.muted, 650) : '';
      const words = link(m.url, m.lines.map((l) => text(l, s.title, theme.ink, m.top ? 650 : 550)).join(''));
      const facts = m.facts ? text(m.facts, s.small, theme.muted) : '';
      return `<g class="v-gl-goal" data-id="${esc(m.key)}"${m.confidence ? ` data-confidence="${m.confidence}"` : ''}${m.behind ? ' data-behind="true"' : ''}${m.quiet ? ' opacity="0.55"' : ''}>${track}${rings}${tick}${sure}${pct}${words}${facts}</g>`;
    }
    case 'branch': {
      const mid = (m.y1 + m.y2) / 2;
      const d = m.bend === 'hang' ? (m.x2 - m.x1 > G.turn ? `M${n(m.x1)},${n(m.y1)} V${n(m.y2 - G.turn)} Q${n(m.x1)},${n(m.y2)} ${n(m.x1 + G.turn)},${n(m.y2)} H${n(m.x2)}` : `M${n(m.x1)},${n(m.y1)} V${n(m.y2)} H${n(m.x2)}`) : `M${n(m.x1)},${n(m.y1)} C${n(m.x1)},${n(mid)} ${n(m.x2)},${n(mid)} ${n(m.x2)},${n(m.y2)}`;
      return `<path class="v-gl-branch" data-from="${esc(m.from)}" data-to="${esc(m.to)}" data-bend="${m.bend}" d="${d}" fill="none" stroke="${theme.containerStroke}" stroke-width="${n(m.w)}"${m.bend === 'extra' ? ' stroke-dasharray="5 4"' : ''}${m.quiet ? ' opacity="0.55"' : ''}/>`;
    }
    case 'head':
      return `<g class="v-gl-head"><line x1="${n(m.x1)}" x2="${n(m.x2)}" y1="${n(m.y)}" y2="${n(m.y)}" stroke="${theme.containerStroke}" stroke-width="1"/>${text(m.label, 12, theme.ink, 650)}${text(m.note, 11, theme.muted)}</g>`;
    case 'note':
      return text(m.label, 12, theme.muted);
  }
}

/** The goal tree's SVG: branches under the goals, so a line never crosses a ring. */
export function drawGoals(layout: GoalTreeLayout, themeName: ThemeName, opts: { background?: boolean } = {}): string {
  const theme = THEMES[themeName];
  const drawn = [...layout.marks.filter((m) => m.t === 'branch'), ...layout.marks.filter((m) => m.t !== 'branch')];
  const bg = opts.background === false ? '' : `<rect width="100%" height="100%" fill="${theme.canvas}"/>`;
  const style = `<style>text{font-family:${theme.fontFamily};}</style>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(layout.width)}" height="${n(layout.height)}" viewBox="0 0 ${n(layout.width)} ${n(layout.height)}" data-density="${layout.density}" data-theme="${theme.name}">${style}${bg}${drawn.map((m) => mark(m, theme, layout)).join('')}</svg>`;
}

/** A goal tree as the viewer mounts any picture: its SVG, its size, and the boxes a reader points at. */
export interface GoalsPicture {
  readonly svg: string;
  readonly width: number;
  readonly height: number;
  readonly boxes: readonly (GoalTreeLayout['boxes'][number] & { readonly kind: 'leaf' })[];
  readonly edges: readonly never[];
}

export function goalsPicture(data: GoalTreeData, theme: ThemeName, opts: GoalTreeOptions = {}): GoalsPicture {
  const layout = layoutGoals(data, opts);
  return { svg: drawGoals(layout, theme, { background: false }), width: layout.width, height: layout.height, boxes: layout.boxes.map((b) => ({ ...b, kind: 'leaf' as const })), edges: [] };
}
