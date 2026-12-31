/**
 * One initiative as its path, as a page (VAN-3125): its parts as stops on one
 * line, in the order they land, the line travelled up to the first stop not
 * finished, marked "You are here", and the initiative at the end with the day
 * it lands. A row on a wide screen, a column on a phone. A stop opens its
 * item; Back returns to the timeline.
 */
import { landsWords, outcomePath, stopWords, type RoadmapData } from '@vantage/layout/core';
import { h } from '../dom.ts';
import { hued } from './timeline.ts';

export interface PathHost {
  readonly data: RoadmapData;
  /** The initiative it follows; the first with parts when none is named. */
  readonly outcome?: string;
  item(key: string): void;
  /** Back to the timeline; none when the page opened on the path alone. */
  back?(): void;
}

export function renderPath(host: PathHost): HTMLElement {
  const wrap = h('div', 'rm-path');
  const path = outcomePath(host.data, host.outcome);
  const top = h('div', 'rm-path-head');
  if (host.back) {
    const back = h('button', 'rm-back', '← All epics');
    back.type = 'button';
    back.addEventListener('click', () => host.back!());
    top.appendChild(back);
  }
  wrap.appendChild(top);
  if (!path) {
    wrap.appendChild(h('p', 'rm-none', 'No epic here has parts to follow yet.'));
    return wrap;
  }
  hued(wrap, path.hue);
  const done = path.stops.filter((s) => s.kind === 'done').length;
  const title = h('div', 'rm-path-title');
  title.append(h('b', undefined, path.name), h('span', undefined, `${done} of ${path.stops.length} done · ${landsWords(path)}`));
  if (path.item) {
    const open = h('button', 'rm-path-open', path.item.key);
    open.type = 'button';
    open.title = `${path.item.key} ${path.item.title}`;
    open.addEventListener('click', () => host.item(path.item!.key));
    title.appendChild(open);
  }
  top.appendChild(title);
  const line = h('ol', 'rm-metro');
  path.stops.forEach((s, k) => {
    const li = h('li', `rm-stop ${s.kind}${k === path.here ? ' here' : ''}${k < path.here ? ' travelled' : ''}${s.blocked ? ' blocked' : ''}`);
    const b = h('button');
    b.type = 'button';
    b.title = `${s.item.key} ${s.item.title}: ${s.item.stateText}`;
    if (k === path.here) b.appendChild(h('em', undefined, 'You are here'));
    const name = h('b', undefined, s.item.short ?? s.item.title);
    // Held to three lines on a wide screen, so the whole name rides on it.
    name.title = name.textContent ?? '';
    b.append(h('i'), name, h('span', undefined, stopWords(s)));
    b.addEventListener('click', () => host.item(s.item.key));
    li.appendChild(b);
    line.appendChild(li);
  });
  const end = h('li', `rm-stop rm-terminus${path.landed ? ' done' : ''}${path.here >= path.stops.length ? ' travelled' : ''}`);
  const endInner = h('div');
  endInner.append(h('i'), h('b', undefined, path.name), h('span', undefined, landsWords(path)));
  end.appendChild(endInner);
  line.appendChild(end);
  wrap.appendChild(line);
  // Open where the initiative stands: the stop marked here, in the middle of the line's view.
  // Sideways only, so the head with its way back stays in view.
  requestAnimationFrame(() => {
    const here = line.querySelector('.rm-stop.here, .rm-terminus');
    const scroller = line.closest('.rm-body');
    if (!here || !scroller) return;
    const a = here.getBoundingClientRect();
    const b = scroller.getBoundingClientRect();
    scroller.scrollLeft += a.left + a.width / 2 - (b.left + b.width / 2);
  });
  return wrap;
}

/** The line over an opened place's initiatives: its name, and the way back to every place. */
export function placeBar(name: string, back: () => void): HTMLElement {
  const bar = h('div', 'rm-path-head rm-place');
  const button = h('button', 'rm-back', '← Whole map');
  button.type = 'button';
  button.addEventListener('click', back);
  const title = h('div', 'rm-path-title');
  title.appendChild(h('b', undefined, name));
  bar.append(button, title);
  return bar;
}
