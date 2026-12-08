// upstream: t3code apps/web/src/components/chat/ImageAnnotationOverlay.tsx@81067ae2c3be73c6986eb40c315527df1d700d67
/**
 * The marks a person draws on a draft's picture, and the picture they make:
 * freehand strokes, arrows, and text labels, laid in the picture's own
 * pixels and baked into a new file when the person is done.
 */
import { MARK_HALO, MARK_INK } from '../../../../render/src/tokens.ts';
import type { PreviewAnnotationPoint, PreviewAnnotationRect } from './annotation-stroke.ts';
import { createCanvas, encodeCanvasOnThisThread, readImageColorSpace } from './image-canvas.ts';

/** The stored result of an edit: the new bytes and an address that shows them. */
export interface EditedImage {
  readonly src: string;
  readonly file: File;
}

export interface ImageAnnotationTarget {
  readonly file: File;
  readonly name: string;
  readonly mimeType: string;
  /** Stores the flattened file; `null` when it could not be stored. */
  readonly save: (file: File) => Promise<EditedImage | null>;
}

export interface ImageAnnotationStatus {
  readonly dirty: boolean;
  readonly saving: boolean;
}

export type DrawnStroke = {
  readonly id: number;
  readonly color: string;
  readonly width: number;
  readonly path: string;
} & ({ readonly kind: 'draw'; readonly bounds: PreviewAnnotationRect } | { readonly kind: 'arrow' });

export interface TextLabel extends PreviewAnnotationPoint {
  readonly kind: 'text';
  readonly id: number;
  readonly color: string;
  readonly outline: string;
  readonly size: number;
  readonly text: string;
  readonly bounds: PreviewAnnotationRect;
}

export type Mark = DrawnStroke | TextLabel;

export interface LabelDraft {
  readonly anchor: PreviewAnnotationPoint;
  readonly size: number;
  readonly color: string;
  readonly outline: string;
  readonly input: string;
  readonly mark: TextLabel | null;
}

export const LABEL_FONT_FAMILY = 'system-ui, sans-serif';
export const LABEL_FONT_WEIGHT = 600;
export const STROKE_COLORS: readonly string[] = Object.values(MARK_INK);

/** A pen's color as the canvas draws it: the accent reads the theme's. */
export function resolveColor(color: string): string {
  if (color !== MARK_INK.accent) return color;
  return getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || MARK_INK.black;
}

export function labelColors(swatch: string): { readonly color: string; readonly outline: string } {
  return { color: resolveColor(swatch), outline: swatch === MARK_INK.black || swatch === MARK_INK.accent ? MARK_HALO.light : MARK_HALO.dark };
}

export function annotatedFileName(name: string, mimeType: string): string {
  if (mimeType !== 'image/png') return name;
  const dot = name.lastIndexOf('.');
  return `${dot > 0 ? name.slice(0, dot) : name}.png`;
}

/** An arrow from one point toward another, cut at the picture's edge; null while it is shorter than its own width. */
export function arrowPath(from: PreviewAnnotationPoint, to: PreviewAnnotationPoint, width: number, image: { width: number; height: number }): string | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const fraction = Math.min(1, dx === 0 ? 1 : ((dx > 0 ? image.width : 0) - from.x) / dx, dy === 0 ? 1 : ((dy > 0 ? image.height : 0) - from.y) / dy);
  const length = Math.hypot(dx, dy) * fraction;
  if (length < width) return null;
  const tip = { x: from.x + dx * fraction, y: from.y + dy * fraction };
  const angle = Math.atan2(dy, dx);
  const head = Math.min(width * 4.5, length * 0.65);
  const headPoint = (a: number) => ({ x: tip.x - head * Math.cos(a), y: tip.y - head * Math.sin(a) });
  const left = headPoint(angle - Math.PI / 7);
  const right = headPoint(angle + Math.PI / 7);
  return `M ${from.x} ${from.y} L ${tip.x} ${tip.y} M ${left.x} ${left.y} L ${tip.x} ${tip.y} L ${right.x} ${right.y}`;
}

export function labelFont(size: number): string {
  return `${LABEL_FONT_WEIGHT} ${size}px ${LABEL_FONT_FAMILY}`;
}

export function labelOutlineWidth(size: number): number {
  return size / 7;
}

/** Where a label sits, shrunk to fit the picture and kept inside it; null for an empty label. */
export function positionLabel(draft: LabelDraft, input: string, image: { width: number; height: number }, id: number): TextLabel | null {
  const text = input.trim();
  if (!text) return null;
  const surface = createCanvas(1, 1, 'srgb');
  if (!surface) return null;
  const { context } = surface;
  context.font = labelFont(draft.size);
  context.direction = 'ltr';
  context.textAlign = 'left';
  const unscaled = context.measureText(text);
  const width = unscaled.actualBoundingBoxLeft + unscaled.actualBoundingBoxRight;
  const height = unscaled.actualBoundingBoxAscent + unscaled.actualBoundingBoxDescent;
  const padding = labelOutlineWidth(draft.size) + 2;
  const scale = Math.min(1, image.width / (width + padding), image.height / (height + padding));
  const size = draft.size * scale;
  context.font = labelFont(size);
  const metrics = context.measureText(text);
  const pad = labelOutlineWidth(size) / 2;
  const left = metrics.actualBoundingBoxLeft + pad;
  const right = metrics.actualBoundingBoxRight + pad;
  const top = metrics.actualBoundingBoxAscent + pad;
  const bottom = metrics.actualBoundingBoxDescent + pad;
  const x = Math.max(left, Math.min(draft.anchor.x, image.width - right));
  const y = Math.max(top, Math.min(draft.anchor.y + top, image.height - bottom));
  return { kind: 'text', id, x, y, text, size, color: draft.color, outline: draft.outline, bounds: { x: x - left, y: y - top, width: left + right, height: top + bottom } };
}

/** Paints the marks over the original pixels; `null` when the browser cannot draw or encode it. */
export async function flattenAnnotatedImage(target: ImageAnnotationTarget, marks: readonly Mark[], viewSize: { width: number; height: number }): Promise<File | null> {
  const bitmap = await createImageBitmap(target.file, { imageOrientation: 'from-image' }).catch(() => null);
  if (!bitmap) return null;
  try {
    const colorSpace = await readImageColorSpace(target.file);
    const surface = createCanvas(bitmap.width, bitmap.height, colorSpace);
    if (!surface) return null;
    const { context } = surface;
    context.drawImage(bitmap, 0, 0);
    context.scale(bitmap.width / viewSize.width, bitmap.height / viewSize.height);
    context.lineCap = 'round';
    context.lineJoin = 'round';
    for (const mark of marks) {
      if (mark.kind === 'text') {
        context.font = labelFont(mark.size);
        context.direction = 'ltr';
        context.textAlign = 'left';
        context.lineWidth = labelOutlineWidth(mark.size);
        context.strokeStyle = mark.outline;
        context.fillStyle = mark.color;
        context.strokeText(mark.text, mark.x, mark.y);
        context.fillText(mark.text, mark.x, mark.y);
      } else {
        context.strokeStyle = mark.color;
        context.lineWidth = mark.width;
        context.stroke(new Path2D(mark.path));
      }
    }
    const mimeType = target.mimeType === 'image/jpeg' || target.mimeType === 'image/webp' ? target.mimeType : 'image/png';
    const blob = await encodeCanvasOnThisThread(surface.canvas, colorSpace, 0.92, mimeType);
    if (!blob) return null;
    return new File([blob], annotatedFileName(target.name, mimeType), { type: mimeType, lastModified: Date.now() });
  } finally {
    bitmap.close();
  }
}
