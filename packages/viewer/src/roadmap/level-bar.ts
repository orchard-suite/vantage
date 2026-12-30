/**
 * The level bar (VAN-3051): one line on top of every roadmap that says
 * where it stands on the tree of parts and moves the reader along it. The
 * parents above come first, then the kinds among what it draws and all
 * below, then the items one step down that have parts of their own. A
 * parent or an item opens that item's own level, a page with its own link;
 * a kind narrows this roadmap in place.
 */
import type { LevelItem, RoadmapLevels } from '@vantage/layout/core';
import { h } from '../dom.ts';
import { menu } from './menu.ts';
import type { RoadmapSource } from './source.ts';

/** How long the levels read stay fresh: the tree of parts moves slowly. */
const FRESH_MS = 60_000;

export interface LevelHost {
  readonly levels: RoadmapLevels;
  /** The kind it is narrowed to; none draws every level. */
  readonly level?: string;
  pick(level: string | undefined): void;
  /** What a link to another item's level keeps of this one: the flow stays the flow. */
  readonly look?: string;
}

export function renderLevels(host: LevelHost): HTMLElement {
  const { here, above, below, into, more } = host.levels;
  const el = h('nav', 'rm-levels');
  el.setAttribute('aria-label', 'Levels');
  const link = (x: LevelItem, cls?: string): HTMLAnchorElement => {
    const a = h('a', cls);
    a.href = host.look ? `${x.href}?look=${host.look}` : x.href;
    a.title = `${x.key} ${x.title}: open its parts`;
    return a;
  };
  const list = (cls: string, label: string, items: readonly LevelItem[]): HTMLElement => {
    const m = menu(`rm-lv-menu ${cls}`, label, items.length);
    for (const x of items) {
      const a = m.list.appendChild(link(x, 'rm-chip'));
      a.append(h('b', undefined, x.key), h('span', undefined, x.title));
    }
    if (more) m.list.appendChild(h('p', 'rm-menu-note', `The first ${items.length}. Find any other from its own page.`));
    return m.el;
  };
  if (here) {
    const trail = h('div', 'rm-lv-trail');
    for (const x of above) {
      const a = link(x);
      a.textContent = x.title;
      trail.append(a, h('i', undefined, '›'));
    }
    const at = h('b', undefined, here.title);
    at.title = `${here.key} ${here.title}`;
    at.setAttribute('aria-current', 'location');
    trail.appendChild(at);
    el.appendChild(trail);
  } else if (above.length) el.appendChild(list('rm-lv-up', 'Part of', above));
  if (below.length) {
    const seg = h('div', 'rm-seg rm-lv-kinds');
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', 'Show one level');
    const add = (text: string, level: string | undefined): void => {
      const b = seg.appendChild(h('button', undefined, text));
      b.type = 'button';
      b.setAttribute('aria-pressed', String(host.level === level));
      b.addEventListener('click', () => host.pick(level));
    };
    add('All levels', undefined);
    for (const k of below) add(k.name, k.kind);
    el.appendChild(seg);
  }
  if (into.length) el.appendChild(list('rm-lv-into', 'Open one', into));
  return el;
}

/** The bar as a roadmap keeps it: read beside the items, which never wait for it, and drawn again when the level changes. */
export class LevelBar {
  readonly el = h('div');
  private levels: RoadmapLevels | undefined;
  private level: string | undefined;
  private readAt = -Infinity;

  constructor(
    private readonly source: Pick<RoadmapSource, 'levels'>,
    private readonly opts: { readonly level: string | undefined; readonly flow: boolean; pick(level: string | undefined): void },
  ) {
    this.level = opts.level;
  }

  show(level: string | undefined): void {
    this.level = level;
    this.draw();
  }

  async read(): Promise<void> {
    if (!this.source.levels || Date.now() - this.readAt < FRESH_MS) return;
    this.readAt = Date.now();
    try {
      const levels = await this.source.levels();
      const same = JSON.stringify(levels) === JSON.stringify(this.levels);
      this.levels = levels;
      // The same levels again stay as drawn: a menu the reader has open keeps open.
      if (!same) this.draw();
    } catch {
      // The items say why when the hub cannot be read; a bar already drawn stays, and the next read asks again.
      this.readAt = -Infinity;
    }
  }

  private draw(): void {
    if (!this.levels) return;
    this.el.replaceChildren(renderLevels({ levels: this.levels, ...(this.level ? { level: this.level } : {}), pick: (l) => this.opts.pick(l), ...(this.opts.flow ? { look: 'flow' } : {}) }));
  }
}
