/**
 * The fixed parts of a PowerPoint package (VAN-5009): the content types,
 * the presentation, one slide master whose theme carries the style's colors
 * and face, one slide layout per deck layout with a title placeholder, and
 * the notes master the speaker notes hang from. A slide is 1920 by 1080
 * slide pixels, 6350 EMU each: 13.333 by 7.5 inches, PowerPoint's 16:9.
 */
import { SLIDE_LAYOUTS, type SlideLayoutName } from '@vantage/layout';
import { xmlEsc } from '../common.ts';

export const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const CT = 'application/vnd.openxmlformats-officedocument.presentationml';

/** EMU per slide pixel. */
export const EMU = 6350;
export const SLIDE_W = 1920 * EMU;
export const SLIDE_H = 1080 * EMU;

export interface Rel {
  readonly id: string;
  readonly type: string;
  readonly target: string;
  /** A web address the slide links to, outside the package. */
  readonly external?: true;
}

export const REL_TYPE = {
  slide: `${REL}/slide`,
  layout: `${REL}/slideLayout`,
  master: `${REL}/slideMaster`,
  theme: `${REL}/theme`,
  image: `${REL}/image`,
  hyperlink: `${REL}/hyperlink`,
  notes: `${REL}/notesSlide`,
  notesMaster: `${REL}/notesMaster`,
} as const;

export function rels(list: readonly Rel[]): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${PKG_REL}">${list.map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${r.external ? xmlEsc(r.target) : r.target}"${r.external ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;
}

export function contentTypes(slides: number, media: readonly string[]): string {
  const ext = [...new Set(media.map((m) => m.split('.').pop()!))];
  const over = (part: string, type: string): string => `<Override PartName="/${part}" ContentType="${type}"/>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${ext.map((e) => `<Default Extension="${e}" ContentType="${e === 'svg' ? 'image/svg+xml' : `image/${e}`}"/>`).join('')}${over('ppt/presentation.xml', `${CT}.presentation.main+xml`)}${over('ppt/slideMasters/slideMaster1.xml', `${CT}.slideMaster+xml`)}${SLIDE_LAYOUTS.map((_l, i) => over(`ppt/slideLayouts/slideLayout${i + 1}.xml`, `${CT}.slideLayout+xml`)).join('')}${Array.from({ length: slides }, (_s, i) => over(`ppt/slides/slide${i + 1}.xml`, `${CT}.slide+xml`) + over(`ppt/notesSlides/notesSlide${i + 1}.xml`, `${CT}.notesSlide+xml`)).join('')}${over('ppt/notesMasters/notesMaster1.xml', `${CT}.notesMaster+xml`)}${over('ppt/theme/theme1.xml', 'application/vnd.openxmlformats-officedocument.theme+xml')}${over('ppt/theme/theme2.xml', 'application/vnd.openxmlformats-officedocument.theme+xml')}${over('ppt/presProps.xml', `${CT}.presProps+xml`)}${over('ppt/viewProps.xml', `${CT}.viewProps+xml`)}${over('ppt/tableStyles.xml', `${CT}.tableStyles+xml`)}${over('docProps/core.xml', 'application/vnd.openxmlformats-package.core-properties+xml')}${over('docProps/app.xml', 'application/vnd.openxmlformats-officedocument.extended-properties+xml')}</Types>`;
}

export function rootRels(): string {
  return rels([
    { id: 'rId1', type: `${REL}/officeDocument`, target: 'ppt/presentation.xml' },
    { id: 'rId2', type: 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', target: 'docProps/core.xml' },
    { id: 'rId3', type: `${REL}/extended-properties`, target: 'docProps/app.xml' },
  ]);
}

export function coreProps(title: string): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xmlEsc(title)}</dc:title><dc:creator>vantage</dc:creator></cp:coreProperties>`;
}

export function appProps(slides: number): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>vantage</Application><Slides>${slides}</Slides><Notes>${slides}</Notes></Properties>`;
}

export function presentation(slides: number): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:notesMasterIdLst><p:notesMasterId r:id="rId2"/></p:notesMasterIdLst><p:sldIdLst>${Array.from({ length: slides }, (_s, i) => `<p:sldId id="${256 + i}" r:id="rId${10 + i}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${SLIDE_W}" cy="${SLIDE_H}"/><p:notesSz cx="6858000" cy="9144000"/><p:defaultTextStyle/></p:presentation>`;
}

export function presentationRels(slides: number): string {
  return rels([
    { id: 'rId1', type: REL_TYPE.master, target: 'slideMasters/slideMaster1.xml' },
    { id: 'rId2', type: REL_TYPE.notesMaster, target: 'notesMasters/notesMaster1.xml' },
    { id: 'rId3', type: REL_TYPE.theme, target: 'theme/theme1.xml' },
    { id: 'rId4', type: `${REL}/presProps`, target: 'presProps.xml' },
    { id: 'rId5', type: `${REL}/viewProps`, target: 'viewProps.xml' },
    { id: 'rId6', type: `${REL}/tableStyles`, target: 'tableStyles.xml' },
    ...Array.from({ length: slides }, (_s, i) => ({ id: `rId${10 + i}`, type: REL_TYPE.slide, target: `slides/slide${i + 1}.xml` })),
  ]);
}

export const PRES_PROPS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentationPr ${NS}/>`;
export const VIEW_PROPS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:viewPr ${NS}><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr><p:gridSpacing cx="76200" cy="76200"/></p:viewPr>`;
export const TABLE_STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>';

const GROUP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
const CLR_MAP = 'bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"';

/** Where a layout's title sits, in slide pixels: the cover's and a section's lower and larger, every other layout's at the top. */
export interface TitleBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** A title placeholder: the slide's title as PowerPoint knows it, for its outline and its reader. */
export function titlePlaceholder(id: number, cover: boolean, box: TitleBox, body = '<a:p><a:endParaRPr lang="en-US"/></a:p>', props = ''): string {
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Title ${id}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="${cover ? 'ctrTitle' : 'title'}"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="${Math.round(box.x * EMU)}" y="${Math.round(box.y * EMU)}"/><a:ext cx="${Math.round(box.w * EMU)}" cy="${Math.round(box.h * EMU)}"/></a:xfrm>${props}</p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t"><a:noAutofit/></a:bodyPr><a:lstStyle/>${body}</p:txBody></p:sp>`;
}

/** The master: its title placeholder, and the style's logo, which every slide shows. */
export function slideMaster(face: string, title: TitleBox, logo = ''): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${GROUP}${titlePlaceholder(2, false, title)}${logo}</p:spTree></p:cSld><p:clrMap ${CLR_MAP}/><p:sldLayoutIdLst>${SLIDE_LAYOUTS.map((_l, i) => `<p:sldLayoutId id="${2147483649 + i}" r:id="rId${i + 1}"/>`).join('')}</p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr><a:defRPr sz="3200" b="1"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="${xmlEsc(face)}"/></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr><a:defRPr sz="1800"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="${xmlEsc(face)}"/></a:defRPr></a:lvl1pPr></p:bodyStyle><p:otherStyle><a:lvl1pPr><a:defRPr><a:latin typeface="${xmlEsc(face)}"/></a:defRPr></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;
}

export function slideMasterRels(logo?: string): string {
  return rels([...SLIDE_LAYOUTS.map((_l, i) => ({ id: `rId${i + 1}`, type: REL_TYPE.layout, target: `../slideLayouts/slideLayout${i + 1}.xml` })), { id: `rId${SLIDE_LAYOUTS.length + 1}`, type: REL_TYPE.theme, target: '../theme/theme1.xml' }, ...(logo ? [{ id: `rId${SLIDE_LAYOUTS.length + 2}`, type: REL_TYPE.image, target: `../media/${logo}` }] : [])]);
}

/** One layout per deck layout, named for it, so a slide in PowerPoint says which layout it is. */
export function slideLayout(name: SlideLayoutName, title: TitleBox, hideMaster = false): string {
  // A drawn slide is its picture alone: a blank layout with no title and nothing from the master.
  const drawn = name === 'drawn';
  const kind = name === 'cover' ? 'title' : name === 'section' ? 'secHead' : drawn ? 'blank' : 'titleOnly';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldLayout ${NS} type="${kind}" preserve="1"${hideMaster || drawn ? ' showMasterSp="0"' : ''}><p:cSld name="${name}"><p:spTree>${GROUP}${drawn ? '' : titlePlaceholder(2, name === 'cover', title)}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
}

export function slideLayoutRels(): string {
  return rels([{ id: 'rId1', type: REL_TYPE.master, target: '../slideMasters/slideMaster1.xml' }]);
}

export interface ThemeColors {
  readonly ink: string;
  readonly canvas: string;
  readonly muted: string;
  readonly fill: string;
  readonly accents: readonly string[];
}

const hex = (c: string): string => c.replace('#', '').toUpperCase();

/** The theme: the style's colors as PowerPoint's scheme (dark 1 the ink, light 1 the canvas, accent 1 the style's accent) and its face as both fonts. */
export function theme(name: string, c: ThemeColors, face: string): string {
  const accents = [...c.accents, ...Array<string>(6).fill(c.muted)].slice(0, 6);
  const fill3 = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const line = (w: number): string => `<a:ln w="${w}"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="${xmlEsc(name)}"><a:themeElements><a:clrScheme name="${xmlEsc(name)}"><a:dk1><a:srgbClr val="${hex(c.ink)}"/></a:dk1><a:lt1><a:srgbClr val="${hex(c.canvas)}"/></a:lt1><a:dk2><a:srgbClr val="${hex(c.muted)}"/></a:dk2><a:lt2><a:srgbClr val="${hex(c.fill)}"/></a:lt2>${accents.map((a, i) => `<a:accent${i + 1}><a:srgbClr val="${hex(a)}"/></a:accent${i + 1}>`).join('')}<a:hlink><a:srgbClr val="${hex(c.accents[0] ?? c.ink)}"/></a:hlink><a:folHlink><a:srgbClr val="${hex(c.muted)}"/></a:folHlink></a:clrScheme><a:fontScheme name="${xmlEsc(name)}"><a:majorFont><a:latin typeface="${xmlEsc(face)}"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="${xmlEsc(face)}"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="${xmlEsc(name)}"><a:fillStyleLst>${fill3}${fill3}${fill3}</a:fillStyleLst><a:lnStyleLst>${line(6350)}${line(12700)}${line(19050)}</a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst>${fill3}${fill3}${fill3}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
}

export function notesMaster(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:notesMaster ${NS}><p:cSld><p:spTree>${GROUP}</p:spTree></p:cSld><p:clrMap ${CLR_MAP}/></p:notesMaster>`;
}

export function notesMasterRels(): string {
  return rels([{ id: 'rId1', type: REL_TYPE.theme, target: '../theme/theme2.xml' }]);
}

/** A slide's speaker notes, one paragraph per line. */
export function notesSlide(text: string): string {
  const paras = (text || '').split('\n').map((l) => `<a:p><a:r><a:rPr lang="en-US"/><a:t>${xmlEsc(l)}</a:t></a:r></a:p>`).join('') || '<a:p><a:endParaRPr lang="en-US"/></a:p>';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:notes ${NS}><p:cSld><p:spTree>${GROUP}<p:sp><p:nvSpPr><p:cNvPr id="2" name="Notes 1"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${paras}</p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`;
}

export function notesSlideRels(slide: number): string {
  return rels([
    { id: 'rId1', type: REL_TYPE.notesMaster, target: '../notesMasters/notesMaster1.xml' },
    { id: 'rId2', type: REL_TYPE.slide, target: `../slides/slide${slide}.xml` },
  ]);
}
