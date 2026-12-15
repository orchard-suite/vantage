/**
 * DrawingML shapes for a slide (VAN-5009): text boxes that keep their words
 * editable, filled rectangles, pictures, and a view drawn as native boxes,
 * lines, and labels at the slide's scale, so a diagram stays editable in
 * PowerPoint. Sizes in slide pixels go in as EMU; a type size in slide
 * pixels is half a point.
 */
import type { Layout, LayoutBox, LayoutEdge, TextBlock } from '@vantage/layout';
import { familyOf, type Theme } from '@vantage/render';
import { xmlEsc } from '../common.ts';
import { EMU } from './parts.ts';

const emu = (px: number): number => Math.round(px * EMU);
const hex = (c: string): string => c.replace('#', '').toUpperCase();
/** A type size in slide pixels as PowerPoint's hundredths of a point: a 1920 pixel slide is 960 points wide. */
const sz = (px: number): number => Math.max(100, Math.round(px * 50));

export interface Run {
  readonly text: string;
  readonly size: number;
  readonly color: string;
  readonly bold?: boolean;
  /** The slide relationship of the web address the run links to (VAN-0005). */
  readonly link?: string;
}

export interface Para {
  readonly runs: readonly Run[];
  readonly align?: 'l' | 'ctr' | 'r';
  /** A bullet at this indent, in slide pixels; none for plain text. */
  readonly bullet?: { readonly indent: number; readonly color: string; readonly level?: number; readonly number?: number };
  /** Line height as a share of the type size. */
  readonly line?: number;
}

export class Ids {
  private n = 2;
  next(): number {
    return ++this.n;
  }
}

function paragraph(p: Para, face: string): string {
  const pPr = `<a:pPr algn="${p.align ?? 'l'}"${p.bullet?.level ? ` lvl="${p.bullet.level}"` : ''}${p.bullet ? ` marL="${emu(p.bullet.indent)}" indent="${-emu(p.bullet.indent * 0.6)}"` : ''}>${p.line ? `<a:lnSpc><a:spcPct val="${Math.round(p.line * 100000)}"/></a:lnSpc>` : ''}${p.bullet ? `<a:buClr><a:srgbClr val="${hex(p.bullet.color)}"/></a:buClr>${p.bullet.number !== undefined ? `<a:buFont typeface="+mj-lt"/><a:buAutoNum type="arabicPeriod" startAt="${p.bullet.number}"/>` : '<a:buFont typeface="Arial"/><a:buChar char="•"/>'}` : '<a:buNone/>'}</a:pPr>`;
  const runs = p.runs.map((r) => `<a:r><a:rPr lang="en-US" sz="${sz(r.size)}"${r.bold ? ' b="1"' : ''} dirty="0"><a:solidFill><a:srgbClr val="${hex(r.color)}"/></a:solidFill><a:latin typeface="${xmlEsc(face)}"/>${r.link ? `<a:hlinkClick r:id="${r.link}"/>` : ''}</a:rPr><a:t>${xmlEsc(r.text)}</a:t></a:r>`).join('');
  return `<a:p>${pPr}${runs}</a:p>`;
}

export function txBody(paras: readonly Para[], face: string, anchor: 't' | 'ctr' = 't'): string {
  return `<p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0" anchor="${anchor}"><a:noAutofit/></a:bodyPr><a:lstStyle/>${paras.map((p) => paragraph(p, face)).join('')}</p:txBody>`;
}

const xfrm = (x: number, y: number, w: number, h: number): string => `<a:xfrm><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(Math.max(1, w))}" cy="${emu(Math.max(1, h))}"/></a:xfrm>`;

/** A text box; with `ph`, a footer, number, or date placeholder, so an editor knows it as the slide's frame. */
export function textBox(ids: Ids, x: number, y: number, w: number, h: number, paras: readonly Para[], face: string, name = 'Text', ph?: { type: 'ftr' | 'sldNum'; idx: number }): string {
  const id = ids.next();
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name} ${id}"/><p:cNvSpPr${ph ? '><a:spLocks noGrp="1"/></p:cNvSpPr' : ' txBox="1"/'}><p:nvPr>${ph ? `<p:ph type="${ph.type}" sz="quarter" idx="${ph.idx}"/>` : ''}</p:nvPr></p:nvSpPr><p:spPr>${xfrm(x, y, w, h)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>${txBody(paras, face)}</p:sp>`;
}

export function rect(ids: Ids, x: number, y: number, w: number, h: number, fill: string | undefined, line?: { color: string; width: number; dash?: boolean }, geom = 'rect', adj?: number, text?: string): string {
  const id = ids.next();
  const fillXml = fill ? `<a:solidFill><a:srgbClr val="${hex(fill)}"/></a:solidFill>` : '<a:noFill/>';
  const lineXml = line ? `<a:ln w="${emu(line.width)}"><a:solidFill><a:srgbClr val="${hex(line.color)}"/></a:solidFill>${line.dash ? '<a:prstDash val="dash"/>' : ''}</a:ln>` : '<a:ln><a:noFill/></a:ln>';
  const av = adj !== undefined ? `<a:gd name="adj" fmla="val ${Math.round(adj)}"/>` : '';
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Shape ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(x, y, w, h)}<a:prstGeom prst="${geom}"><a:avLst>${av}</a:avLst></a:prstGeom>${fillXml}${lineXml}</p:spPr>${text ?? ''}</p:sp>`;
}

/** A picture in a box; `ratio`, its own width over its height, cuts it to fill the box as a cover does, where it would otherwise stretch. */
export function picture(ids: Ids, relId: string, x: number, y: number, w: number, h: number, alt: string, ratio?: number): string {
  const id = ids.next();
  return `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Picture ${id}" descr="${xmlEsc(alt)}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${relId}"/>${ratio ? cut(ratio, w / h) : ''}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(x, y, w, h)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
}

/** The source cut that fills a box of one shape with a picture of another, in thousandths of a percent from each side. */
function cut(picture: number, box: number): string {
  if (Math.abs(picture - box) < 1e-3) return '';
  const side = Math.round(((1 - (picture > box ? box / picture : picture / box)) / 2) * 100000);
  return picture > box ? `<a:srcRect l="${side}" r="${side}"/>` : `<a:srcRect t="${side}" b="${side}"/>`;
}

/** A line along points, in slide pixels: a relation's arrow, or a chart's trend. */
export function path(ids: Ids, pts: readonly { x: number; y: number }[], color: string, width: number, ends: { dash?: boolean; head?: boolean; tail?: boolean } = {}): string {
  const minX = Math.min(...pts.map((p) => p.x)), minY = Math.min(...pts.map((p) => p.y));
  const w = Math.max(1, Math.max(...pts.map((p) => p.x)) - minX), h = Math.max(1, Math.max(...pts.map((p) => p.y)) - minY);
  const d = pts.map((p, i) => `<a:${i ? 'lnTo' : 'moveTo'}><a:pt x="${emu(p.x - minX)}" y="${emu(p.y - minY)}"/></a:${i ? 'lnTo' : 'moveTo'}>`).join('');
  const id = ids.next();
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Line ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(minX, minY, w, h)}<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="${emu(w)}" h="${emu(h)}" fill="none">${d}</a:path></a:pathLst></a:custGeom><a:noFill/><a:ln w="${emu(width)}"${ends.tail || ends.head ? '' : ' cap="rnd"'}><a:solidFill><a:srgbClr val="${hex(color)}"/></a:solidFill>${ends.dash ? '<a:prstDash val="dash"/>' : ''}${ends.tail || ends.head ? '' : '<a:round/>'}${ends.head ? '<a:headEnd type="triangle"/>' : ''}${ends.tail ? '<a:tailEnd type="triangle"/>' : ''}</a:ln></p:spPr></p:sp>`;
}

/** A relation's line, with an arrow at its end, and at both ends for a two-way relation. */
function polyline(ids: Ids, e: LayoutEdge, s: number, ox: number, oy: number, color: string): string {
  return path(ids, e.points.map((p) => ({ x: ox + p.x * s, y: oy + p.y * s })), color, Math.max(1, 1.5 * s), { dash: e.kind === 'async' || e.kind === 'observe', head: e.both === true, tail: true });
}

function blockParas(t: TextBlock, color: string, s: number, bold: boolean): Para[] {
  return [{ runs: [{ text: t.lines.join(' '), size: t.size * s, color, bold }], align: t.anchor === 'middle' ? 'ctr' : 'l' }];
}

/** Whether a view draws only boxes and lines, which PowerPoint can hold as shapes; one with lifelines, lanes, or notes goes in as a picture. */
export function drawsAsShapes(layout: Layout): boolean {
  return !(layout.extras ?? []).some((x) => x.kind !== 'badge');
}

/** A view as native shapes, scaled into a box on the slide: containers, boxes with their words, lines with their labels. `icon` gives a box's icon as a picture relation. */
export function viewShapes(ids: Ids, layout: Layout, theme: Theme, face: string, box: { x: number; y: number; w: number; h: number }, icon: (b: LayoutBox) => string | undefined): string {
  const s = Math.min(box.w / layout.width, box.h / layout.height);
  const ox = box.x + (box.w - layout.width * s) / 2, oy = box.y + (box.h - layout.height * s) / 2;
  const out: string[] = [];
  const at = (b: { x: number; y: number }): { x: number; y: number } => ({ x: ox + b.x * s, y: oy + b.y * s });
  const boxes = [...layout.boxes].sort((a, b) => (a.kind === 'container' ? 0 : 1) - (b.kind === 'container' ? 0 : 1) || a.depth - b.depth);
  for (const b of boxes) {
    const p = at(b);
    const fam = familyOf(theme, b.node.color);
    const container = b.kind === 'container';
    const fill = container ? theme.containerFills[Math.min(b.depth, theme.containerFills.length - 1)]! : fam.fill;
    const stroke = container ? theme.containerStroke : fam.stroke;
    const words = [...blockParas(b.name, container ? theme.containerTitle : fam.text, s, b.name.weight !== 'regular'), ...(b.subtitle ? blockParas(b.subtitle, theme.muted, s, false) : [])];
    const inset = Math.max(0, b.name.y * s - 2);
    const body = `<p:txBody><a:bodyPr wrap="square" lIns="${Math.round(b.name.anchor === 'start' ? b.name.x * s * EMU : 4 * EMU)}" tIns="${Math.round(inset * EMU)}" rIns="${4 * EMU}" bIns="0" anchor="t"><a:noAutofit/></a:bodyPr><a:lstStyle/>${words.map((w) => paragraph(w, face)).join('')}</p:txBody>`;
    const geom = container || b.shape === 'rounded' || b.shape === 'pill' ? 'roundRect' : 'rect';
    if (b.iconOnly) out.push(textBox(ids, p.x, p.y + b.name.y * s, b.w * s, b.h * s, words, face));
    else out.push(rect(ids, p.x, p.y, b.w * s, b.h * s, fill, b.frame === 'none' ? undefined : { color: stroke, width: Math.max(0.75, 1.25 * s), dash: b.frame === 'dashed' }, geom, geom === 'roundRect' ? 8000 : undefined, body));
    const rel = b.icon ? icon(b) : undefined;
    if (b.icon && rel) out.push(picture(ids, rel, p.x + b.icon.x * s, p.y + b.icon.y * s, b.icon.size * s, b.icon.size * s, b.node.name));
  }
  for (const e of layout.edges) {
    out.push(polyline(ids, e, s, ox, oy, e.color ? familyOf(theme, e.color).stroke : theme.edge));
    if (e.label) {
      const l = at(e.label);
      out.push(textBox(ids, l.x, l.y, e.label.w * s, e.label.h * s, [{ runs: [{ text: e.label.text, size: e.label.size * s, color: theme.ink }], align: 'ctr' }], face, 'Label'));
    }
  }
  const id = ids.next();
  return `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="${xmlEsc(layout.title)}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="${emu(box.x)}" y="${emu(box.y)}"/><a:ext cx="${emu(box.w)}" cy="${emu(box.h)}"/><a:chOff x="${emu(box.x)}" y="${emu(box.y)}"/><a:chExt cx="${emu(box.w)}" cy="${emu(box.h)}"/></a:xfrm></p:grpSpPr>${out.join('')}</p:grpSp>`;
}

/** A table PowerPoint edits as a table: the head row on its fill, every cell ruled, at the slide's type sizes. */
export function table(ids: Ids, x: number, y: number, widths: readonly number[], heights: readonly number[], rows: readonly (readonly string[])[], face: string, t: { ink: string; muted: string; rule: string; fill: string; size: number; headSize: number }): string {
  const id = ids.next();
  const line = (side: string): string => `<a:${side} w="${emu(1)}"><a:solidFill><a:srgbClr val="${hex(t.rule)}"/></a:solidFill></a:${side}>`;
  const cell = (text: string, head: boolean): string => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="${sz(head ? t.headSize : t.size)}"${head ? ' b="1"' : ''} dirty="0"><a:solidFill><a:srgbClr val="${hex(head ? t.muted : t.ink)}"/></a:solidFill><a:latin typeface="${xmlEsc(face)}"/></a:rPr><a:t>${xmlEsc(text)}</a:t></a:r></a:p></a:txBody><a:tcPr marL="${emu(24)}" marR="${emu(24)}" marT="${emu(16)}" marB="${emu(16)}">${line('lnL')}${line('lnR')}${line('lnT')}${line('lnB')}${head ? `<a:solidFill><a:srgbClr val="${hex(t.fill)}"/></a:solidFill>` : '<a:noFill/>'}</a:tcPr></a:tc>`;
  const w = widths.reduce((a, b) => a + b, 0), h = heights.reduce((a, b) => a + b, 0);
  const body = rows.map((r, ri) => `<a:tr h="${emu(heights[ri] ?? heights[heights.length - 1]!)}">${widths.map((_w, ci) => cell(r[ci] ?? '', ri === 0)).join('')}</a:tr>`).join('');
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Table ${id}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>${widths.map((cw) => `<a:gridCol w="${emu(cw)}"/>`).join('')}</a:tblGrid>${body}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
}
