/** A scene as an SVG picture, for anything that draws a chart outside the app. */
import type { Scene, Shape } from './scene.ts';

const esc = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const n = (v: number): string => (Number.isInteger(v) ? String(v) : v.toFixed(1));

function shape(s: Shape): string {
  if (s.kind === 'rect') return `<rect x="${n(s.x)}" y="${n(s.y)}" width="${n(s.w)}" height="${n(s.h)}"${s.rx ? ` rx="${s.rx}"` : ''} fill="${s.fill}"${s.opacity !== undefined ? ` fill-opacity="${s.opacity.toFixed(2)}"` : ''}/>`;
  if (s.kind === 'path') return `<path d="${s.d}" fill="${s.fill ?? 'none'}"${s.stroke ? ` stroke="${s.stroke}" stroke-width="${s.width ?? 1}" stroke-linejoin="round" stroke-linecap="round"` : ''}${s.dash ? ' stroke-dasharray="5 4"' : ''}${s.opacity !== undefined ? ` fill-opacity="${s.opacity.toFixed(2)}"` : ''}/>`;
  if (s.kind === 'line') return `<line x1="${n(s.x1)}" y1="${n(s.y1)}" x2="${n(s.x2)}" y2="${n(s.y2)}" stroke="${s.stroke}" stroke-width="${s.width ?? 1}"${s.dash ? ' stroke-dasharray="4 3"' : ''}/>`;
  return `<text x="${n(s.x)}" y="${n(s.y)}" font-size="${s.size}" fill="${s.fill}"${s.anchor ? ` text-anchor="${s.anchor}"` : ''}${s.weight ? ` font-weight="${s.weight}"` : ''}>${esc(s.text)}</text>`;
}

export function sceneSvg(scene: Scene): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${scene.width} ${scene.height}" width="${scene.width}" height="${scene.height}">${scene.shapes.map(shape).join('')}</svg>`;
}
