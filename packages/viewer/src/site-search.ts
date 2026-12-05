/**
 * The search of a bundle's static site (VAN-3089): the sidebar's words
 * also find views across the whole site, from the index the site carries,
 * read once on the first search. Nothing leaves the page.
 */
import { matchSite, type SiteIndex } from '@vantage/render/site';
import type { BundleSite } from './bundle.ts';
import { h } from './dom.ts';
import { reportError } from './report.ts';

export const SITE_SEARCH_STYLES = `.v-site-hits{border-top:1px solid var(--line);padding:8px 8px 12px;max-height:45%;overflow:auto}
.v-site-hits[hidden]{display:none}
.v-site-hits-head{margin:4px 10px 6px;color:var(--muted);font-size:var(--fs-s);font-weight:600}
.v-site-hit{display:block;padding:6px 10px;border-radius:var(--r-m);color:var(--ink);text-decoration:none}
.v-site-hit:hover,.v-site-hit:focus-visible{background:var(--sunken)}
.v-site-hit-under{display:block;color:var(--muted);font-size:var(--fs-s)}`;

export class SiteSearch {
  readonly el: HTMLElement;
  private index: Promise<SiteIndex | undefined> | undefined;
  private asked = '';

  constructor(private readonly site: BundleSite) {
    this.el = h('section', 'v-site-hits');
    this.el.setAttribute('aria-label', `Found in ${site.name}`);
    this.el.hidden = true;
  }

  /** Shows the views across the site that match the words, or nothing for none. */
  async find(query: string): Promise<void> {
    this.asked = query;
    if (!query.trim()) {
      this.el.hidden = true;
      return;
    }
    const index = await this.read();
    if (this.asked !== query || !index) return;
    const home = new URL(this.site.home, location.href);
    const hits = matchSite(index, query);
    const head = h('p', 'v-site-hits-head', hits.length ? `In ${this.site.name}` : `Nothing in ${this.site.name} matches`);
    this.el.replaceChildren(
      head,
      ...hits.map((hit) => {
        const a = h('a', 'v-site-hit');
        a.href = new URL(hit.href, home).toString();
        a.append(h('span', undefined, hit.title), h('span', 'v-site-hit-under', hit.under));
        return a;
      }),
    );
    this.el.hidden = false;
  }

  private read(): Promise<SiteIndex | undefined> {
    this.index ??= readIndex(this.site.search);
    return this.index;
  }
}

function readIndex(at: string): Promise<SiteIndex | undefined> {
  return fetch(new URL(at, location.href))
    .then(async (r) => (r.ok ? ((await r.json()) as SiteIndex) : undefined))
    .catch((err: unknown) => {
      reportError(err, 'boot');
      return undefined;
    });
}

/** The search box of a site's home page: its `data-index`, `data-home`, and `data-name` say where the index is, what its links are relative to, and the site's name. */
export function wireHomeSearch(box: HTMLElement): void {
  const input = box.querySelector('input');
  const out = box.querySelector<HTMLElement>('.s-hits');
  if (!input || !out) return;
  const name = box.dataset['name'] ?? 'this site';
  let index: Promise<SiteIndex | undefined> | undefined;
  input.addEventListener('input', () => {
    const query = input.value;
    if (!query.trim()) {
      out.hidden = true;
      return;
    }
    index ??= readIndex(box.dataset['index'] ?? 'search.json');
    void index.then((ix) => {
      if (!ix || input.value !== query) return;
      const home = new URL(box.dataset['home'] ?? './', location.href);
      const hits = matchSite(ix, query);
      out.replaceChildren(
        ...(hits.length
          ? hits.map((hit) => {
              const a = h('a');
              a.href = new URL(hit.href, home).toString();
              a.append(hit.title, h('span', undefined, hit.under));
              return a;
            })
          : [h('p', undefined, `Nothing in ${name} matches`)]),
      );
      out.hidden = false;
    });
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') out.querySelector('a')?.click();
  });
}
