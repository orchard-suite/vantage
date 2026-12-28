/**
 * Office files for the tests, written the way Word and Excel write them:
 * their namespaces, revision marks, spell-check marks, bookmarks, a picture,
 * a table, a list, shared strings and formulas, the order Excel works them
 * out in, and a sensitivity label in the file's custom properties.
 */
import { strToU8, zipSync } from 'fflate';

const TYPES_W = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/custom.xml" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/></Types>`;

const ROOT_RELS = (main: string, type: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${main}"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties" Target="docProps/custom.xml"/></Relationships>`;

/** The sensitivity label, as Microsoft's labels write it into a file's custom properties. */
export const LABEL = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="2" name="MSIP_Label_00000000-0000-0000-0000-000000000001_Enabled"><vt:lpwstr>true</vt:lpwstr></property><property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="3" name="MSIP_Label_00000000-0000-0000-0000-000000000001_Name"><vt:lpwstr>Internal</vt:lpwstr></property></Properties>`;

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/></w:style><w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/></w:style></w:styles>`;

const P = (rsid: string, pPr: string, runs: string): string => `<w:p w14:paraId="${rsid}" w:rsidR="00A1${rsid.slice(0, 4)}" w:rsidRDefault="00A1${rsid.slice(0, 4)}">${pPr}${runs}</w:p>`;
const R = (t: string, rPr = ''): string => `<w:r>${rPr}<w:t${/^\s|\s$/.test(t) ? ' xml:space="preserve"' : ''}>${t}</w:t></w:r>`;
const BOLD = '<w:rPr><w:b/><w:bCs/></w:rPr>';
const LIST = (lvl: number): string => `<w:pPr><w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="${lvl}"/><w:numId w:val="1"/></w:numPr></w:pPr>`;
const CELL = (t: string): string => `<w:tc><w:tcPr><w:tcW w:w="4675" w:type="dxa"/></w:tcPr>${P('5A00AA01', '', R(t))}</w:tc>`;
const ROW = (...cells: string[]): string => `<w:tr w:rsidR="00B1C2D3">${cells.map(CELL).join('')}</w:tr>`;

const DOCUMENT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:wpc="http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" mc:Ignorable="w14"><w:body>${[
  P('1A2B3C01', '<w:pPr><w:pStyle w:val="Title"/></w:pPr>', R('Till 4.2 rollout')),
  P('1A2B3C02', '', `<w:bookmarkStart w:id="0" w:name="intro"/>${R('The shop moves every counter to ', '')}${R('Till 4.2', BOLD)}${R(' this month.')}<w:proofErr w:type="spellStart"/><w:bookmarkEnd w:id="0"/>`),
  P('1A2B3C03', '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>', R('Steps')),
  P('1A2B3C04', LIST(0), R('Back up the orders database')),
  P('1A2B3C05', LIST(0), R('Update each counter')),
  P('1A2B3C06', LIST(1), R('Front counter first')),
  P('1A2B3C07', '', `${R('Counter')}<w:r><w:tab/></w:r>${R('Owner')}<w:r><w:br/></w:r>${R('Second line')}`),
  `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid><w:gridCol w:w="4675"/><w:gridCol w:w="4675"/></w:tblGrid>${ROW('Counter', 'Day')}${ROW('Front', 'Monday')}${ROW('Back', 'Tuesday')}</w:tbl>`,
  P('1A2B3C08', '', `${R('The new receipt: ')}<w:r><w:drawing><wp:inline><wp:docPr id="1" name="Picture 1"/></wp:inline></w:drawing></w:r>`),
  P('1A2B3C09', '<w:pPr><w:pStyle w:val="Heading2"/></w:pPr>', R('Questions')),
  P('1A2B3C0A', '', R('Ask Ada.')),
  P('1A2B3C0B', '', ''),
].join('')}<w:sectPr w:rsidR="00A1B2C3"><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`;

/** A Word file: a title, words with a bookmark, a heading, a list, a table, a picture, and a label. */
export function wordFixture(): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8(TYPES_W),
    '_rels/.rels': strToU8(ROOT_RELS('word/document.xml', 'officeDocument')),
    'word/document.xml': strToU8(DOCUMENT),
    'word/styles.xml': strToU8(STYLES),
    'word/media/image1.png': new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    'docProps/custom.xml': strToU8(LABEL),
  });
}

const TYPES_X = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/><Override PartName="/xl/calcChain.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.calcChain+xml"/><Override PartName="/docProps/custom.xml" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/></Types>`;

const BOOK = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="28800" windowHeight="17000"/></bookViews><sheets><sheet name="Sales" sheetId="1" r:id="rId1"/><sheet name="Notes &amp; Plans" sheetId="2" r:id="rId2"/></sheets><calcPr calcId="191029"/></workbook>`;

const BOOK_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/calcChain" Target="calcChain.xml"/></Relationships>`;

const STRINGS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="6" uniqueCount="6"><si><t>Counter</t></si><si><t>Sales</t></si><si><t>Front</t></si><si><r><rPr><b/></rPr><t>Back</t></r><r><t xml:space="preserve"> room</t></r></si><si><t>Total</t></si><si><t>42</t></si></sst>`;

const SHEET1 = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><dimension ref="A1:C5"/><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/><sheetData><row r="1" spans="1:3"><c r="A1" t="s"><v>0</v></c><c r="B1" s="1" t="s"><v>1</v></c><c r="C1" s="1"/></row><row r="2" spans="1:3"><c r="A2" t="s"><v>2</v></c><c r="B2" s="2"><v>120.5</v></c><c r="C2"><f>B2*2</f><v>241</v></c></row><row r="3" spans="1:3"><c r="A3" t="s"><v>3</v></c><c r="B3" s="2"><v>80</v></c><c r="C3"><f t="shared" ref="C3:C4" si="0">B3*2</f><v>160</v></c></row><row r="4" spans="1:3"><c r="C4"><f t="shared" si="0"/><v>0</v></c></row><row r="5" spans="1:3"><c r="A5" t="s"><v>4</v></c><c r="B5" s="2"><f>SUM(B2:B3)</f><v>200.5</v></c><c r="C5" t="b"><v>1</v></c></row></sheetData><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>`;

const SHEET2 = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:A2"/><sheetData><row r="1"><c r="A1" t="s"><v>5</v></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Order paper rolls</t></is></c></row></sheetData></worksheet>`;

// Excel writes the chain's cells on one line; the space after the root keeps it readable.
const CHAIN = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<calcChain xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"> <c r="C2" i="1"/><c r="C3"/><c r="C4"/><c r="B5"/></calcChain>`;

/** An Excel file: two sheets, shared and inline words, rich words, formulas plain and shared, a styled empty cell, the calc chain, and a label. */
export function excelFixture(): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8(TYPES_X),
    '_rels/.rels': strToU8(ROOT_RELS('xl/workbook.xml', 'officeDocument')),
    'xl/workbook.xml': strToU8(BOOK),
    'xl/_rels/workbook.xml.rels': strToU8(BOOK_RELS),
    'xl/sharedStrings.xml': strToU8(STRINGS),
    'xl/worksheets/sheet1.xml': strToU8(SHEET1),
    'xl/worksheets/sheet2.xml': strToU8(SHEET2),
    'xl/calcChain.xml': strToU8(CHAIN),
    'docProps/custom.xml': strToU8(LABEL),
  });
}

const NS_P = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const SHAPE = (ph: string, ...lines: string[]): string => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Shape"/><p:cNvSpPr/><p:nvPr>${ph && `<p:ph type="${ph}"/>`}</p:nvPr></p:nvSpPr><p:txBody><a:bodyPr/>${lines.map((l) => `<a:p><a:r><a:t>${l}</a:t></a:r></a:p>`).join('')}</p:txBody></p:sp>`;
const RELS = (...to: [id: string, type: string, target: string][]): Uint8Array => strToU8(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${to.map(([id, type, target]) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`).join('')}</Relationships>`);
const SLIDE = (shapes: string, more = ''): Uint8Array => strToU8(`<p:sld ${NS_P}${more}><p:cSld><p:spTree>${shapes}</p:spTree></p:cSld></p:sld>`);

/** A PowerPoint file: a slide with a title, words in a group, a picture, and notes, and a hidden slide with a table. */
export function powerPointFixture(): Uint8Array {
  return zipSync({
    'ppt/presentation.xml': strToU8(`<p:presentation ${NS_P}><p:sldIdLst><p:sldId id="256" r:id="rId1"/><p:sldId id="257" r:id="rId2"/></p:sldIdLst></p:presentation>`),
    'ppt/_rels/presentation.xml.rels': RELS(['rId1', 'slide', 'slides/slide1.xml'], ['rId2', 'slide', 'slides/slide2.xml']),
    'ppt/slides/slide1.xml': SLIDE(`${SHAPE('title', 'Stock review')}${SHAPE('body', 'Paper rolls run low', 'Order on Friday')}<p:grpSp><p:nvGrpSpPr/><p:grpSpPr/>${SHAPE('', 'Front counter')}</p:grpSp><p:pic><p:nvPicPr><p:cNvPr id="4" name="Picture" descr="The stock room"/></p:nvPicPr></p:pic>${SHAPE('sldNum', '1')}`),
    'ppt/slides/_rels/slide1.xml.rels': RELS(['rId1', 'notesSlide', '../notesSlides/notesSlide1.xml']),
    'ppt/notesSlides/notesSlide1.xml': strToU8(`<p:notes ${NS_P}><p:cSld><p:spTree>${SHAPE('body', 'Ask Ada first.')}</p:spTree></p:cSld></p:notes>`),
    'ppt/slides/slide2.xml': SLIDE(`<p:graphicFrame><a:graphic><a:graphicData><a:tbl>${[['Item', 'Left'], ['Paper', '12']].map((r) => `<a:tr>${r.map((c) => `<a:tc><a:txBody><a:p><a:r><a:t>${c}</a:t></a:r></a:p></a:txBody></a:tc>`).join('')}</a:tr>`).join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`, ' show="0"'),
    'ppt/media/image1.png': new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
  });
}
