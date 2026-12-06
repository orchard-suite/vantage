// upstream: t3code markdown.tables@67bcb9f534a8b47e70216b15a085c615296f94b3
/**
 * The canvas a table is painted on, the draws that paint it, and the PNG
 * made of it. The reader in `table-png.ts` turns a table into these draws.
 */

export interface Canvas2D {
  canvas: OffscreenCanvas | HTMLCanvasElement;
  context: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
}

export function createCanvas(width: number, height: number): Canvas2D | null {
  if (typeof OffscreenCanvas === "function") {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d", { colorSpace: "srgb" });
    if (!context) return null;
    return { canvas, context };
  }
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { colorSpace: "srgb" });
  if (!context) return null;
  return { canvas, context };
}

/** The canvas as a PNG, or null when the browser made something else of it. */
export async function encodePng(canvas: Canvas2D["canvas"]): Promise<Blob | null> {
  let blob: Blob | null;
  if (typeof HTMLCanvasElement !== "undefined" && canvas instanceof HTMLCanvasElement) {
    blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  } else {
    blob = await (canvas as OffscreenCanvas).convertToBlob({ type: "image/png" });
  }
  return blob?.type === "image/png" ? blob : null;
}

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type DrawOp =
  | { kind: "fill"; box: Box; color: string; radius: number; alpha: number }
  | { kind: "stroke"; box: Box; color: string; width: number; radius: number; alpha: number }
  | { kind: "mark"; box: Box; dash: boolean; alpha: number }
  | {
      kind: "text";
      text: string;
      x: number;
      y: number;
      font: string;
      color: string;
      direction: CanvasDirection;
      letterSpacing: string;
      alpha: number;
    }
  | { kind: "image"; box: Box; image: Promise<CanvasImageSource | null>; alpha: number }
  | { kind: "clip"; box: Box }
  | { kind: "unclip" };

/** A cross-origin image would taint the canvas and fail the whole encode, so test it alone. */
export function isReadable(image: HTMLImageElement): boolean {
  const probe = createCanvas(1, 1);
  try {
    probe?.context.drawImage(image, 0, 0, 1, 1);
    probe?.context.getImageData(0, 0, 1, 1);
    return true;
  } catch {
    return false;
  }
}

/** Replays draw ops; `images[i]` is the decoded source for an image op at index `i`. */
export function paintOps(
  context: Canvas2D["context"],
  scale: number,
  ops: readonly DrawOp[],
  images: readonly (CanvasImageSource | null)[],
): void {
  context.textBaseline = "alphabetic";
  context.textAlign = "left";
  // Snaps hard edges to device pixels so 1px rules stay crisp at any scale.
  const snap = (value: number) => Math.round(value * scale) / scale;
  let font = "";
  for (const [index, op] of ops.entries()) {
    switch (op.kind) {
      case "fill": {
        context.globalAlpha = op.alpha;
        context.fillStyle = op.color;
        if (op.radius > 0) {
          context.beginPath();
          context.roundRect(op.box.x, op.box.y, op.box.width, op.box.height, op.radius);
          context.fill();
        } else {
          const x = snap(op.box.x);
          const y = snap(op.box.y);
          context.fillRect(
            x,
            y,
            Math.max(snap(op.box.x + op.box.width) - x, 1 / scale),
            Math.max(snap(op.box.y + op.box.height) - y, 1 / scale),
          );
        }
        break;
      }
      case "stroke": {
        const inset = op.width / 2;
        context.globalAlpha = op.alpha;
        context.strokeStyle = op.color;
        context.lineWidth = op.width;
        context.beginPath();
        context.roundRect(
          op.box.x + inset,
          op.box.y + inset,
          op.box.width - op.width,
          op.box.height - op.width,
          Math.max(op.radius - inset, 0),
        );
        context.stroke();
        break;
      }
      case "mark": {
        const { x, y, width: w, height: h } = op.box;
        // The fill's color can be any CSS color; reading it back is the simplest way to pick contrast.
        const p = context.getImageData((x + w / 2) * scale, (y + h / 2) * scale, 1, 1).data;
        context.save();
        context.globalAlpha = op.alpha;
        context.strokeStyle = p[0]! * 299 + p[1]! * 587 + p[2]! * 114 > 165_000 ? "#000" : "#fff";
        context.transform(w, 0, 0, h, x, y);
        context.lineWidth = Math.max(1.5 / Math.min(w, h), 0.14);
        context.lineCap = context.lineJoin = "round";
        context.stroke(new Path2D(op.dash ? "M.25 .5H.75" : "M.24 .52L.43 .71L.76 .31"));
        context.restore();
        break;
      }
      case "text": {
        context.globalAlpha = op.alpha;
        // Parsing a font string is the costly part of a text draw; most runs share one.
        if (op.font !== font) {
          font = op.font;
          context.font = op.font;
        }
        context.fillStyle = op.color;
        context.direction = op.direction;
        context.letterSpacing = op.letterSpacing;
        context.fillText(op.text, op.x, op.y);
        break;
      }
      case "image": {
        const image = images[index];
        if (!image) break;
        context.globalAlpha = op.alpha;
        context.drawImage(image, op.box.x, op.box.y, op.box.width, op.box.height);
        break;
      }
      case "clip": {
        context.save();
        context.beginPath();
        context.rect(op.box.x, op.box.y, op.box.width, op.box.height);
        context.clip();
        break;
      }
      case "unclip": {
        context.restore();
        // A restore puts the saved font back too.
        font = "";
        break;
      }
    }
  }
}
