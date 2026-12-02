/**
 * The path look as a page. On a wide screen the cards stand where the
 * layout's path places them, by what each waits on, with the arrows drawn
 * beneath; on a phone the same order reads top to bottom as numbered steps,
 * each card saying what it waits on. The milestone ends both.
 */
import { finishWords, layoutPath, pathOrder, shortDay, toneOf, type Mark, type RoadmapData, type RoadmapItem } from '@vantage/layout/core';
import { h } from '../dom.ts';
import { card } from './lanes.ts';

export interface PathHost {
  readonly data: RoadmapData;
  item(key: string): void;
}

const SVG = 'http://www.w3.org/2000/svg';

/** The milestone's words: its title, its date, and when its chain's 85% lands. */
function milestoneText(data: RoadmapData): string {
  const m = data.milestone!;
  return `${m.title}${m.date ? `, ${shortDay(m.date)}` : ''}${m.p85 ? `: 85% lands ${shortDay(m.p85)}` : ''}${m.atRisk ? ', at risk' : ''}`;
}

/** Whether the cards the slack names say it: on the critical chain, or how many days they may slip. */
function slackLine(key: string, data: RoadmapData): string | undefined {
  const m = data.milestone;
  if (!m) return undefined;
  if (m.path.includes(key)) return 'On the critical path';
  return m.slack[key] !== undefined ? `Slack ${m.slack[key]}d` : undefined;
}

/** A card cut to what the path needs: key, state, title, and where it stands against the milestone. */
function node(i: RoadmapItem, data: RoadmapData, host: PathHost, critical: boolean): HTMLElement {
  const c = card(i, data, host);
  for (const x of c.querySelectorAll('.rm-note,.rm-meter,.rm-meta')) x.remove();
  // A node keeps a line of its title; the whole of it shows on hover.
  const title = c.querySelector('b');
  if (title) title.title = title.textContent ?? '';
  const tone = toneOf(i, data);
  const meta = h('div', `rm-meta${critical || tone === 'late' ? ' crit' : ''}`, slackLine(i.key, data) ?? finishWords(i));
  meta.title = meta.textContent ?? '';
  c.appendChild(meta);
  if (critical) c.classList.add('crit');
  return c;
}

function graph(host: PathHost): HTMLElement {
  const { data } = host;
  const placed = layoutPath(data);
  const wrap = h('div', 'rm-path');
  wrap.style.width = `${placed.width}px`;
  wrap.style.height = `${placed.height}px`;
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('width', String(placed.width));
  svg.setAttribute('height', String(placed.height));
  // One head per stroke color, so an arrow's head reads like its line.
  const defs = document.createElementNS(SVG, 'defs');
  for (const [id, color] of [['rm-head', 'var(--line2)'], ['rm-head-hot', 'var(--bad-ink)']] as const) {
    const marker = document.createElementNS(SVG, 'marker');
    for (const [k, v] of Object.entries({ id, viewBox: '0 0 8 8', refX: '7', refY: '4', markerWidth: '7', markerHeight: '7', orient: 'auto' })) marker.setAttribute(k, v);
    const head = document.createElementNS(SVG, 'path');
    head.setAttribute('d', 'M0,0 L8,4 L0,8 z');
    head.setAttribute('fill', color);
    marker.appendChild(head);
    defs.appendChild(marker);
  }
  svg.appendChild(defs);
  const items = new Map(data.items.map((i) => [i.key, i]));
  const critical = new Set(data.milestone?.path ?? []);
  for (const m of placed.marks) draw(m);
  function draw(m: Mark): void {
    if (m.t === 'edge') {
      const [first, ...rest] = m.d;
      let d = `M${first![0]},${first![1]}`;
      for (let k = 0; k + 2 < rest.length; k += 3) d += ` C${rest.slice(k, k + 3).map(([a, b]) => `${a},${b}`).join(' ')}`;
      const p = document.createElementNS(SVG, 'path');
      p.setAttribute('d', d);
      p.setAttribute('fill', 'none');
      p.setAttribute('stroke', m.critical ? 'var(--bad-ink)' : 'var(--line2)');
      p.setAttribute('stroke-width', m.critical ? '2' : '1.5');
      p.setAttribute('marker-end', `url(#${m.critical ? 'rm-head-hot' : 'rm-head'})`);
      svg.appendChild(p);
    } else if (m.t === 'card') {
      const i = items.get(m.key);
      if (!i) return;
      const c = node(i, data, host, critical.has(m.key));
      Object.assign(c.style, { left: `${m.x}px`, top: `${m.y}px`, width: `${m.w}px`, height: `${m.h}px` });
      wrap.appendChild(c);
    } else if (m.t === 'note') {
      const n = h('div', 'rm-path-note', m.label.text);
      Object.assign(n.style, { left: `${m.label.x}px`, top: `${m.label.y - 12}px` });
      wrap.appendChild(n);
    } else if (m.t === 'milestone' && data.milestone) {
      const ms = h('div', `rm-path-ms${m.atRisk ? ' risk' : ''}`);
      ms.append(h('i'), h('span', undefined, milestoneText(data)));
      Object.assign(ms.style, { left: `${m.x - 11}px`, top: `${m.y - 11}px` });
      wrap.appendChild(ms);
    }
  }
  wrap.prepend(svg);
  return wrap;
}

function steps(host: PathHost): HTMLElement {
  const { data } = host;
  const order = pathOrder(data);
  const list = h('div', 'rm-steps');
  const cols = order.keys.length ? Math.max(...order.depth.values()) + 1 : 0;
  for (let c = 0; c < cols; c++) {
    const step = h('section', 'rm-step');
    step.appendChild(h('h4', undefined, c === 0 ? 'Step 1: nothing to wait on' : `Step ${c + 1}`));
    for (const k of order.keys.filter((x) => order.depth.get(x) === c)) {
      const i = order.open.get(k)!;
      const el = card(i, data, host);
      const waits = i.waitsOn.filter((w) => order.open.has(w));
      if (waits.length) el.appendChild(h('div', 'rm-wait', `Waits on ${waits.join(', ')}`));
      const slack = slackLine(k, data);
      if (slack) el.querySelector('.rm-meta')?.prepend(h('span', data.milestone?.path.includes(k) ? 'bad' : '', slack));
      step.appendChild(el);
    }
    list.appendChild(step);
  }
  if (data.milestone) {
    const ms = h('section', 'rm-step');
    ms.append(h('h4', undefined, 'Milestone'), h('div', `rm-path-ms${data.milestone.atRisk ? ' risk' : ''}`));
    ms.lastElementChild!.append(h('i'), h('span', undefined, milestoneText(data)));
    (ms.lastElementChild as HTMLElement).style.position = 'static';
    list.appendChild(ms);
  }
  if (order.loose.length) {
    const loose = h('section', 'rm-step');
    loose.appendChild(h('h4', undefined, order.keys.length ? 'Not linked yet' : 'Nothing says what it waits on yet'));
    for (const k of order.loose) loose.appendChild(card(order.open.get(k)!, data, host));
    list.appendChild(loose);
  }
  if (!order.all.length) list.appendChild(h('p', 'rm-none', 'No open item to draw.'));
  return list;
}

export function renderPath(host: PathHost): HTMLElement {
  const wrap = h('div', 'rm-path-look');
  wrap.append(graph(host), steps(host));
  return wrap;
}
