/**
 * Keys a reader sees, linked (VAN-0005). A page drawn for every reader
 * marks each bare key (`a.v-key` with no address), and a picture or a
 * slide shows keys in its words; the viewer asks the hub, as the reader,
 * where each one opens, and links only the ones it answers. A key the hub
 * does not answer, or a reader it refuses, stays plain text. A glossary
 * term a page or a box names (`a.v-term`, VAN-3099) is asked about the same
 * way, as its key `term:<word>`, and takes its definition as its title.
 */
import { asideOf, KEYS_MAX, keysIn, splitKeys, type KeyLink } from '@vantage/model/keys';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Where the viewer asks for keys' links. */
export interface KeySource {
  links(keys: readonly string[]): Promise<{ links: Record<string, KeyLink> }>;
}

/** The keys not yet asked about, at most one call's worth. */
export function toAsk(keys: Iterable<string>, asked: ReadonlySet<string>): string[] {
  return [...new Set(keys)].filter((k) => !asked.has(k)).slice(0, KEYS_MAX);
}

export class KeyLinker {
  private readonly asked = new Set<string>();
  private readonly found = new Map<string, KeyLink>();
  /** Picture words already read, so a redraw is read once and a link it made is never wrapped again. */
  private readonly read = new WeakSet<Element>();
  private busy = false;

  constructor(private readonly source: KeySource) {}

  /** Links what `root` shows: asks for the keys it has not asked about, then links each one the hub answered. */
  async link(root: ParentNode): Promise<void> {
    const marks = [...root.querySelectorAll<HTMLAnchorElement>('a.v-key[data-key]:not([href])')];
    const terms = [...root.querySelectorAll<HTMLAnchorElement>('a.v-term[data-term]:not([href])')];
    const words = [...root.querySelectorAll<SVGTextElement>('svg text')].filter((t) => !this.read.has(t));
    const wanted = toAsk([...marks.map((a) => a.dataset['key'] ?? ''), ...terms.map((a) => a.dataset['term'] ?? ''), ...keysIn(...words.map((t) => t.textContent ?? ''))].filter(Boolean), this.asked);
    if (wanted.length && !this.busy) {
      this.busy = true;
      for (const k of wanted) this.asked.add(k);
      try {
        const r = await this.source.links(wanted);
        for (const [k, l] of Object.entries(r.links)) this.found.set(k, l);
      } catch {
        // A reader the hub refuses sees plain keys.
      } finally {
        this.busy = false;
      }
    }
    for (const a of marks) this.mark(a);
    for (const a of terms) this.term(a);
    for (const t of words) this.words(t);
  }

  /** A term opens its definition's heading, and shows the definition on hover. */
  private term(a: HTMLAnchorElement): void {
    const hit = this.found.get(a.dataset['term'] ?? '');
    if (!hit) return;
    a.href = hit.url;
    if (hit.title) a.title = hit.title;
  }

  private mark(a: HTMLAnchorElement): void {
    const hit = this.found.get(a.dataset['key'] ?? '');
    if (!hit) return;
    a.href = hit.url;
    a.target = '_blank';
    a.rel = 'noopener';
    if (hit.title) a.title = `${a.dataset['key']} ${hit.title}`;
    // A discarded item's pointer reads after its key (VAN-3109).
    const aside = asideOf(hit, a.nextSibling?.textContent ?? '');
    if (aside) a.textContent = `${a.dataset['key']}${aside}`;
  }

  /** Wraps each key a picture's words show that the hub answered, in place: the glyphs stay where they were drawn. */
  private words(text: SVGTextElement): void {
    this.read.add(text);
    if (text.querySelector('a')) return;
    const walker = text.ownerDocument.createTreeWalker(text, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
    for (const node of nodes) {
      const pieces = splitKeys(node.data);
      if (!pieces.some((p) => 'key' in p && this.found.has(p.key))) continue;
      const doc = node.ownerDocument;
      const parts = pieces.map((p) => {
        const hit = 'key' in p ? this.found.get(p.key) : undefined;
        if (!('key' in p)) return doc.createTextNode(p.text);
        if (!hit) return doc.createTextNode(p.key);
        const a = doc.createElementNS(SVG_NS, 'a');
        a.setAttribute('href', hit.url);
        a.setAttribute('target', '_blank');
        a.setAttribute('class', 'v-key');
        a.textContent = p.key;
        return a;
      });
      node.replaceWith(...parts);
    }
  }
}
