/**
 * One initiative as its path (VAN-3125), for an export: its parts as stops on
 * one line, in the order they land, the line travelled up to the first stop
 * not finished, which is marked here, and the initiative itself at the end
 * with the day it lands. Stops stand an even step apart, so a name never
 * runs into the next; the dates are in the words under each stop.
 */
import { RULES } from '../style.ts';
import { fit, shortDay } from './common.ts';
import { outcomePath, type PathStop } from './outcomes.ts';
import type { Mark, RoadmapData, RoadmapLayout } from './types.ts';

const R = RULES.roadmap;
const P = R.path;
const T = R.text;

/** The words under a stop: the day it finished, that it is under way, or its 85% day. */
export function stopWords(s: PathStop): string {
  const i = s.item;
  if (s.kind === 'done') return i.ended ? `done ${shortDay(i.ended)}` : 'done';
  const when = i.forecast ? `85% ${shortDay(i.forecast.p85)}` : 'no forecast yet';
  return `${s.kind === 'building' ? 'building, ' : ''}${s.blocked ? 'waits, ' : ''}${when}`;
}

export function layoutPath(data: RoadmapData, toward?: string): RoadmapLayout {
  const path = outcomePath(data, toward);
  const marks: Mark[] = [];
  const boxes: RoadmapLayout['boxes'][number][] = [];
  if (!path) {
    marks.push({ t: 'note', label: { x: R.pad, y: R.pad + T.title, text: 'No initiative here has parts to follow yet.' }, tone: 'muted' });
    return { look: 'path', width: R.pad * 2 + P.step * 2, height: R.pad * 2 + T.line * 2, marks, boxes };
  }
  const lineY = R.pad + P.top;
  const x = (k: number): number => R.pad + P.label / 2 + k * P.step;
  marks.push({ t: 'note', label: { x: R.pad, y: R.pad + T.head, text: path.name }, tone: 'muted' });
  path.stops.forEach((s, k) => {
    marks.push({ t: 'rail', hue: path.hue, x1: x(k), x2: x(k + 1), y: lineY, travelled: k < path.here });
    const here = k === path.here;
    const r = here ? P.here : P.dot;
    marks.push({
      t: 'stop',
      key: s.item.key,
      ...(s.item.url ? { url: s.item.url } : {}),
      hue: path.hue,
      kind: s.kind,
      here,
      blocked: s.blocked,
      x: x(k),
      y: lineY,
      r,
      name: { x: x(k), y: lineY + P.here + R.gap + T.body, text: fit(s.name.text, T.body, 'medium', P.label), anchor: 'middle' },
      date: { x: x(k), y: lineY + P.here + R.gap + T.body + T.line, text: stopWords(s), anchor: 'middle' },
    });
    boxes.push({ id: s.item.key, name: `${s.item.key} ${s.item.title}`, x: x(k) - P.label / 2, y: lineY - r, w: P.label, h: P.here + R.gap + T.body + T.line + r });
    if (here) marks.push({ t: 'note', label: { x: x(k), y: lineY - P.here - R.gap, text: 'You are here', anchor: 'middle' }, tone: 'in-progress' });
  });
  const end = x(path.stops.length);
  marks.push({
    t: 'terminus',
    hue: path.hue,
    x: end,
    y: lineY,
    r: P.terminus,
    landed: path.landed,
    label: { x: end, y: lineY + P.here + R.gap + T.body, text: fit(path.name, T.body, 'semibold', P.label), anchor: 'middle' },
    date: { x: end, y: lineY + P.here + R.gap + T.body + T.line, text: path.lands ? `${path.landed ? 'landed' : 'lands'} ${shortDay(path.lands)}` : 'no forecast yet', anchor: 'middle' },
  });
  if (path.item) boxes.push({ id: path.item.key, name: `${path.item.key} ${path.item.title}`, x: end - P.label / 2, y: lineY - P.terminus, w: P.label, h: P.terminus * 2 + T.body + T.line + R.gap });
  return { look: 'path', width: end + P.label / 2 + R.pad, height: lineY + P.here + R.gap + T.body + T.line + R.pad, marks, boxes };
}
