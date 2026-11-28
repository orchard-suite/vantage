/**
 * A deck as a PDF (VAN-5009): one slide per page, 960 by 540 points, the
 * slides the hub draws replayed as vectors so their words stay selectable.
 * A style's face is embedded where its licence allows it; otherwise the
 * house face draws its words.
 */
import PDFDocument from 'pdfkit';
import SVGtoPDF from 'svg-to-pdfkit';
import { RULES } from '@vantage/layout';
import { fontFiles, type SlideStyle } from '@vantage/render';
import { MEDIUM_FAMILY, rasterizeSvgPictures, tagMediumText } from '../pdf.ts';

/** Points per slide pixel: a 1920 pixel slide is a 960 point page. */
const PT = 0.5;

export async function renderSlidesPdf(slides: readonly string[], opts: { readonly title: string; readonly style?: SlideStyle | undefined }): Promise<Uint8Array<ArrayBuffer>> {
  const doc = new PDFDocument({ autoFirstPage: false, info: { Title: opts.title, Creator: 'vantage' } });
  const [regular, medium, semibold] = fontFiles();
  const brand = opts.style?.style.font?.licence === 'web-and-embed' ? opts.style.faces : undefined;
  doc.registerFont('Face', brand ? Buffer.from(brand.regular) : regular!);
  doc.registerFont('Face-Medium', brand ? Buffer.from(brand.medium) : medium!);
  doc.registerFont('Face-SemiBold', brand ? Buffer.from(brand.semibold) : semibold!);
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  const w = RULES.slide.width * PT, h = RULES.slide.height * PT;
  for (const svg of slides) {
    doc.addPage({ size: [w, h], margin: 0 });
    SVGtoPDF(doc, tagMediumText(rasterizeSvgPictures(svg)), 0, 0, {
      width: w,
      height: h,
      preserveAspectRatio: 'xMinYMin meet',
      fontCallback: (family: string, bold: boolean) => (bold ? 'Face-SemiBold' : family === MEDIUM_FAMILY ? 'Face-Medium' : 'Face'),
      assumePt: false,
    });
  }
  doc.end();
  const buf = await done;
  return new Uint8Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
}
