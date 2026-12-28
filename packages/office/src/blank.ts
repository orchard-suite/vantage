/**
 * A new Word or Excel file with nothing in it, the parts Word and Excel
 * open without a repair: what a new file in a person's store starts from
 * before its text is written in (VAN-5028 point 8).
 */
import { strToU8, zipSync } from 'fflate';

const esc = (n: string): string => n.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const PKG = 'http://schemas.openxmlformats.org/package/2006';
const DOC = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const OFFICE = 'application/vnd.openxmlformats-officedocument';

const types = (parts: Readonly<Record<string, string>>): string =>
  `${XML}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${Object.entries(parts)
    .map(([part, type]) => `<Override PartName="/${part}" ContentType="${OFFICE}.${type}"/>`)
    .join('')}</Types>`;

const rels = (list: readonly (readonly [string, string])[]): string =>
  `${XML}<Relationships xmlns="${PKG}/relationships">${list.map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${DOC}/${type}" Target="${target}"/>`).join('')}</Relationships>`;

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
/** What a paragraph takes where nothing says otherwise: a new Word file's own face and size, with room between paragraphs. */
const DEFAULTS = '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:eastAsia="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>';
const HEADING = (n: number): string => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${36 - n * 4}"/></w:rPr></w:style>`;

const BULLET = (level: number): string => `<w:lvl w:ilvl="${level}"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="${['\u2022', 'o', '\u25AA'][level]}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (level + 1)}" w:hanging="360"/></w:pPr></w:lvl>`;

/** What a new Word file holds beside its styles: its body, the numbered lists and links and pictures the body names, and the pictures' bytes. */
export interface WordBody {
  readonly body: string;
  /** Each numbered list, by the number its lines name, from 2 on: each counts from its own start. */
  readonly numbered?: readonly { readonly id: number; readonly start: number }[];
  /** Links and pictures by the id the body names. */
  readonly links?: readonly { readonly id: string; readonly to: string }[];
  readonly pictures?: readonly { readonly id: string; readonly name: string; readonly bytes: Uint8Array }[];
}

const STEP = (level: number): string => `<w:lvl w:ilvl="${level}"><w:start w:val="1"/><w:numFmt w:val="${['decimal', 'lowerLetter', 'lowerRoman'][level]}"/><w:lvlText w:val="%${level + 1}."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (level + 1)}" w:hanging="360"/></w:pPr></w:lvl>`;
const DRAWN = ['wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"', 'a="http://schemas.openxmlformats.org/drawingml/2006/main"', 'pic="http://schemas.openxmlformats.org/drawingml/2006/picture"'].map((n) => ` xmlns:${n}`).join('');

/** A Word file of a body, with the styles its headings, lists, and links name. */
export function wordFile({ body, numbered = [], links = [], pictures = [] }: WordBody): Uint8Array {
  const types0 = types({ 'word/document.xml': 'wordprocessingml.document.main+xml', 'word/styles.xml': 'wordprocessingml.styles+xml', 'word/numbering.xml': 'wordprocessingml.numbering+xml' });
  const extra = [
    ...links.map((l) => `<Relationship Id="${l.id}" Type="${DOC}/hyperlink" Target="${esc(l.to)}" TargetMode="External"/>`),
    ...pictures.map((p) => `<Relationship Id="${p.id}" Type="${DOC}/image" Target="media/${esc(p.name)}"/>`),
  ].join('');
  return zipSync({
    '[Content_Types].xml': strToU8(pictures.length ? types0.replace('<Default Extension="xml"', '<Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="xml"') : types0),
    '_rels/.rels': strToU8(rels([['officeDocument', 'word/document.xml']])),
    'word/_rels/document.xml.rels': strToU8(rels([['styles', 'styles.xml'], ['numbering', 'numbering.xml']]).replace('</Relationships>', `${extra}</Relationships>`)),
    'word/document.xml': strToU8(`${XML}<w:document xmlns:w="${W}" xmlns:r="${DOC}"${pictures.length ? DRAWN : ''}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`),
    'word/numbering.xml': strToU8(
      `${XML}<w:numbering xmlns:w="${W}"><w:abstractNum w:abstractNumId="0">${[0, 1, 2].map(BULLET).join('')}</w:abstractNum>${numbered.length ? `<w:abstractNum w:abstractNumId="1">${[0, 1, 2].map(STEP).join('')}</w:abstractNum>` : ''}<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${numbered.map((n) => `<w:num w:numId="${n.id}"><w:abstractNumId w:val="1"/>${[0, 1, 2].map((l) => `<w:lvlOverride w:ilvl="${l}"><w:startOverride w:val="${l === 0 ? n.start : 1}"/></w:lvlOverride>`).join('')}</w:num>`).join('')}</w:numbering>`,
    ),
    'word/styles.xml': strToU8(
      `${XML}<w:styles xmlns:w="${W}">${DEFAULTS}<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${[1, 2, 3].map(HEADING).join('')}<w:style w:type="paragraph" w:styleId="ListBullet"><w:name w:val="List Bullet"/><w:basedOn w:val="Normal"/><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr><w:contextualSpacing/></w:pPr></w:style></w:styles>`,
    ),
    ...Object.fromEntries(pictures.map((p) => [`word/media/${p.name}`, p.bytes])),
  });
}

/** A Word file with one empty paragraph, and the styles its headings and lists name. */
export const blankWord = (): Uint8Array => wordFile({ body: '<w:p/>' });

const S = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';

/** An Excel file with an empty sheet for each name, in order, as the text form names them. */
export function blankExcel(sheets: readonly string[] = ['Sheet1']): Uint8Array {
  const names = sheets.length ? sheets : ['Sheet1'];
  const parts: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(types({ 'xl/workbook.xml': 'spreadsheetml.sheet.main+xml', ...Object.fromEntries(names.map((_, i) => [`xl/worksheets/sheet${i + 1}.xml`, 'spreadsheetml.worksheet+xml'])) })),
    '_rels/.rels': strToU8(rels([['officeDocument', 'xl/workbook.xml']])),
    'xl/_rels/workbook.xml.rels': strToU8(rels(names.map((_, i) => ['worksheet', `worksheets/sheet${i + 1}.xml`] as const))),
    'xl/workbook.xml': strToU8(`${XML}<workbook xmlns="${S}" xmlns:r="${DOC}"><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`),
  };
  // An empty sheet still opens its cells' element, so cells can be added to it.
  names.forEach((_, i) => (parts[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(`${XML}<worksheet xmlns="${S}"><sheetData></sheetData></worksheet>`)));
  return zipSync(parts);
}
