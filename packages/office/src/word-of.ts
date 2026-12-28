/**
 * A page of words as a new Word file (VAN-5028 point 8): the HTML a page
 * is drawn to, block by block, in the styles a new Word file holds, so
 * its headings, lists, tables, links, and pictures are Word's own and can
 * be edited there. It reads only the HTML the page renderer writes: tags
 * that close, and no script.
 */
import { wordFile } from './blank.ts';
import { escapeXml, unescapeXml } from './ooxml.ts';

/** A picture the page shows, as Word can hold it, at its size on the page. */
export interface WordPicture {
  readonly bytes: Uint8Array;
  readonly type: 'png' | 'jpg';
  readonly width: number;
  readonly height: number;
}

interface El {
  readonly tag: string;
  readonly at: Readonly<Record<string, string>>;
  readonly kids: (El | string)[];
  /** The element as it was written: what a drawn picture is read from. */
  raw: string;
}

const VOID = new Set(['br', 'hr', 'img']);
const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[^\s=>/]+(?:="[^"]*")?)*)\s*(\/?)>/g;
const named = (s: string): string => unescapeXml(s.replace(/&nbsp;/g, ' '));

/** The page's HTML as a tree; a drawn picture stays whole. */
function tree(html: string): El {
  const root: El = { tag: '', at: {}, kids: [], raw: '' };
  const open: { el: El; start: number }[] = [{ el: root, start: 0 }];
  let from = 0;
  const say = (to: number): void => void (to > from && open.at(-1)!.el.kids.push(named(html.slice(from, to))));
  TAG.lastIndex = 0;
  for (let m = TAG.exec(html); m; m = TAG.exec(html)) {
    say(m.index);
    from = TAG.lastIndex;
    const tag = m[2]!.toLowerCase();
    if (m[1]) {
      const at = open.findLastIndex((o) => o.el.tag === tag);
      if (at > 0) for (const o of open.splice(at)) o.el.raw = html.slice(o.start, from);
      continue;
    }
    const el: El = { tag, at: Object.fromEntries([...m[3]!.matchAll(/([^\s=]+)(?:="([^"]*)")?/g)].map((a) => [a[1]!, named(a[2] ?? '')])), kids: [], raw: m[0] };
    open.at(-1)!.el.kids.push(el);
    if (tag === 'svg') {
      // A picture's own marks are not the page's.
      let depth = 1;
      const ends = /<(\/?)svg(?=[\s>])[^>]*?(\/?)>/g;
      ends.lastIndex = from;
      for (let e = ends.exec(html); e && depth > 0; e = depth > 0 ? ends.exec(html) : null) {
        if (!e[2]) depth += e[1] ? -1 : 1;
        if (depth === 0) from = TAG.lastIndex = ends.lastIndex;
      }
      el.raw = html.slice(m.index, from);
    } else if (!VOID.has(tag) && !m[4]) open.push({ el, start: m.index });
  }
  say(html.length);
  return root;
}

interface Look {
  readonly bold?: boolean;
  readonly italic?: boolean;
  readonly strike?: boolean;
  readonly code?: boolean;
  readonly muted?: boolean;
}
interface Para {
  /** The settings the next paragraph takes: a list's line marks its first alone. */
  readonly pPr: () => string;
  readonly look: Look;
}

const EMU = 9525;
const PAGE_WIDE = 624;
const BLOCKS = new Set(['p', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'pre', 'blockquote', 'div', 'figure', 'figcaption', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'svg']);
const holdsBlock = (e: El): boolean => e.kids.some((k) => typeof k !== 'string' && (BLOCKS.has(k.tag) || holdsBlock(k)));

/** A new Word file of a page: `pictureOf` answers each `img`'s source, or each drawn `svg`, as a picture Word can hold. */
export function wordOf(html: string, pictureOf: (source: string) => WordPicture | undefined): Uint8Array {
  const links: { id: string; to: string }[] = [];
  const pictures: { id: string; name: string; bytes: Uint8Array }[] = [];
  const numbered: { id: number; start: number }[] = [];

  const run = (text: string, l: Look): string => {
    const props = `${l.bold ? '<w:b/>' : ''}${l.italic ? '<w:i/>' : ''}${l.strike ? '<w:strike/>' : ''}`;
    const rPr = `${l.code ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>' : ''}${props}${l.muted ? '<w:sz w:val="18"/>' : ''}`;
    const body = text.split('\n').map((t) => (t ? `<w:t xml:space="preserve">${escapeXml(t)}</w:t>` : '')).join('<w:br/>');
    return `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}${body}</w:r>`;
  };
  const picture = (source: string, words: string): string => {
    const p = pictureOf(source);
    if (!p) return words ? run(words, { italic: true }) : '';
    const n = pictures.length + 1;
    pictures.push({ id: `rIdP${n}`, name: `picture${n}.${p.type}`, bytes: p.bytes });
    const by = Math.min(1, PAGE_WIDE / p.width);
    const size = `cx="${Math.round(p.width * by * EMU)}" cy="${Math.round(p.height * by * EMU)}"`;
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent ${size}/><wp:docPr id="${n}" name="Picture ${n}" descr="${escapeXml(words)}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="picture${n}.${p.type}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdP${n}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${size}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  };

  /** The words of a line, with the look each holds; a line break in the source is a space, as a page shows it. */
  const inline = (kids: readonly (El | string)[], look: Look, pre = false): string =>
    kids
      .map((k): string => {
        if (typeof k === 'string') {
          const t = pre ? k.replace(/\n$/, '') : k.replace(/\s*\n\s*/g, ' ');
          return t ? run(t, look) : '';
        }
        if (k.tag === 'br') return '<w:r><w:br/></w:r>';
        if (k.tag === 'img') return picture(k.at['src'] ?? '', k.at['alt'] ?? '');
        if (k.tag === 'svg') return picture(k.raw, k.at['aria-label'] ?? '');
        const l: Look = k.tag === 'strong' || k.tag === 'b' ? { ...look, bold: true } : k.tag === 'em' || k.tag === 'i' ? { ...look, italic: true } : k.tag === 's' || k.tag === 'del' ? { ...look, strike: true } : k.tag === 'code' ? { ...look, code: true } : look;
        const said = inline(k.kids, l, pre);
        const to = k.tag === 'a' ? k.at['href'] : undefined;
        if (!to || !/^(https?|mailto):/i.test(to) || !said) return said;
        const id = `rIdL${links.length + 1}`;
        links.push({ id, to });
        return `<w:hyperlink r:id="${id}">${said.replace(/<w:r>(<w:rPr>)?/g, (_, p) => (p ? '<w:r><w:rPr><w:u w:val="single"/>' : '<w:r><w:rPr><w:u w:val="single"/></w:rPr>'))}</w:hyperlink>`;
      })
      .join('');
  const para = (pPr: string, runs: string): string => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${runs}</w:p>`;
  const styled = (id: string): string => `<w:pStyle w:val="${id}"/>`;

  /** A box of blocks and loose words: each run of words between blocks is a paragraph. */
  const flow = (kids: readonly (El | string)[], at: Para, list = -1): string => {
    const out: string[] = [];
    let loose: (El | string)[] = [];
    const settle = (): void => {
      if (loose.some((k) => typeof k !== 'string' || k.trim())) out.push(para(at.pPr(), inline(loose.map((k, i) => (typeof k === 'string' && i === 0 ? k.trimStart() : k)), at.look)));
      loose = [];
    };
    for (const k of kids) {
      if (typeof k === 'string' || !(BLOCKS.has(k.tag) || holdsBlock(k))) loose.push(k);
      else {
        settle();
        out.push(block(k, at, list));
      }
    }
    settle();
    return out.join('');
  };

  const block = (e: El, at: Para, list: number): string => {
    const h = /^h([1-6])$/.exec(e.tag);
    if (h) return para(styled(`Heading${Math.min(3, Number(h[1]))}`), inline(e.kids, {}));
    if (e.tag === 'p' || e.tag === 'figcaption') {
      if (holdsBlock(e)) return flow(e.kids, at, list);
      return para(e.tag === 'p' ? at.pPr() : '', inline(e.kids, e.tag === 'figcaption' ? { italic: true, muted: true } : at.look));
    }
    if (e.tag === 'hr') return para('<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr>', '');
    if (e.tag === 'svg') return para('', picture(e.raw, ''));
    if (e.tag === 'pre') return para('<w:spacing w:before="120" w:after="120"/><w:ind w:left="360"/>', inline(e.kids, { code: true }, true));
    if (e.tag === 'blockquote') return flow(e.kids, { pPr: () => '<w:ind w:left="720"/>', look: { ...at.look, italic: true } }, list);
    if (e.tag === 'ul' || e.tag === 'ol') {
      const level = Math.min(2, list + 1);
      let id = 1;
      if (e.tag === 'ol') {
        id = numbered.length + 2;
        numbered.push({ id, start: Number(e.at['start']) || 1 });
      }
      const mark = id === 1 && level === 0 ? styled('ListBullet') : `${id === 1 ? styled('ListBullet') : ''}<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${id}"/></w:numPr>`;
      return e.kids.flatMap((li) => (typeof li === 'string' ? [] : [item(li, mark, at.look, level)])).join('');
    }
    if (e.tag === 'table') return table(e);
    return flow(e.kids, at, list);
  };

  /** A line of a list: its first paragraph takes the mark, and what follows sits under it. */
  const item = (li: El, mark: string, look: Look, level: number): string => {
    let first = true;
    const pPr = (): string => {
      const now = first ? mark : `<w:ind w:left="${720 * (level + 1)}"/>`;
      first = false;
      return now;
    };
    return flow(li.kids, { pPr, look }, level);
  };

  const table = (t: El): string => {
    const rows = t.kids.flatMap((s) => (typeof s === 'string' ? [] : s.tag === 'tr' ? [s] : s.kids.filter((r): r is El => typeof r !== 'string' && r.tag === 'tr')));
    const cells = rows.map((r) => r.kids.filter((c): c is El => typeof c !== 'string'));
    const wide = Math.max(1, ...cells.map((c) => c.length));
    const w = Math.floor(9360 / wide);
    const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="auto"/>`).join('');
    return `<w:tbl><w:tblPr><w:tblW w:w="${w * wide}" w:type="dxa"/><w:tblBorders>${borders}</w:tblBorders><w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${w}"/>`.repeat(wide)}</w:tblGrid>${cells
      .map((c) => `<w:tr>${c[0]?.tag === 'th' ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${Array.from({ length: wide }, (_, i) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/></w:tcPr>${para(`<w:spacing w:after="0"/>${/text-align:\s*right|^right$/.test(`${c[i]?.at['style'] ?? ''}${c[i]?.at['align'] ?? ''}`) ? '<w:jc w:val="right"/>' : ''}`, c[i] ? inline(c[i].kids, c[i].tag === 'th' ? { bold: true } : {}) : '')}</w:tc>`).join('')}</w:tr>`)
      .join('')}</w:tbl>${para('', '')}`;
  };

  const body = flow(tree(html).kids, { pPr: () => '', look: {} });
  return wordFile({ body: body || '<w:p/>', numbered, links, pictures });
}
