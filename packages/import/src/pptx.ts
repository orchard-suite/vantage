/**
 * PowerPoint in (VAN-5009). A `.pptx` becomes a deck: one `##` slide per
 * slide, its title from the title placeholder, its body text as bullets at
 * their levels, other text boxes as paragraphs, the first picture as the
 * slide's picture, a table as a pipe table, and the speaker's notes after
 * `Notes:`. A `.potx` becomes a style: the theme's colors, the face it names,
 * the master's first picture as the logo, and its footer words. What cannot
 * come across is listed, slide by slide.
 */
import { strFromU8, unzipSync, type Unzipped } from 'fflate';
import { childElements, descendants, firstChild, parseXml, type XmlElement } from './xml.ts';
import type { PageReport } from './build.ts';

export interface PowerPointDeck {
  readonly title: string;
  readonly markdown: string;
  /** Pictures the slides show, by their path beside the document. */
  readonly files: Readonly<Record<string, Uint8Array>>;
  readonly pages: readonly PageReport[];
}

export interface PowerPointStyle {
  readonly title: string;
  readonly style: Record<string, unknown>;
  readonly files: Readonly<Record<string, Uint8Array>>;
  readonly hints: readonly string[];
}

/** Whether a zip is a PowerPoint package: a presentation, or a template. */
export function isPowerPoint(files: Unzipped): boolean {
  return 'ppt/presentation.xml' in files;
}

/** A PowerPoint file's parts, or none when it is not one. `wordsOnly` leaves its pictures and films packed, so a large deck costs only its words. */
export function unzipPowerPoint(bytes: Uint8Array, wordsOnly = false): Unzipped | undefined {
  try {
    const files = unzipSync(bytes, wordsOnly ? { filter: (f) => /\.(xml|rels)$/i.test(f.name) } : {});
    return isPowerPoint(files) ? files : undefined;
  } catch {
    return undefined;
  }
}

const xml = (files: Unzipped, path: string): XmlElement | undefined => (files[path] ? parseXml(strFromU8(files[path]!)) : undefined);

/** A part's relations by id, each target resolved against the part's folder. */
function relsOf(files: Unzipped, part: string): Map<string, { type: string; target: string }> {
  const dir = part.replace(/[^/]+$/, '');
  const doc = xml(files, `${dir}_rels/${part.slice(dir.length)}.rels`);
  const out = new Map<string, { type: string; target: string }>();
  for (const r of doc ? childElements(doc, 'Relationship') : []) {
    const target = r.attrs['Target'] ?? '';
    const parts = (target.startsWith('/') ? target.slice(1) : `${dir}${target}`).split('/');
    const norm: string[] = [];
    for (const p of parts) p === '..' ? norm.pop() : norm.push(p);
    out.set(r.attrs['Id'] ?? '', { type: (r.attrs['Type'] ?? '').replace(/^.*\//, ''), target: norm.join('/') });
  }
  return out;
}

/** The words of one paragraph: its runs and fields, a line break as a space. */
function words(p: XmlElement): string {
  let out = '';
  const walk = (el: XmlElement): void => {
    for (const c of el.children) {
      if (typeof c === 'string') continue;
      if (c.name === 'a:t') out += c.children.filter((x): x is string => typeof x === 'string').join('');
      else if (c.name === 'a:br') out += ' ';
      else if (c.name !== 'a:pPr' && c.name !== 'a:rPr' && c.name !== 'a:endParaRPr') walk(c);
    }
  };
  walk(p);
  return out.replace(/\s+/g, ' ').trim();
}

const placeholder = (sp: XmlElement): { type: string } | undefined => {
  const ph = descendants(sp, 'p:ph')[0];
  return ph ? { type: ph.attrs['type'] ?? 'body' } : undefined;
};

const mdEscape = (s: string): string => s.replace(/([\\`*_[\]#|])/g, '\\$1');

/** How much of the slide one picture must cover for the slide to be a drawn one. */
const DRAWN_SHARE = 0.9;

/** A picture's file name as a slide title: `02-the-garden.png` reads as `The garden`. */
function nameOfPicture(name: string): string {
  const words = name.replace(/\.[a-z0-9]+$/i, '').replace(/^[\d\s._-]+/, '').replace(/[-_]+/g, ' ').trim();
  return words ? words[0]!.toUpperCase() + words.slice(1) : '';
}

/** Every slide of a presentation as deck Markdown, with its pictures and what was left out. */
export function readPowerPointDeck(files: Unzipped, fallbackTitle: string): PowerPointDeck {
  const pres = xml(files, 'ppt/presentation.xml')!;
  const presRels = relsOf(files, 'ppt/presentation.xml');
  const core = xml(files, 'docProps/core.xml');
  const title = (core ? descendants(core, 'dc:title')[0] : undefined)?.children.filter((c): c is string => typeof c === 'string').join('').trim() || fallbackTitle;
  const out: string[] = [];
  const pictures: Record<string, Uint8Array> = {};
  const pages: PageReport[] = [];
  const ids = new Set<string>();
  const size = descendants(pres, 'p:sldSz')[0];
  const slideArea = Number(size?.attrs['cx'] ?? 0) * Number(size?.attrs['cy'] ?? 0);
  descendants(pres, 'p:sldId').forEach((sld, i) => {
    const part = presRels.get(sld.attrs['r:id'] ?? '')?.target;
    const doc = part ? xml(files, part) : undefined;
    if (!part || !doc) return;
    const rels = relsOf(files, part);
    const dropped: string[] = [];
    let slideTitle = '';
    const paras: string[] = [];
    const bullets: string[] = [];
    let figure: string | undefined;
    let figureName = '';
    let figureArea = 0;
    let table: string | undefined;
    let shapes = 0;
    let bare = 0;
    const tree = descendants(doc, 'p:spTree')[0];
    for (const el of tree ? childElements(tree) : []) {
      if (el.name === 'p:nvGrpSpPr' || el.name === 'p:grpSpPr') continue;
      shapes++;
      if (el.name === 'p:sp') {
        const ph = placeholder(el);
        const body = firstChild(el, 'p:txBody');
        const lines = body ? childElements(body, 'a:p').map((p) => ({ text: words(p), level: Number(firstChild(p, 'a:pPr')?.attrs['lvl'] ?? 0), bullet: !!descendants(p, 'a:buChar').length || !!descendants(p, 'a:buAutoNum').length, number: descendants(p, 'a:buAutoNum')[0]?.attrs['startAt'] })) : [];
        const item = (l: (typeof lines)[number]): string => `${'  '.repeat(Math.min(1, l.level))}${l.number !== undefined ? `${Number(l.number) || 1}.` : '-'} ${mdEscape(l.text)}`;
        const said = lines.filter((l) => l.text);
        if (ph && (ph.type === 'dt' || ph.type === 'ftr' || ph.type === 'sldNum')) continue;
        if (ph && (ph.type === 'title' || ph.type === 'ctrTitle')) slideTitle = said.map((l) => l.text).join(' ');
        else if (ph && (ph.type === 'body' || ph.type === 'obj')) for (const l of said) bullets.push(item(l));
        else if (said.length) for (const l of said) (l.bullet ? bullets.push(item(l)) : paras.push(mdEscape(l.text)));
        else bare++;
      } else if (el.name === 'p:pic') {
        const rel = rels.get(descendants(el, 'a:blip')[0]?.attrs['r:embed'] ?? '');
        const ext = rel?.target.split('.').pop()?.toLowerCase();
        if (!rel || !files[rel.target] || !ext || !['png', 'jpg', 'jpeg', 'gif', 'svg'].includes(ext)) dropped.push(`a picture the hub cannot draw${ext ? ` (.${ext})` : ''}`);
        else if (figure) dropped.push('a second picture; a slide shows one');
        else {
          const path = `assets/slide${i + 1}.${ext === 'jpeg' ? 'jpg' : ext}`;
          pictures[path] = files[rel.target]!;
          figureName = descendants(el, 'p:cNvPr')[0]?.attrs['descr'] ?? '';
          figure = `![${mdEscape(figureName)}](${path})`;
          const box = descendants(el, 'a:ext')[0];
          figureArea = Number(box?.attrs['cx'] ?? 0) * Number(box?.attrs['cy'] ?? 0);
        }
      } else if (el.name === 'p:graphicFrame' && descendants(el, 'a:tbl').length) {
        table = pipeTable(el) || table;
      } else if (el.name === 'p:graphicFrame') dropped.push('a chart or diagram object');
      else if (el.name === 'p:grpSp') dropped.push(`a group of ${childElements(el).length - 2} shapes`);
      else if (el.name === 'p:cxnSp') dropped.push('a connector');
    }
    if (bare) dropped.push(`${bare} shape${bare === 1 ? '' : 's'} with no words (rules, fills, frames)`);
    // A slide that is one picture over the whole slide is a finished slide someone drew: it comes in as drawn, exactly as made.
    const drawn = figure !== undefined && !slideTitle && !paras.length && !bullets.length && !table && slideArea > 0 && figureArea >= slideArea * DRAWN_SHARE;
    const heading = slideTitle || (drawn ? nameOfPicture(figureName) : '') || `Slide ${i + 1}`;
    let id = (heading.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || `slide-${i + 1}`).slice(0, 48);
    while (ids.has(id)) id = `${id}-${i + 1}`;
    ids.add(id);
    const notesPart = [...rels.values()].find((r) => r.type === 'notesSlide')?.target;
    const notesDoc = notesPart ? xml(files, notesPart) : undefined;
    const notes = notesDoc ? descendants(notesDoc, 'p:sp').filter((sp) => placeholder(sp)?.type === 'body').flatMap((sp) => descendants(sp, 'a:p').map(words)).filter(Boolean).join('\n') : '';
    out.push(`## ${mdEscape(heading)} {#${id}}`, '', ...(drawn ? ['layout: drawn', ''] : []));
    for (const block of [paras.join('\n\n'), bullets.join('\n'), table, figure]) if (block) out.push(block, '');
    if (notes) out.push(`Notes: ${notes}`, '');
    pages.push({ name: heading, index: i, shapes, edges: 0, nodes: 0, containers: 0, relations: 0, dropped, hints: [], unmappedStyles: [], warnings: [] });
  });
  return { title, markdown: out.join('\n'), files: pictures, pages };
}

/** The cells of a table as a pipe table; empty when it has no rows. */
function pipeTable(el: XmlElement): string {
  const rows = descendants(el, 'a:tr').map((tr) => childElements(tr, 'a:tc').map((tc) => descendants(tc, 'a:p').map(words).filter(Boolean).join(' ').replace(/\|/g, '\\|')));
  return rows.length ? [`| ${rows[0]!.join(' | ')} |`, `|${rows[0]!.map(() => '---').join('|')}|`, ...rows.slice(1).map((r) => `| ${r.join(' | ')} |`)].join('\n') : '';
}

/**
 * A presentation's words, slide by slide in the order it shows them, for a
 * reader and not to make a deck from: every shape's words, those inside a
 * group too, each table, and the speaker's notes. What holds no words it
 * can read (a picture, a chart, a drawing) is named where it stands, so a
 * reader knows the slide shows more. A hidden slide says it is hidden.
 */
export function powerPointText(files: Unzipped): string {
  const presRels = relsOf(files, 'ppt/presentation.xml');
  const slides = descendants(xml(files, 'ppt/presentation.xml')!, 'p:sldId').flatMap((sld) => {
    const part = presRels.get(sld.attrs['r:id'] ?? '')?.target;
    const doc = part ? xml(files, part) : undefined;
    return part && doc ? [{ part, doc }] : [];
  });
  return slides
    .map(({ part, doc }, i) => {
      let title = '';
      const blocks: string[] = [];
      const read = (el: XmlElement): void => {
        if (el.name === 'p:grpSp') childElements(el).forEach(read);
        // PowerPoint writes a newer kind of shape beside a plain one that stands in for it: read the first.
        else if (el.name === 'mc:AlternateContent') childElements(el).slice(0, 1).flatMap((c) => childElements(c)).forEach(read);
        else if (el.name === 'p:sp') {
          const type = placeholder(el)?.type;
          if (type === 'dt' || type === 'ftr' || type === 'sldNum') return;
          const body = firstChild(el, 'p:txBody');
          const said = (body ? childElements(body, 'a:p') : []).flatMap((p) => {
            const text = words(p);
            return text ? [{ text, level: Number(firstChild(p, 'a:pPr')?.attrs['lvl'] ?? 0) }] : [];
          });
          if (!said.length) return;
          if ((type === 'title' || type === 'ctrTitle') && !title) title = said.map((l) => l.text).join(' ');
          else if (type === 'body' || type === 'obj') blocks.push(said.map((l) => `${'  '.repeat(l.level)}- ${l.text}`).join('\n'));
          else blocks.push(said.map((l) => l.text).join('\n'));
        } else if (el.name === 'p:pic') {
          const of = (descendants(el, 'p:cNvPr')[0]?.attrs['descr'] ?? '').replace(/\s+/g, ' ').trim();
          blocks.push(of ? `[picture: ${of}]` : '[picture]');
        } else if (el.name === 'p:graphicFrame') blocks.push(descendants(el, 'a:tbl').length ? pipeTable(el) : descendants(el, 'c:chart').length ? '[chart]' : '[drawing]');
      };
      const tree = descendants(doc, 'p:spTree')[0];
      if (tree) childElements(tree).forEach(read);
      const notesPart = [...relsOf(files, part).values()].find((r) => r.type === 'notesSlide')?.target;
      const notesDoc = notesPart ? xml(files, notesPart) : undefined;
      const notes = notesDoc ? descendants(notesDoc, 'p:sp').filter((sp) => placeholder(sp)?.type === 'body').flatMap((sp) => descendants(sp, 'a:p').map(words)).filter(Boolean).join('\n') : '';
      const head = `## Slide ${i + 1}${title ? `: ${title}` : ''}${doc.attrs['show'] === '0' ? ' (hidden)' : ''}`;
      return [head, ...blocks.filter(Boolean), ...(notes ? [`Notes: ${notes}`] : [])].join('\n\n');
    })
    .join('\n\n');
}

/** A template's look as a style: the theme's colors and face, the master's first picture as its logo, and its footer words. */
export function readPowerPointStyle(files: Unzipped, fallbackTitle: string): PowerPointStyle {
  const presRels = relsOf(files, 'ppt/presentation.xml');
  const master = [...presRels.values()].find((r) => r.type === 'slideMaster')?.target;
  const masterRels = master ? relsOf(files, master) : new Map<string, { type: string; target: string }>();
  const themePart = [...masterRels.values()].find((r) => r.type === 'theme')?.target ?? [...presRels.values()].find((r) => r.type === 'theme')?.target;
  const theme = themePart ? xml(files, themePart) : undefined;
  const hints: string[] = [];
  const color = (name: string): string | undefined => {
    const slot = theme ? descendants(theme, `a:${name}`)[0] : undefined;
    const c = slot ? (descendants(slot, 'a:srgbClr')[0]?.attrs['val'] ?? descendants(slot, 'a:sysClr')[0]?.attrs['lastClr']) : undefined;
    return c ? `#${c.toLowerCase()}` : undefined;
  };
  const colors = { canvas: color('lt1') ?? '#ffffff', ink: color('dk1') ?? '#000000', muted: color('dk2') ?? color('dk1') ?? '#444444', accent: color('accent1') ?? color('dk1') ?? '#000000', ...(color('lt2') ? { fill: color('lt2')! } : {}) };
  const style: Record<string, unknown> = { colors };
  const face = theme ? descendants(theme, 'a:minorFont')[0] : undefined;
  const family = face ? firstChild(face, 'a:latin')?.attrs['typeface'] : undefined;
  if (family) hints.push(`the template names the face ${family}; add its .ttf files beside the style and a font block to draw and measure in it`);
  const masterDoc = master ? xml(files, master) : undefined;
  const out: Record<string, Uint8Array> = {};
  const pic = masterDoc ? descendants(masterDoc, 'p:pic')[0] : undefined;
  const rel = pic ? masterRels.get(descendants(pic, 'a:blip')[0]?.attrs['r:embed'] ?? '') : undefined;
  const ext = rel?.target.split('.').pop()?.toLowerCase();
  if (rel && files[rel.target] && (ext === 'png' || ext === 'svg')) {
    out[`assets/logo.${ext}`] = files[rel.target]!;
    style['logo'] = { file: `assets/logo.${ext}`, place: 'top-right', height: 40 };
    hints.push('the master\'s first picture became the logo, at the top right; move it with logo.place');
  } else if (rel) hints.push(`the master's picture is a .${ext ?? '?'} file; a logo is an svg or a png`);
  const footer = masterDoc ? descendants(masterDoc, 'p:sp').find((sp) => placeholder(sp)?.type === 'ftr') : undefined;
  const footerWords = footer ? descendants(footer, 'a:p').map(words).filter(Boolean).join(' ') : '';
  if (footerWords) style['frame'] = { footer: footerWords };
  hints.push('custom layouts do not come across; every deck uses the hub\'s own layouts');
  const name = (theme?.attrs['name'] ?? '').trim();
  return { title: name && name !== 'Office Theme' ? name : fallbackTitle, style, files: out, hints };
}
