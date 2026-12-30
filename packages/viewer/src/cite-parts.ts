/**
 * The parts of a slide a reader can point at (VAN-5068): its cards, titles,
 * lines, and pictures, each by a name a person would call it. An HTML slide
 * is laid out once out of sight, at its own size, in a frame that runs no
 * script, and measured there: the live slide on the stage shows its reader
 * nothing of itself. A slide the hub drew is measured in its picture.
 */
import type { Region, SlideAnchor, SlidePart } from '../../hub/src/page-comments/contract.ts';
import type { BundleView, LiveSlide } from './bundle.ts';

/** One part: its name, the words in it, and where it sits on the slide, as fractions. */
export interface Part extends SlidePart {
  readonly words: string;
  /** It holds other parts: a drag that takes it takes them with it. */
  readonly card: boolean;
}

const NAME_MAX = 80;
const WORDS_MAX = 500;
/** Anything smaller than this part of the slide is no part of its own. */
const LEAST = 0.0002;
/** Anything larger is the slide itself. */
const MOST = 0.85;
const HEADING = /^H[1-6]$/;

const plain = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();

/** Words as a name: whole when short, else cut at a word. */
export function nameOf(words: string): string {
  const s = plain(words);
  if (s.length <= NAME_MAX) return s;
  const cut = s.slice(0, NAME_MAX);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), NAME_MAX / 2)).replace(/[\s,;:.]+$/, '')}…`;
}

/** Whether a color paints anything. */
const seen = (c: string): boolean => c !== 'transparent' && !/rgba\([^)]*,\s*0(\.0+)?\)$/.test(c) && !/\/\s*0(\.0+)?\)$/.test(c);

/** Whether an element draws a box of its own: a fill, a picture, a shadow, or a border on two sides or more. */
function boxed(s: CSSStyleDeclaration): boolean {
  if (seen(s.backgroundColor) || s.backgroundImage !== 'none' || s.boxShadow !== 'none') return true;
  const sides = (['Top', 'Right', 'Bottom', 'Left'] as const).filter((x) => parseFloat(s[`border${x}Width`]) > 0 && s[`border${x}Style`] !== 'none' && seen(s[`border${x}Color`]));
  return sides.length > 1;
}

/** Every part of a page laid out at `w` by `h`. */
export function partsIn(doc: Document, w: number, h: number): Part[] {
  const win = doc.defaultView;
  if (!win) return [];
  const out: Part[] = [];
  const at = (r: DOMRect): Region | undefined => {
    const x = Math.max(0, r.left / w), y = Math.max(0, r.top / h);
    const region = { x, y, w: Math.min(1, r.right / w) - x, h: Math.min(1, r.bottom / h) - y };
    return region.w > 0 && region.h > 0 && region.w * region.h >= LEAST ? region : undefined;
  };
  const push = (el: Element, r: DOMRect, name: string, words: string, card: boolean): boolean => {
    const region = at(r);
    if (!region || region.w * region.h > MOST || !name) return false;
    out.push({ name: nameOf(name), words: plain(words), region, card });
    return true;
  };
  const words = (el: Element): string => (el instanceof win.HTMLElement ? el.innerText : (el.textContent ?? ''));
  const inline = (el: Element): boolean => {
    const s = win.getComputedStyle(el);
    return (s.display.startsWith('inline') || s.display === 'none' || s.display === 'contents') && !(el instanceof win.HTMLImageElement) && !(el instanceof win.SVGElement);
  };
  /** The words that name a box: its heading, else its first bold words, else its first line. */
  const titleOf = (el: Element): { readonly name: string; readonly from?: Element } => {
    const from = el.querySelector('h1,h2,h3,h4,h5,h6') ?? undefined;
    if (from && plain(words(from))) return { name: words(from), from };
    const bold = [...el.querySelectorAll('b,strong')].find((b) => plain(words(b)));
    const first = plain(words(el).split('\n').find((l) => l.trim()));
    return { name: bold && plain(words(el)).startsWith(plain(words(bold))) ? words(bold) : first };
  };
  const walk = (el: Element, skip: Element | undefined): void => {
    if (el === skip) return;
    const s = win.getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return;
    const rect = el.getBoundingClientRect();
    if (el instanceof win.HTMLImageElement) return void push(el, rect, el.alt || 'The picture', '', false);
    if (el instanceof win.SVGElement) return void push(el, rect, el.getAttribute('aria-label') || el.querySelector('title')?.textContent || nameOf(words(el)) || 'The drawing', words(el), false);
    const said = plain(words(el));
    const kids = [...el.children];
    const leaf = !!said && kids.every(inline);
    if (leaf) {
      const own = doc.createRange();
      own.selectNodeContents(el);
      const lead = kids[0] && !HEADING.test(el.tagName) && /^(B|STRONG)$/.test(kids[0].tagName) && said.startsWith(plain(words(kids[0]))) ? words(kids[0]) : said;
      push(el, boxed(s) ? rect : own.getBoundingClientRect(), lead, said, false);
      return;
    }
    let titled = skip;
    if (said && el !== doc.body && boxed(s)) {
      const t = titleOf(el);
      // A card's own heading is the card: pointing at either picks the whole of it.
      if (push(el, rect, t.name, said, true)) titled = t.from;
    }
    for (const k of kids) walk(k, titled);
  };
  if (doc.body) walk(doc.body, undefined);
  return out;
}

const measured = new Map<string, Promise<Part[]>>();
/** How long a slide's page may take to lay out before its reader points at areas of it instead. */
const MEASURE_MS = 8_000;

/** An HTML slide's parts, as fractions of its own page; measured once for each page. */
function partsOfPage(live: LiveSlide, w: number, h: number): Promise<Part[]> {
  let made = measured.get(live.src);
  if (!made) {
    made = measure(live.src, w, h).catch(() => {
      measured.delete(live.src);
      return [];
    });
    measured.set(live.src, made);
  }
  return made;
}

/** A page with its stylesheets written into it: the app's own policy, which this frame takes on, loads none that a page carries as data. */
function styled(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const sheets = [...doc.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet"][href^="data:"]')];
  for (const link of sheets) {
    const css = textOfData(link.getAttribute('href')!);
    if (css === undefined) continue;
    const style = doc.createElement('style');
    if (link.media) style.media = link.media;
    style.textContent = css;
    link.replaceWith(style);
  }
  return `<!doctype html>${doc.documentElement.outerHTML}`;
}

/** The text a data address carries. */
function textOfData(address: string): string | undefined {
  const at = address.indexOf(',');
  if (at < 0) return undefined;
  const said = address.slice(at + 1);
  try {
    if (!/;base64$/i.test(address.slice(0, at))) return decodeURIComponent(said);
    return new TextDecoder().decode(Uint8Array.from(atob(said), (c) => c.charCodeAt(0)));
  } catch {
    return undefined;
  }
}

async function measure(src: string, w: number, h: number): Promise<Part[]> {
  const res = await fetch(src, { signal: AbortSignal.timeout(MEASURE_MS) });
  if (!res.ok) return [];
  const frame = document.createElement('iframe');
  // Same origin, so it can be measured; no scripts, so nothing in it runs.
  frame.setAttribute('sandbox', 'allow-same-origin');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  Object.assign(frame.style, { position: 'fixed', left: '-100000px', top: '0', width: `${w}px`, height: `${h}px`, border: '0', visibility: 'hidden', pointerEvents: 'none' });
  const loaded = new Promise<void>((resolve) => frame.addEventListener('load', () => resolve(), { once: true }));
  frame.srcdoc = styled(await res.text());
  document.body.appendChild(frame);
  try {
    await Promise.race([loaded, new Promise((r) => setTimeout(r, MEASURE_MS))]);
    const doc = frame.contentDocument;
    if (!doc) return [];
    await Promise.race([doc.fonts.ready, new Promise((r) => setTimeout(r, MEASURE_MS))]);
    return partsIn(doc, w, h);
  } finally {
    frame.remove();
  }
}

/** A drawn slide's parts, from the deck's stacked picture: each filled box with words in it, each block of words, and each picture. */
function partsOfPicture(src: SVGSVGElement, view: BundleView, slide: number): Part[] {
  const W = view.width, H = view.deck!.slideHeight;
  const root = src.getBoundingClientRect();
  const k = W / (root.width || W);
  const top = view.deck!.slides[slide]!.top;
  const at = (el: Element): Region | undefined => {
    const r = el.getBoundingClientRect();
    const x = ((r.left - root.left) * k) / W, y = ((r.top - root.top) * k - top) / H, w = (r.width * k) / W, h = (r.height * k) / H;
    return y > -0.01 && y + h < 1.01 && w * h >= LEAST / 4 && w * h <= MOST ? { x: Math.max(0, x), y: Math.max(0, y), w, h } : undefined;
  };
  const found = [...src.querySelectorAll('rect,text,image')].flatMap((el) => {
    const region = at(el);
    return region ? [{ el, region }] : [];
  });
  // Lines of one block sit under each other at one edge and one size.
  const blocks: { region: Region; words: string; size: number }[] = [];
  for (const { el, region: r } of found) {
    const said = el.tagName === 'text' ? plain(el.textContent) : '';
    if (!said) continue;
    const size = Number(el.getAttribute('font-size')) || 0;
    const last = blocks.at(-1);
    if (last && last.size === size && Math.abs(last.region.x - r.x) < 0.004 && r.y >= last.region.y && r.y - (last.region.y + last.region.h) < r.h * 0.6) {
      last.region = { x: last.region.x, y: last.region.y, w: Math.max(last.region.w, r.w), h: r.y + r.h - last.region.y };
      last.words = `${last.words} ${said}`;
    } else blocks.push({ region: r, words: said, size });
  }
  const cards = found.flatMap(({ el, region }): Part[] => {
    const fill = el.getAttribute('fill');
    if (el.tagName !== 'rect' || ((!fill || fill === 'none') && !el.getAttribute('stroke'))) return [];
    const inside = blocks.filter((b) => holds(region, b.region));
    return inside.length ? [{ name: nameOf(inside[0]!.words), words: inside.map((b) => b.words).join(' '), region, card: true }] : [];
  });
  const pictures = found.flatMap(({ el, region }): Part[] => (el.tagName === 'image' ? [{ name: nameOf(plain(el.querySelector('title')?.textContent) || 'The picture'), words: '', region, card: false }] : []));
  return [...cards, ...blocks.map((b): Part => ({ name: nameOf(b.words), words: b.words, region: b.region, card: false })), ...pictures];
}

/** Every part of a deck's slide, its HTML page's laid over the picture the hub drew. */
export async function partsOfSlide(src: SVGSVGElement | null, view: BundleView, slide: number): Promise<Part[]> {
  const s = view.deck!.slides[slide];
  if (!s) return [];
  const W = view.width, H = view.deck!.slideHeight;
  const live = s.live;
  const drawn = src ? partsOfPicture(src, view, slide) : [];
  if (!live) return drawn;
  const box: Region = { x: live.x / W, y: live.y / H, w: live.w / W, h: live.h / H };
  const page = (await partsOfPage(live, W, H)).map((p): Part => ({ ...p, region: { x: box.x + p.region.x * box.w, y: box.y + p.region.y * box.h, w: p.region.w * box.w, h: p.region.h * box.h } }));
  return page.length ? [...drawn.filter((p) => !holds(box, p.region) && !same(box, p.region)), ...page] : drawn;
}

const same = (a: Region, b: Region): boolean => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.w - b.w) + Math.abs(a.h - b.h) < 0.02;
const area = (r: Region): number => r.w * r.h;
/** Whether the middle of one region is in another. */
function holds(outer: Region, inner: Region): boolean {
  const x = inner.x + inner.w / 2, y = inner.y + inner.h / 2;
  return x >= outer.x && x <= outer.x + outer.w && y >= outer.y && y <= outer.y + outer.h;
}

/** The part under a point: the smallest that holds it. */
export const partAt = (parts: readonly Part[], x: number, y: number): Part | undefined =>
  parts.filter((p) => holds(p.region, { x, y, w: 0, h: 0 })).sort((a, b) => area(a.region) - area(b.region))[0];

/** How much of a part a drag covers before it takes it. */
const COVERED = 0.6;

/** The parts a drag takes: each one it covers most of, and a card in place of what is in it. */
export function partsUnder(parts: readonly Part[], band: Region): Part[] {
  const hit = parts.filter(({ region: r }) => {
    const w = Math.min(band.x + band.w, r.x + r.w) - Math.max(band.x, r.x), h = Math.min(band.y + band.h, r.y + r.h) - Math.max(band.y, r.y);
    return w > 0 && h > 0 && w * h >= COVERED * area(r);
  });
  return hit.filter((p) => !hit.some((c) => c !== p && c.card && area(c.region) > area(p.region) && holds(c.region, p.region)));
}

/** The one region that holds them all. */
export function around(parts: readonly Pick<Part, 'region'>[]): Region {
  const x = Math.min(...parts.map((p) => p.region.x)), y = Math.min(...parts.map((p) => p.region.y));
  return { x, y, w: Math.max(...parts.map((p) => p.region.x + p.region.w)) - x, h: Math.max(...parts.map((p) => p.region.y + p.region.h)) - y };
}

/** A whole slide, as a region of it. */
export const WHOLE: Region = { x: 0, y: 0, w: 1, h: 1 };

/** Which slide an anchor is on: its place, its id, and its neighbors, which find it again after the deck changes. */
function slideOf(view: BundleView, slide: number): Pick<SlideAnchor, 'kind' | 'view' | 'slide' | 'id' | 'beside' | 'title'> {
  const slides = view.deck!.slides;
  const title = plain(slides[slide]?.title).slice(0, 300);
  const id = slides[slide]?.id, before = slides[slide - 1]?.id, after = slides[slide + 1]?.id;
  return { kind: 'slide', view: view.id, slide, ...(id ? { id, beside: { ...(before ? { before } : {}), ...(after ? { after } : {}) } } : {}), ...(title ? { title } : {}) };
}

/** What a comment on the slide itself points at. */
export const wholeOf = (view: BundleView, slide: number): SlideAnchor => ({ ...slideOf(view, slide), whole: true, region: WHOLE, words: '' });

/** What a comment on some parts, or on an area with none, points at. */
export function anchorOf(view: BundleView, slide: number, picked: readonly Part[], area: Region | undefined, parts: readonly Part[]): SlideAnchor | undefined {
  const region = picked.length ? around(picked) : area;
  if (!region) return undefined;
  const said = picked.length ? picked : parts.filter((p) => !p.card && holds(region, p.region));
  return {
    ...slideOf(view, slide),
    region: tidy(region),
    words: said.map((p) => p.words).filter(Boolean).join(' ').slice(0, WORDS_MAX),
    ...(picked.length ? { parts: picked.map((p) => ({ name: p.name, region: tidy(p.region) })) } : {}),
  };
}

const at4 = (v: number): number => Math.round(Math.min(1, Math.max(0, v)) * 10_000) / 10_000;
const tidy = (r: Region): Region => ({ x: at4(r.x), y: at4(r.y), w: at4(r.w), h: at4(r.h) });
