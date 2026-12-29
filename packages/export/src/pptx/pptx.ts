/**
 * A deck as a PowerPoint file (VAN-5009). Each slide is placed exactly as
 * the hub draws it, then written as things PowerPoint can edit: the title in
 * the slide's title placeholder, bullets as bulleted paragraphs, other words
 * as text boxes, rules and table cells as shapes, a view as native boxes and
 * lines, and the speaker's notes in the notes. The style becomes the theme:
 * its colors are the color scheme and its face both theme fonts.
 */
import { strToU8, zipSync } from 'fflate';
import { figureOf, layoutView, RULES, SLIDE_LAYOUTS, type Layout, type LayoutBox, type SlideFigure, type SlideItem } from '@vantage/layout';
import { isLiveView, splitAway, splitKeys, type Model, type ResolvedDeckView } from '@vantage/model';
import { assetHref, coverTheme, docFileRef, drawDeck, isHtmlSlide, panelPaint, renderPng, renderSvg, slideTone, type DeckResources, type DrawnSlide, type Resources, type Theme, type ThemeName } from '@vantage/render';
import * as P from './parts.ts';
import { drawsAsShapes, Ids, path, picture, rect, table, textBox, txBody, viewShapes, type Para, type Run } from './shapes.ts';

const S = RULES.slide;

export interface PptxOptions extends DeckResources {
  readonly theme?: ThemeName;
}

/** The package's pictures, each written once and named by what drew it. */
class Media {
  readonly files: Record<string, Uint8Array> = {};
  private readonly byKey = new Map<string, string>();

  add(key: string, make: () => { bytes: Uint8Array; ext: string } | undefined): string | undefined {
    const known = this.byKey.get(key);
    if (known !== undefined) return known;
    const made = make();
    if (!made) return undefined;
    const name = `image${this.byKey.size + 1}.${made.ext}`;
    this.files[`ppt/media/${name}`] = made.bytes;
    this.byKey.set(key, name);
    return name;
  }
}

/** A picture from an address a picture draws from: a png or jpg as it is, anything else drawn to png. */
function fromHref(href: string, w: number, h: number): { bytes: Uint8Array; ext: string } | undefined {
  const m = /^data:([^;,]+);base64,(.*)$/.exec(href);
  if (!m) return undefined;
  const bytes = new Uint8Array(Buffer.from(m[2]!, 'base64'));
  if (m[1] === 'image/png') return { bytes, ext: 'png' };
  if (m[1] === 'image/jpeg') return { bytes, ext: 'jpeg' };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><image href="${href}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid meet"/></svg>`;
  return m[1] === 'image/svg+xml' ? { bytes: renderPng(svg, { width: Math.round(w * 2) }).bytes, ext: 'png' } : undefined;
}

export function renderPptx(model: Model, view: ResolvedDeckView, opts: PptxOptions = {}): Uint8Array<ArrayBuffer> {
  const deck = drawDeck(model, view, opts);
  if (!deck) throw new Error(`deck ${view.id} reads ${view.file ?? 'its text'}, which the document does not carry`);
  const theme = deck.theme;
  const face = deck.style?.style.font?.family ?? 'Inter';
  const media = new Media();
  const files: Record<string, Uint8Array> = {};
  const put = (path: string, xml: string): void => void (files[path] = strToU8(xml));
  const views = new Map<string, Drawn>();
  // A slide embeds a view of its own document, or one of another document of the workspace (`map>seam`), drawn with that document's icons.
  const layoutOf = (id: string): Drawn | undefined => {
    if (!views.has(id)) {
      const at = splitAway(id);
      const from = at ? opts.away?.model(at.document) : model;
      const v = from?.views.find((x) => x.id === (at?.ref ?? id));
      if (from && v && v.kind !== 'doc' && v.kind !== 'deck' && !isLiveView(v.kind)) views.set(id, { layout: figureOf(layoutView(from, v)), res: at ? (opts.away?.resources(at.document) ?? {}) : opts });
    }
    return views.get(id);
  };
  deck.slides.forEach((slide, i) => {
    const rels: P.Rel[] = [
      { id: 'rId1', type: P.REL_TYPE.layout, target: `../slideLayouts/slideLayout${SLIDE_LAYOUTS.indexOf(slide.layout as (typeof SLIDE_LAYOUTS)[number]) + 1}.xml` },
      { id: 'rId2', type: P.REL_TYPE.notes, target: `../notesSlides/notesSlide${i + 1}.xml` },
    ];
    const relFor = (name: string | undefined): string | undefined => {
      if (name === undefined) return undefined;
      const target = `../media/${name}`;
      const known = rels.find((r) => r.target === target);
      if (known) return known.id;
      const id = `rId${rels.length + 1}`;
      rels.push({ id, type: P.REL_TYPE.image, target });
      return id;
    };
    const linkFor = (url: string): string => {
      const known = rels.find((r) => r.external && r.target === url);
      if (known) return known.id;
      const id = `rId${rels.length + 1}`;
      rels.push({ id, type: P.REL_TYPE.hyperlink, target: url, external: true });
      return id;
    };
    const cover = slide.layout === 'cover';
    const ctx: SlideWrite = { theme: cover ? coverTheme(theme, deck.style) : theme, face, ids: new Ids(), cover, media, relFor, linkFor, layoutOf, view, model, opts, coverArt: deck.style?.cover, logoHref: deck.style?.logo?.href, covered: slide.frame.items.some((it) => (it.kind === 'panel' && it.role === 'band') || it.kind === 'art') };
    const content = deck.parsed.slides[i];
    put(`ppt/slides/slide${i + 1}.xml`, slideXml(slide, ctx, content?.table ? [content.table.header, ...content.table.rows] : undefined));
    put(`ppt/slides/_rels/slide${i + 1}.xml.rels`, P.rels(rels));
    put(`ppt/notesSlides/notesSlide${i + 1}.xml`, P.notesSlide(slide.notes ?? ''));
    put(`ppt/notesSlides/_rels/notesSlide${i + 1}.xml.rels`, P.notesSlideRels(i + 1));
  });
  const n = deck.slides.length;
  const title = { x: S.padX, y: S.padTop, w: S.width - S.padX * 2, h: S.title * S.titleLine * S.titleLines };
  const colors: P.ThemeColors = { ink: theme.ink, canvas: theme.canvas, muted: theme.muted, fill: theme.headFill, accents: [theme.accent, theme.families.blue.stroke, theme.families.emerald.stroke, theme.families.amber.stroke, theme.families.violet.stroke, theme.families.teal.stroke] };
  put('_rels/.rels', P.rootRels());
  put('docProps/core.xml', P.coreProps(view.title));
  put('docProps/app.xml', P.appProps(n));
  put('ppt/presentation.xml', P.presentation(n));
  put('ppt/_rels/presentation.xml.rels', P.presentationRels(n));
  put('ppt/presProps.xml', P.PRES_PROPS);
  put('ppt/viewProps.xml', P.VIEW_PROPS);
  put('ppt/tableStyles.xml', P.TABLE_STYLES);
  // The style's logo sits on the master, where an editor keeps a brand; a cover that leaves it off hides the master's shapes.
  const placed = deck.slides.flatMap((sl) => sl.frame.items.filter((it) => it.kind === 'logo' && sl.layout !== 'cover'))[0] ?? deck.slides.flatMap((sl) => sl.frame.items.filter((it) => it.kind === 'logo'))[0];
  const logoFile = placed && placed.kind === 'logo' && deck.style?.logo ? media.add('logo', () => fromHref(deck.style!.logo!.href, placed.w, placed.h)) : undefined;
  const logoXml = placed && placed.kind === 'logo' && logoFile ? picture(new Ids(), `rId${SLIDE_LAYOUTS.length + 2}`, placed.x, placed.y, placed.w, placed.h, 'Logo') : '';
  put('ppt/slideMasters/slideMaster1.xml', P.slideMaster(face, title, logoXml));
  put('[Content_Types].xml', P.contentTypes(n, Object.keys(media.files)));
  put('ppt/slideMasters/_rels/slideMaster1.xml.rels', P.slideMasterRels(logoFile));
  const coverBare = deck.style?.style.logo?.cover === false;
  SLIDE_LAYOUTS.forEach((name, i) => {
    put(`ppt/slideLayouts/slideLayout${i + 1}.xml`, P.slideLayout(name, title, name === 'cover' && coverBare));
    put(`ppt/slideLayouts/_rels/slideLayout${i + 1}.xml.rels`, P.slideLayoutRels());
  });
  put('ppt/theme/theme1.xml', P.theme(deck.style?.ref ?? 'Vantage', colors, face));
  put('ppt/theme/theme2.xml', P.theme('Notes', colors, face));
  put('ppt/notesMasters/notesMaster1.xml', P.notesMaster());
  put('ppt/notesMasters/_rels/notesMaster1.xml.rels', P.notesMasterRels());
  const zipped = zipSync({ ...files, ...media.files }, { level: 6 });
  return new Uint8Array(zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength) as ArrayBuffer);
}

/** A view a slide embeds: its layout, and what its own document draws it with. */
interface Drawn {
  readonly layout: Layout;
  readonly res: Resources;
}

interface SlideWrite {
  readonly theme: Theme;
  readonly face: string;
  readonly ids: Ids;
  readonly cover: boolean;
  readonly media: Media;
  readonly relFor: (media: string | undefined) => string | undefined;
  /** The relationship of a web address a run links to. */
  readonly linkFor: (url: string) => string;
  readonly layoutOf: (view: string) => Drawn | undefined;
  readonly view: ResolvedDeckView;
  readonly model: Model;
  readonly opts: PptxOptions;
  /** The style's cover picture, as an address and its shape. */
  readonly coverArt: { readonly href: string; readonly ratio: number } | undefined;
  readonly logoHref: string | undefined;
  /** Whether a band or the cover's picture lies over the master's logo, so the slide carries the logo itself. */
  readonly covered: boolean;
}

function slideXml(slide: DrawnSlide, c: SlideWrite, rows: readonly (readonly string[])[] | undefined): string {
  // A table's cells and their words go in as one table PowerPoint can edit.
  const cells = slide.frame.items.filter((it): it is Extract<SlideItem, { kind: 'cell' }> => it.kind === 'cell');
  const inCell = (it: SlideItem): boolean => it.kind === 'cell' || (it.kind === 'text' && cells.some((cl) => it.x >= cl.x && it.x < cl.x + cl.w && it.y >= cl.y && it.y < cl.y + cl.h));
  const tableXml = rows && cells.length ? tableOf(cells, rows, c) : '';
  const shapes = slide.frame.items.filter((it) => !(tableXml && inCell(it))).map((it) => itemXml(it, c)).join('') + tableXml;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld ${P.NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="${c.theme.canvas.replace('#', '').toUpperCase()}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
}

function tableOf(cells: readonly Extract<SlideItem, { kind: 'cell' }>[], rows: readonly (readonly string[])[], c: SlideWrite): string {
  const xs = [...new Set(cells.map((cl) => cl.x))].sort((a, b) => a - b);
  const ys = [...new Set(cells.map((cl) => cl.y))].sort((a, b) => a - b);
  const widths = xs.map((x) => cells.find((cl) => cl.x === x)!.w);
  const heights = ys.map((y) => cells.find((cl) => cl.y === y)!.h);
  return table(c.ids, xs[0]!, ys[0]!, widths, heights, rows.slice(0, ys.length), c.face, { ink: c.theme.ink, muted: c.theme.muted, rule: c.theme.rule, fill: c.theme.headFill, size: S.cell, headSize: S.headCell });
}

/** A run cut at each key the copy links (VAN-0005), the key's own run linking to its thing. */
function linkedRuns(run: Run, c: SlideWrite): Run[] {
  const keys = c.opts.keys;
  if (!keys) return [run];
  const out: Run[] = [];
  let words = '';
  for (const p of splitKeys(run.text)) {
    const hit = 'key' in p ? keys.get(p.key) : undefined;
    if (!hit || !('key' in p)) {
      words += 'key' in p ? p.key : p.text;
      continue;
    }
    if (words) out.push({ ...run, text: words });
    out.push({ ...run, text: p.key, link: c.linkFor(hit.url) });
    words = '';
  }
  if (words || !out.length) out.push({ ...run, text: words });
  return out;
}

function itemXml(it: SlideItem, c: SlideWrite): string {
  switch (it.kind) {
    case 'text': {
      // A box a little wider than the measured words, so a face PowerPoint draws a touch wider wraps where the hub did.
      const w = Math.max(it.text.width * 1.08 + it.size * 0.5, it.size);
      const x = it.anchor === 'end' ? it.x - w : it.anchor === 'middle' ? it.x - w / 2 : it.x;
      const para: Para = { runs: linkedRuns({ text: it.text.lines.join(' '), size: it.size, color: slideTone(c.theme, it.tone), bold: it.weight !== 'regular' }, c), align: it.anchor === 'end' ? 'r' : it.anchor === 'middle' ? 'ctr' : 'l', line: it.text.lineHeight / it.size };
      if (it.role === 'title') return P.titlePlaceholder(c.ids.next(), c.cover, { x, y: it.y, w, h: it.text.height }, txBody([para], c.face).replace(/^<p:txBody><a:bodyPr[^>]*>(?:<a:noAutofit\/>)?<\/a:bodyPr><a:lstStyle\/>/, '').replace(/<\/p:txBody>$/, ''));
      if (it.role === 'footer') return textBox(c.ids, x, it.y, w, it.text.height, [para], c.face, 'Footer', it.anchor === 'end' ? { type: 'sldNum', idx: 12 } : { type: 'ftr', idx: it.anchor === 'middle' ? 13 : 11 });
      if (it.role === 'bullet' || it.role === 'sub-bullet') {
        const indent = S.bulletIndent;
        return textBox(c.ids, it.x - indent, it.y, w + indent, it.text.height, [{ ...para, bullet: { indent, color: it.role === 'bullet' ? c.theme.accent : c.theme.muted, level: it.role === 'sub-bullet' ? 1 : 0, ...(it.number !== undefined ? { number: it.number } : {}) } }], c.face, 'Bullet');
      }
      // PowerPoint numbers a numbered item itself.
      if (it.role === 'marker') return '';
      return textBox(c.ids, x, it.y, w, it.text.height, [para], c.face);
    }
    case 'dot':
      return '';
    case 'rule':
      return rect(c.ids, it.x, it.y, it.w, it.h, slideTone(c.theme, it.tone));
    case 'cell':
      return rect(c.ids, it.x, it.y, it.w, it.h, it.head ? c.theme.headFill : undefined, { color: c.theme.rule, width: 1 });
    case 'logo': {
      // The logo is the master's, drawn once for every slide, unless a band or the cover's picture lies over it.
      const href = c.logoHref;
      const rel = c.covered && href ? c.relFor(c.media.add('logo', () => fromHref(href, it.w, it.h))) : undefined;
      return rel ? picture(c.ids, rel, it.x, it.y, it.w, it.h, 'Logo') : '';
    }
    case 'panel': {
      const paint = panelPaint(c.theme, it.role);
      const geom = it.radius ? 'roundRect' : 'rect';
      return rect(c.ids, it.x, it.y, it.w, it.h, paint.fill, paint.line ? { color: paint.line, width: 2 } : undefined, geom, it.radius ? (it.radius / Math.min(it.w, it.h)) * 100000 : undefined);
    }
    case 'art': {
      const art = c.coverArt;
      const rel = art ? c.relFor(c.media.add('cover', () => fromHref(art.href, it.h * art.ratio, it.h))) : undefined;
      return rel && art ? picture(c.ids, rel, it.x, it.y, it.w, it.h, 'Cover', art.ratio) : '';
    }
    case 'bar':
      return rect(c.ids, it.x, it.y, it.w, it.h, slideTone(c.theme, it.tone));
    case 'line':
      return path(c.ids, it.points, slideTone(c.theme, it.tone), S.chartStroke);
    case 'figure':
      return figureXml(it.figure, { x: it.x, y: it.y, w: it.w, h: it.h }, c);
  }
}

function figureXml(f: SlideFigure, box: { x: number; y: number; w: number; h: number }, c: SlideWrite): string {
  if (f.kind === 'view') {
    const drawn = c.layoutOf(f.ref);
    if (!drawn) return '';
    const { layout, res } = drawn;
    if (drawsAsShapes(layout)) return viewShapes(c.ids, layout, c.theme, c.face, box, (b: LayoutBox) => iconRel(b, c, res));
    const rel = c.relFor(c.media.add(`view:${f.ref}`, () => ({ bytes: renderPng(renderSvg(layout, { theme: c.theme.name, ...c.opts, ...res }), { width: Math.round(box.w * 2) }).bytes, ext: 'png' })));
    return rel ? picture(c.ids, rel, box.x, box.y, box.w, box.h, f.alt || layout.title) : '';
  }
  const ref = /^https?:/i.test(f.ref) ? f.ref : docFileRef(c.view, f.ref);
  if (isHtmlSlide(f.ref)) {
    const drawn = c.opts.slides?.get(ref);
    const slide = drawn ? c.relFor(c.media.add(`pic:${ref}`, () => ({ bytes: drawn, ext: 'png' }))) : undefined;
    return slide ? picture(c.ids, slide, box.x, box.y, box.w, box.h, f.alt) : '';
  }
  const href = assetHref(ref, c.opts.assets);
  const rel = href ? c.relFor(c.media.add(`pic:${ref}`, () => fromHref(href, box.w, box.h))) : undefined;
  return rel ? picture(c.ids, rel, box.x, box.y, box.w, box.h, f.alt) : '';
}

function iconRel(b: LayoutBox, c: SlideWrite, res: Resources): string | undefined {
  const icon = b.icon;
  const svg = icon ? res.icons?.get(icon.id) : undefined;
  if (!icon || !svg) return undefined;
  const color = c.theme.families.slate.stroke;
  return c.relFor(c.media.add(`icon:${icon.id}`, () => ({ bytes: renderPng(svg.replace(/currentColor/g, color), { width: 96 }).bytes, ext: 'png' })));
}
