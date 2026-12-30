/**
 * Draws a placed roadmap (VAN-3036, VAN-3125). Every color comes from the
 * picture's theme: an initiative takes one hue of a fixed cycle, so its lane,
 * its bars, and its path wear the same color everywhere; a warning takes
 * red. Runs in a browser too, so a page can draw a roadmap from live items
 * with the same code an export uses.
 */
import { hueName, layoutRoadmap, OUTCOME_HUES, RULES, type Label, type Mark, type RoadmapData, type RoadmapLayout, type RoadmapOptions } from '@vantage/layout/core';
import { esc } from './svg.ts';
import { THEMES, type FamilyColors, type Theme, type ThemeName } from './theme.ts';

const T = RULES.roadmap.text;

const n = (v: number): string => String(Math.round(v * 10) / 10);

function text(l: Label, size: number, fill: string, weight = 400): string {
  return `<text x="${n(l.x)}" y="${n(l.y)}" font-size="${size}" font-weight="${weight}" fill="${fill}"${l.anchor && l.anchor !== 'start' ? ` text-anchor="${l.anchor}"` : ''}>${esc(l.text)}</text>`;
}

const link = (url: string | undefined, body: string): string => (url ? `<a href="${esc(url)}" target="_top">${body}</a>` : body);

const hueOf = (theme: Theme, hue: number): FamilyColors => theme.families[hueName(hue)];

function mark(m: Mark, theme: Theme): string {
  switch (m.t) {
    case 'outcome': {
      const f = hueOf(theme, m.hue);
      const meter = m.meter ? `<rect x="${n(m.meter.x)}" y="${n(m.meter.y)}" width="${n(m.meter.w)}" height="${n(m.meter.h)}" rx="${n(m.meter.h / 2)}" fill="${theme.laneAlt}"/><rect x="${n(m.meter.x)}" y="${n(m.meter.y)}" width="${n(Math.max(m.meter.h, m.meter.w * m.meter.share))}" height="${n(m.meter.h)}" rx="${n(m.meter.h / 2)}" fill="${f.stroke}"/>` : '';
      // The initiative's own plan, and its forecast band hatched, behind its parts.
      const plan = m.plan && m.plan.w > 0 ? `<rect x="${n(m.plan.x)}" y="${n(m.y + 2)}" width="${n(m.plan.w)}" height="${n(m.h - 4)}" fill="${f.soft}" opacity="0.7"/>` : '';
      const band = m.band && m.band.w > 0 ? `<rect x="${n(m.band.x)}" y="${n(m.y + 2)}" width="${n(m.band.w)}" height="${n(m.h - 4)}" fill="url(#v-rm-hatch-${m.hue < 0 ? 's' : m.hue % OUTCOME_HUES.length})" opacity="0.5"/>` : '';
      return `<g class="v-rm-outcome"${m.key ? ` data-id="${esc(m.key)}"` : ''}><rect x="${n(m.x)}" y="${n(m.y)}" width="${n(m.w)}" height="${n(m.h)}" rx="8" fill="${theme.lane}"/>${plan}${band}<rect x="${n(m.x)}" y="${n(m.y + 8)}" width="3" height="${n(m.h - 16)}" rx="1.5" fill="${f.stroke}"/>${link(m.url, text(m.name, T.head, theme.ink, 650))}${text(m.facts, T.small, theme.muted)}${m.load ? text(m.load.label, T.small, m.load.over ? theme.families.red.stroke : theme.muted, m.load.over ? 600 : 400) : ''}${meter}</g>`;
    }
    case 'span': {
      const f = hueOf(theme, m.hue);
      const dashed = m.kind === 'planned' ? ' stroke-dasharray="4 3"' : '';
      const base = `<rect x="${n(m.x)}" y="${n(m.y)}" width="${n(m.w)}" height="${n(m.h)}" rx="5" fill="${m.kind === 'planned' ? theme.canvas : f.soft}" stroke="${f.softStroke}"${dashed}/>`;
      const solid = m.solid !== undefined && m.solid > m.x ? `<rect x="${n(m.x)}" y="${n(m.y)}" width="${n(Math.min(m.solid, m.x + m.w) - m.x)}" height="${n(m.h)}" rx="5" fill="${f.stroke}" opacity="${m.kind === 'done' ? 0.28 : 0.42}"/>` : '';
      const window = m.window && m.window.w > 0 ? `<rect x="${n(m.window.x)}" y="${n(m.y)}" width="${n(m.window.w)}" height="${n(m.h)}" rx="5" fill="url(#v-rm-hatch-${m.hue < 0 ? 's' : m.hue % OUTCOME_HUES.length})"/>` : '';
      // A part that waits on open work wears a red dot before its name, in the room the layout left for it.
      const wait = m.blocked ? `<circle cx="${n(m.x + RULES.roadmap.outcomes.labelPad + 4)}" cy="${n(m.y + m.h / 2)}" r="4" fill="${theme.families.red.stroke}"/>` : '';
      return `<g class="v-rm-span" data-id="${esc(m.key)}">${base}${solid}${window}${wait}${link(m.url, text(m.label, T.small, theme.ink, m.opens ? 650 : 500))}</g>`;
    }
    case 'card': {
      // The work first, in ink; its key under it in the initiative's color, after a red dot when it waits.
      const f = hueOf(theme, m.hue);
      const dashed = m.kind === 'planned' ? ' stroke-dasharray="4 3"' : '';
      const base = `<rect x="${n(m.x)}" y="${n(m.y)}" width="${n(m.w)}" height="${n(m.h)}" rx="7" fill="${m.kind === 'planned' ? theme.canvas : f.soft}" stroke="${f.softStroke}"${dashed}/>`;
      const wait = m.blocked ? `<circle cx="${n(m.x + RULES.roadmap.flow.cardPad + 4)}" cy="${n(m.id.y - T.small / 2 + 1)}" r="4" fill="${theme.families.red.stroke}"/>` : '';
      const title = m.lines.map((l) => text(l, T.body, theme.ink, m.opens ? 650 : 550)).join('');
      return `<g class="v-rm-card" data-id="${esc(m.key)}">${base}${link(m.url, title)}${wait}${text(m.id, T.small, f.stroke, 600)}</g>`;
    }
    case 'rail': {
      const f = hueOf(theme, m.hue);
      return `<line x1="${n(m.x1)}" x2="${n(m.x2)}" y1="${n(m.y)}" y2="${n(m.y)}" stroke="${m.travelled ? f.stroke : f.softStroke}" stroke-width="${RULES.roadmap.path.rail}" stroke-linecap="round"${m.travelled ? '' : ' stroke-dasharray="6 5"'}/>`;
    }
    case 'stop': {
      const f = hueOf(theme, m.hue);
      const fill = m.kind === 'done' ? f.stroke : theme.canvas;
      const ring = m.blocked ? theme.families.red.stroke : f.stroke;
      return `<g class="v-rm-stop" data-id="${esc(m.key)}"><circle cx="${n(m.x)}" cy="${n(m.y)}" r="${n(m.r)}" fill="${fill}" stroke="${ring}" stroke-width="${m.here ? 4 : 2.5}"/>${link(m.url, text(m.name, T.body, m.kind === 'done' ? theme.muted : theme.ink, m.here ? 650 : 500))}${text(m.date, T.small, m.blocked ? theme.families.red.stroke : theme.muted)}</g>`;
    }
    case 'terminus': {
      const f = hueOf(theme, m.hue);
      return `<g class="v-rm-terminus"><circle cx="${n(m.x)}" cy="${n(m.y)}" r="${n(m.r)}" fill="${m.landed ? f.stroke : theme.canvas}" stroke="${f.stroke}" stroke-width="4"/><circle cx="${n(m.x)}" cy="${n(m.y)}" r="${n(m.r / 2.5)}" fill="${f.stroke}"/>${text(m.label, T.body, theme.ink, 650)}${text(m.date, T.small, theme.ink, 600)}</g>`;
    }
    case 'wait': {
      // From the end of the work waited on to the start of the work that waits, bending between them; red when it will be late.
      const c = m.late ? theme.families.red.stroke : theme.muted;
      const mid = (m.x1 + m.x2) / 2;
      return `<path class="v-rm-wait" data-from="${esc(m.from)}" data-to="${esc(m.to)}" d="M${n(m.x1)},${n(m.y1)} C${n(mid)},${n(m.y1)} ${n(mid)},${n(m.y2)} ${n(m.x2)},${n(m.y2)}" fill="none" stroke="${c}" stroke-width="${m.late ? 1.6 : 1.1}"${m.late ? '' : ' stroke-dasharray="3 3"'}/>`;
    }
    case 'tick':
      return `<line x1="${n(m.x)}" x2="${n(m.x)}" y1="${n(m.y1)}" y2="${n(m.y2)}" stroke="${theme.containerStroke}" stroke-width="1"/>${text(m.label, T.small, theme.muted)}`;
    case 'today': {
      const w = T.small * 4;
      return `<g class="v-rm-today"><line x1="${n(m.x)}" x2="${n(m.x)}" y1="${n(m.y1)}" y2="${n(m.y2)}" stroke="${theme.accent}" stroke-width="1.5"/><rect x="${n(m.x - w / 2)}" y="${n(m.label.y - T.small)}" width="${n(w)}" height="${n(T.small + 6)}" rx="${n((T.small + 6) / 2)}" fill="${theme.accent}"/>${text(m.label, T.small - 1, theme.canvas, 600)}</g>`;
    }
    case 'load': {
      // Each week's hours, the part drawn here inside them, and red from the stated hours up where the week is over.
      const f = hueOf(theme, m.hue);
      const floor = m.y + m.h;
      const red = theme.families.red;
      const weeks = m.weeks.map((w) => {
        const column = (top: number, fill: string): string => (top > 0 ? `<rect x="${n(w.x)}" y="${n(floor - top)}" width="${n(w.w)}" height="${n(top)}" rx="2" fill="${fill}"/>` : '');
        const past = w.over && m.line !== undefined ? `<rect x="${n(w.x)}" y="${n(floor - w.top)}" width="${n(w.w)}" height="${n(m.line - (floor - w.top))}" rx="2" fill="${red.stroke}"/>` : '';
        return `${column(w.top, f.softStroke)}${column(w.here, f.stroke)}${past}${w.label ? text(w.label, T.small - 1, w.over ? red.stroke : theme.muted, w.over ? 650 : 400) : ''}`;
      });
      const line = m.line !== undefined ? `<line x1="${n(m.weeks[0]!.x)}" x2="${n(m.weeks.at(-1)!.x + m.weeks.at(-1)!.w)}" y1="${n(m.line)}" y2="${n(m.line)}" stroke="${theme.ink}" stroke-width="1.2"/>` : '';
      return `<g class="v-rm-load">${weeks.join('')}${line}</g>`;
    }
    case 'milestone': {
      const c = m.atRisk ? theme.families.red.stroke : theme.ink;
      const s = m.size;
      const rule = m.line ? `<line x1="${n(m.x)}" x2="${n(m.x)}" y1="${n(m.line.y1)}" y2="${n(m.line.y2)}" stroke="${c}" stroke-width="1.2" stroke-dasharray="4 3"/>` : '';
      return `<g class="v-rm-milestone">${rule}<path d="M${n(m.x)},${n(m.y - s)} L${n(m.x + s)},${n(m.y)} L${n(m.x)},${n(m.y + s)} L${n(m.x - s)},${n(m.y)} Z" fill="${c}"/>${text(m.label, T.small, c, 600)}</g>`;
    }
    case 'note': {
      const fill = m.tone === 'muted' ? theme.muted : m.tone === 'in-progress' ? theme.accent : theme.families.red.stroke;
      return text(m.label, T.small, fill, m.tone === 'muted' ? 400 : 650);
    }
  }
}

/** A diagonal hatch in a hue, for a landing window. */
const hatch = (id: string, color: string): string => `<pattern id="${id}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="2.5" height="6" fill="${color}" opacity="0.45"/></pattern>`;

/** The roadmap's SVG: lanes and ticks under the bars, so a line never crosses a word. */
export function drawRoadmap(layout: RoadmapLayout, themeName: ThemeName, opts: { background?: boolean } = {}): string {
  const theme = THEMES[themeName];
  const layer = (m: Mark): number => (m.t === 'outcome' ? 0 : m.t === 'tick' || m.t === 'rail' || m.t === 'today' || m.t === 'wait' ? 1 : 2);
  const drawn = [0, 1, 2].flatMap((k) => layout.marks.filter((m) => layer(m) === k));
  const bg = opts.background === false ? '' : `<rect width="100%" height="100%" fill="${theme.canvas}"/>`;
  const defs = OUTCOME_HUES.map((h, k) => hatch(`v-rm-hatch-${k}`, theme.families[h].stroke)).join('') + hatch('v-rm-hatch-s', theme.families.slate.stroke);
  const style = `<style>text{font-family:${theme.fontFamily};}</style>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(layout.width)}" height="${n(layout.height)}" viewBox="0 0 ${n(layout.width)} ${n(layout.height)}" data-look="${layout.look}" data-theme="${theme.name}">${style}<defs>${defs}</defs>${bg}${drawn.map((m) => mark(m, theme)).join('')}</svg>`;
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
