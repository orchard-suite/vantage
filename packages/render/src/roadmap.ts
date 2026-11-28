/**
 * Draws a placed roadmap (VAN-3036). Every color comes from the picture's
 * theme: a class or a warning picks a color family, the cards and lanes
 * take the theme's surfaces. Runs in a browser too, so the viewer draws a
 * roadmap from live items with the same code an export uses.
 */
import { layoutRoadmap, RULES, type CardLine, type Mark, type RoadmapData, type RoadmapLayout, type RoadmapOptions, type Tone } from '@vantage/layout/core';
import { esc } from './svg.ts';
import { THEMES, type ColorFamily, type Theme, type ThemeName } from './theme.ts';

const T = RULES.roadmap.text;

const FAMILY: Record<Tone, ColorFamily> = { 'not-started': 'slate', 'in-progress': 'blue', done: 'emerald', parked: 'slate', late: 'red', asking: 'amber', quiet: 'amber' };

const n = (v: number): string => String(Math.round(v * 10) / 10);

function text(l: { x: number; y: number; text: string; anchor?: string }, size: number, fill: string, weight = 400, extra = ''): string {
  return `<text x="${n(l.x)}" y="${n(l.y)}" font-size="${size}" font-weight="${weight}" fill="${fill}"${l.anchor && l.anchor !== 'start' ? ` text-anchor="${l.anchor}"` : ''}${extra}>${esc(l.text)}</text>`;
}

function line(l: CardLine, theme: Theme): string {
  const tint = l.tone ? theme.families[FAMILY[l.tone]].stroke : theme.muted;
  switch (l.role) {
    case 'key':
      return text(l, T.small, theme.muted, 500, ' class="v-rm-key"');
    case 'state':
      return text(l, T.small, tint, 600);
    case 'title':
      return text(l, T.title, theme.ink, 600);
    case 'note':
    case 'meta':
    case 'part-key':
      return text(l, T.small, l.role === 'part-key' ? tint : theme.muted);
    case 'forecast':
      return text(l, T.small, theme.ink, 500);
    case 'warn':
      return text(l, T.small, tint, 600);
    case 'parts-head':
      return text(l, T.small - 1, theme.muted, 600, ' letter-spacing="0.6"');
    case 'part':
      return text(l, T.body, l.tone === 'done' ? theme.muted : theme.ink);
  }
}

const link = (url: string | undefined, body: string): string => (url ? `<a href="${esc(url)}" target="_top">${body}</a>` : body);

function mark(m: Mark, theme: Theme): string {
  switch (m.t) {
    case 'lane':
      return `<g class="v-rm-lane"><rect x="${n(m.x)}" y="${n(m.y)}" width="${n(m.w)}" height="${n(m.h)}" rx="10" fill="${theme.lane}"/>${text(m.title, T.head, theme.ink, 700)}${text(m.count, T.small, theme.muted)}</g>`;
    case 'card': {
      const f = theme.families[FAMILY[m.tone]];
      const warn = m.tone === 'late' || m.tone === 'asking';
      const meter = m.meter ? `<rect x="${n(m.meter.x)}" y="${n(m.meter.y)}" width="${n(m.meter.w)}" height="${n(m.meter.h)}" rx="${n(m.meter.h / 2)}" fill="${theme.laneAlt}"/><rect x="${n(m.meter.x)}" y="${n(m.meter.y)}" width="${n(Math.max(m.meter.h, m.meter.w * m.meter.share))}" height="${n(m.meter.h)}" rx="${n(m.meter.h / 2)}" fill="${f.stroke}"/>` : '';
      const lines = m.lines.map((l) => (l.role === 'key' ? link(m.url, line(l, theme)) : line(l, theme))).join('');
      return `<g class="v-rm-card${m.open ? ' open' : ''}" data-id="${esc(m.key)}" tabindex="0" role="button"${m.dim || m.tone === 'quiet' ? ' opacity="0.6"' : ''}><rect x="${n(m.x)}" y="${n(m.y)}" width="${n(m.w)}" height="${n(m.h)}" rx="9" fill="${theme.canvas}" stroke="${warn ? f.stroke : theme.containerStroke}" stroke-width="${warn ? 1.5 : 1}"/><rect x="${n(m.x)}" y="${n(m.y + 10)}" width="${RULES.roadmap.lanes.stripe}" height="22" rx="1.5" fill="${f.stroke}"/>${meter}${lines}</g>`;
    }
    case 'shelf':
      return `<g class="v-rm-shelf" data-id="${esc(m.id)}" tabindex="0" role="button"><rect x="${n(m.x)}" y="${n(m.y)}" width="${n(m.w)}" height="${n(m.h)}" rx="8" fill="none" stroke="${theme.containerStroke}" stroke-dasharray="4 3"/>${text(m.label, T.small, theme.muted)}</g>`;
    case 'group':
      return `<g>${text(m.label, T.small, theme.muted, 700, ' letter-spacing="0.6"')}</g>`;
    case 'row':
      return `<g class="v-rm-row" data-id="${esc(m.key)}">${link(m.url, text(m.keyLabel, T.small, theme.muted, 500, ' class="v-rm-key"'))}${text(m.title, T.body, theme.ink, m.strong ? 600 : 400)}</g>`;
    case 'bar': {
      const f = theme.families[FAMILY[m.tone]];
      return m.attested
        ? `<rect class="v-rm-bar" data-id="${esc(m.key)}" x="${n(m.x)}" y="${n(m.y)}" width="${n(m.w)}" height="${n(m.h)}" rx="4" fill="none" stroke="${f.stroke}" stroke-width="1.5" stroke-dasharray="3 2"/>`
        : `<rect class="v-rm-bar" data-id="${esc(m.key)}" x="${n(m.x)}" y="${n(m.y)}" width="${n(m.w)}" height="${n(m.h)}" rx="4" fill="${f.stroke}" opacity="${m.tone === 'done' ? 0.65 : 0.95}"/>`;
    }
    case 'band': {
      const f = theme.families[FAMILY[m.tone]];
      const near = Math.max(0, m.mid - m.x);
      const lead = m.lead
        ? `<line x1="${n(m.x)}" x2="${n(m.x + near)}" y1="${n(m.y + m.h / 2)}" y2="${n(m.y + m.h / 2)}" stroke="${f.softStroke}" stroke-width="1" stroke-dasharray="2 3"/>`
        : `<rect x="${n(m.x)}" y="${n(m.y)}" width="${n(near)}" height="${n(m.h)}" rx="3" fill="${f.stroke}" opacity="0.35"/>`;
      return `<g class="v-rm-band" data-id="${esc(m.key)}">${lead}<rect x="${n(m.mid)}" y="${n(m.y)}" width="${n(Math.max(0, m.x + m.w - m.mid))}" height="${n(m.h)}" rx="3" fill="${f.soft}" stroke="${f.softStroke}" stroke-dasharray="2 2"/><line x1="${n(m.mid)}" x2="${n(m.mid)}" y1="${n(m.y - 3)}" y2="${n(m.y + m.h + 3)}" stroke="${f.stroke}" stroke-width="1.5"/></g>`;
    }
    case 'plan':
      return `<rect class="v-rm-plan" data-id="${esc(m.key)}" x="${n(m.x)}" y="${n(m.y)}" width="${n(m.w)}" height="${n(m.h)}" rx="${n(m.h / 2)}" fill="${theme.edgeMuted}"/>`;
    case 'ring':
      return `<rect x="${n(m.x)}" y="${n(m.y)}" width="${n(m.w)}" height="${n(m.h)}" rx="6" fill="none" stroke="${theme.families.red.stroke}" stroke-width="1" opacity="0.7"/>`;
    case 'tick':
      return `<line x1="${n(m.x)}" x2="${n(m.x)}" y1="${n(m.y1)}" y2="${n(m.y2)}" stroke="${theme.containerStroke}" stroke-width="1"/>${text(m.label, T.small, theme.muted)}`;
    case 'today': {
      const w = T.small * 4;
      return `<g class="v-rm-today"><line x1="${n(m.x)}" x2="${n(m.x)}" y1="${n(m.y1)}" y2="${n(m.y2)}" stroke="${theme.accent}" stroke-width="1.5"/><rect x="${n(m.x - w / 2)}" y="${n(m.label.y - T.small)}" width="${n(w)}" height="${n(T.small + 6)}" rx="${n((T.small + 6) / 2)}" fill="${theme.accent}"/>${text({ ...m.label, y: m.label.y }, T.small - 1, theme.canvas, 600)}</g>`;
    }
    case 'promise':
      return `<line x1="${n(m.x)}" x2="${n(m.x)}" y1="${n(m.y)}" y2="${n(m.y + m.h)}" stroke="${m.late ? theme.families.red.stroke : theme.ink}" stroke-width="2"/>`;
    case 'milestone': {
      const c = m.atRisk ? theme.families.red.stroke : theme.ink;
      const s = m.size;
      const rule = m.line ? `<line x1="${n(m.x)}" x2="${n(m.x)}" y1="${n(m.line.y1)}" y2="${n(m.line.y2)}" stroke="${c}" stroke-width="1.2" stroke-dasharray="4 3"/>` : '';
      return `<g class="v-rm-milestone">${rule}<path d="M${n(m.x)},${n(m.y - s)} L${n(m.x + s)},${n(m.y)} L${n(m.x)},${n(m.y + s)} L${n(m.x - s)},${n(m.y)} Z" fill="${c}"/>${text(m.label, T.small, c, 600)}</g>`;
    }
    case 'note': {
      const fill = m.tone === 'muted' ? theme.muted : theme.families[FAMILY[m.tone]].stroke;
      return text(m.label, T.small, fill);
    }
    case 'edge': {
      const [first, ...rest] = m.d;
      const curves: string[] = [];
      for (let k = 0; k + 2 < rest.length; k += 3) curves.push(`C${rest.slice(k, k + 3).map(([x, y]) => `${n(x)},${n(y)}`).join(' ')}`);
      const color = m.critical ? theme.families.red.stroke : theme.edgeMuted;
      return `<path class="v-rm-edge" d="M${n(first![0])},${n(first![1])} ${curves.join(' ')}" fill="none" stroke="${color}" stroke-width="${m.critical ? 2 : 1.3}" marker-end="url(#v-rm-head${m.critical ? '-hot' : ''})"/>`;
    }
  }
}

/** The roadmap's SVG: edges under the cards, so an arrow never hides a word. */
export function drawRoadmap(layout: RoadmapLayout, themeName: ThemeName, opts: { background?: boolean } = {}): string {
  const theme = THEMES[themeName];
  const head = (id: string, color: string): string => `<marker id="${id}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="${color}"/></marker>`;
  const layer = (m: Mark): number => (m.t === 'lane' || m.t === 'tick' || m.t === 'group' ? 0 : m.t === 'edge' ? 1 : 2);
  const drawn = [0, 1, 2].flatMap((k) => layout.marks.filter((m) => layer(m) === k));
  const bg = opts.background === false ? '' : `<rect width="100%" height="100%" fill="${theme.canvas}"/>`;
  const style = `<style>text{font-family:${theme.fontFamily};}.v-rm-card,.v-rm-shelf{cursor:pointer}</style>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(layout.width)}" height="${n(layout.height)}" viewBox="0 0 ${n(layout.width)} ${n(layout.height)}" data-look="${layout.look}" data-theme="${theme.name}">${style}<defs>${head('v-rm-head', theme.edgeMuted)}${head('v-rm-head-hot', theme.families.red.stroke)}</defs>${bg}${drawn.map((m) => mark(m, theme)).join('')}</svg>`;
}

/** A roadmap as the viewer mounts any picture: its SVG, its size, and the boxes a reader points at. */
export interface RoadmapPicture {
  readonly svg: string;
  readonly width: number;
  readonly height: number;
  readonly boxes: readonly (RoadmapLayout['boxes'][number] & { readonly kind: 'leaf' })[];
  readonly edges: readonly never[];
}

export function roadmapPicture(data: RoadmapData, opts: RoadmapOptions, theme: ThemeName): RoadmapPicture {
  const layout = layoutRoadmap(data, opts);
  return { svg: drawRoadmap(layout, theme, { background: false }), width: layout.width, height: layout.height, boxes: layout.boxes.map((b) => ({ ...b, kind: 'leaf' as const })), edges: [] };
}
