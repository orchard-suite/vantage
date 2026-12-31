/**
 * The live things on a page (VAN-3047): each `figure.v-embedded` names a thing
 * of the hub by its address, and the hub draws it for the reader who has
 * the page open, with what they may see. One they may not open says so and
 * no more, and one that is gone says it is gone. A page read where no hub
 * answers keeps the words its writer gave.
 */
import { h } from './dom.ts';
import type { HubEmbed } from './hub.ts';

export interface EmbedSource {
  embeds(addresses: readonly string[]): Promise<{ embeds: HubEmbed[] }>;
}

/** What a block says when the hub drew nothing for it. */
const SAYS: Readonly<Record<Exclude<HubEmbed['status'], 'ok'>, string>> = { closed: 'In a space you cannot open', gone: 'Gone: nothing is at its address now', drawing: 'Being drawn' };
/** How often, and how many times, a block just saved is asked for again. */
const AGAIN_MS = 3000;
const AGAIN_MAX = 10;

/** The most the hub draws in one call. */
const AT_ONCE = 40;

function link(url: string | undefined, text: string): HTMLElement {
  if (url === undefined) return h('span', undefined, text);
  const a = h('a', undefined, text);
  a.href = url;
  return a;
}

/** Fills one block with what the hub said of its thing. */
export function drawEmbed(fig: HTMLElement, x: HubEmbed): void {
  const caption = fig.dataset['caption'] ?? '';
  fig.dataset['drawn'] = x.status;
  const head = h('div', 'v-embedded-head');
  const name = h('b');
  head.appendChild(name);
  fig.replaceChildren(head);
  if (x.status !== 'ok') {
    name.textContent = caption || 'A thing of the hub';
    head.appendChild(h('span', 'v-embedded-facts', SAYS[x.status]));
    return;
  }
  if (x.key !== undefined) name.appendChild(h('span', 'v-embedded-key', x.key));
  // A set of items has no name of its own but its query, so the writer's words name it.
  const title = x.kind === 'query' && caption ? caption : x.title;
  name.appendChild(link(x.url, title));
  if (x.facts?.length) head.appendChild(h('span', 'v-embedded-facts', x.facts.join(', ')));
  if (caption && caption !== title) fig.appendChild(h('p', 'v-embedded-says', caption));
  if (x.svg !== undefined) {
    fig.dataset['pic'] = x.theme ?? 'light';
    const pic = h('div', 'v-embedded-pic');
    pic.innerHTML = x.svg;
    const svg = pic.querySelector('svg');
    svg?.removeAttribute('width');
    svg?.removeAttribute('height');
    svg?.setAttribute('role', 'img');
    svg?.setAttribute('aria-label', x.title);
    fig.appendChild(pic);
  }
  if (x.html) {
    const words = h('div', 'v-embedded-words');
    words.innerHTML = x.html;
    fig.appendChild(words);
  }
  if (x.rows) {
    const list = h('ul', 'v-embedded-rows');
    for (const r of x.rows) {
      const li = h('li');
      const a = link(r.url, r.title);
      a.prepend(h('span', 'v-embedded-key', r.key));
      li.append(a, h('span', undefined, r.state));
      list.appendChild(li);
    }
    if (!x.rows.length) list.appendChild(h('li', undefined, 'Nothing matches now'));
    if (x.more) {
      const li = h('li');
      li.appendChild(link(x.url, `${x.more.toLocaleString('en-US')} more`));
      list.appendChild(li);
    }
    fig.appendChild(list);
  }
}

export class Embeds {
  constructor(private readonly source: EmbedSource) {}

  /** Times each address was asked for while its picture was not drawn yet. */
  private readonly tries = new Map<string, number>();

  /** Asks the hub for each block not asked about yet, and draws it. */
  async draw(root: HTMLElement): Promise<void> {
    const figs = [...root.querySelectorAll<HTMLElement>('figure.v-embedded[data-embed]:not([data-asked])')];
    if (!figs.length) return;
    for (const f of figs) f.dataset['asked'] = '';
    const addresses = [...new Set(figs.map((f) => f.dataset['embed']!))];
    let again = false;
    for (let i = 0; i < addresses.length; i += AT_ONCE) {
      try {
        const { embeds } = await this.source.embeds(addresses.slice(i, i + AT_ONCE));
        for (const x of embeds) {
          const tried = (this.tries.get(x.address) ?? 0) + 1;
          const wait = x.status === 'drawing' && tried <= AGAIN_MAX;
          if (wait) this.tries.set(x.address, tried);
          for (const f of figs) {
            if (f.dataset['embed'] !== x.address) continue;
            drawEmbed(f, x);
            if (wait) delete f.dataset['asked'];
          }
          again ||= wait;
        }
      } catch {
        // A reader the hub refuses keeps the writer's words.
      }
    }
    if (again) setTimeout(() => void this.draw(root), AGAIN_MS);
  }
}
