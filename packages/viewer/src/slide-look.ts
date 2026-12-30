/**
 * How closely a reader looks at a slide: the zoom past the slide fitted
 * whole, and the point of the slide at the middle of the room. The point is
 * kept in the slide's own units, so a room that changes size, as a phone
 * turned on its side does, keeps what the reader was looking at in sight.
 */
export interface Size {
  readonly w: number;
  readonly h: number;
}

export interface Look {
  /** 1 is the whole slide. */
  readonly zoom: number;
  readonly cx: number;
  readonly cy: number;
}

/** A slide fitted to a phone held upright is a fifth of its size; this shows its small words larger than they were written. */
const MAX_ZOOM = 8;

export const wholeSlide = (slide: Size): Look => ({ zoom: 1, cx: slide.w / 2, cy: slide.h / 2 });

/** Pixels on screen to each of the slide's. */
const scaleOf = (zoom: number, slide: Size, room: Size): number => Math.min(room.w / slide.w, room.h / slide.h) * zoom;

/** Keeps the room filled: a side that fits is centered, and a longer one never leaves its edge short of the room's. */
function held(look: Look, slide: Size, room: Size): Look {
  const s = scaleOf(look.zoom, slide, room);
  const along = (c: number, size: number, space: number): number => {
    const half = space / 2 / s;
    return half * 2 >= size ? size / 2 : Math.min(size - half, Math.max(half, c));
  };
  return { zoom: look.zoom, cx: along(look.cx, slide.w, room.w), cy: along(look.cy, slide.h, room.h) };
}

/** Where the slide lies in the room: its top left corner, in pixels, and its scale. */
export function placeOf(look: Look, slide: Size, room: Size): { readonly x: number; readonly y: number; readonly scale: number } {
  const scale = scaleOf(look.zoom, slide, room);
  const { cx, cy } = held(look, slide, room);
  return { x: room.w / 2 - cx * scale, y: room.h / 2 - cy * scale, scale };
}

/** Zooms by `by` and carries the part of the slide that was at `from` to `to`, both in the room's pixels. */
export function moveLook(look: Look, slide: Size, room: Size, by: number, from: { readonly x: number; readonly y: number }, to: { readonly x: number; readonly y: number }): Look {
  const was = placeOf(look, slide, room);
  const zoom = Math.min(MAX_ZOOM, Math.max(1, look.zoom * by));
  const s = scaleOf(zoom, slide, room);
  return held({ zoom, cx: (from.x - was.x) / was.scale + (room.w / 2 - to.x) / s, cy: (from.y - was.y) / was.scale + (room.h / 2 - to.y) / s }, slide, room);
}
