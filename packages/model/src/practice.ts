/**
 * A practice: one task a reader does on a copy of the screen, on a page of
 * a guide. It is a file, `practices/<name>.json`, with a picture of the
 * screen before each press beside it; `vantage film` makes both from the
 * steps a guide lists. It arrives with a document like any other file, so
 * its shape is read, never trusted.
 */
import { z } from 'zod';

/** A part of a picture, in shares of its size, from 0 to 1. */
const PlaceSchema = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() });
export type Place = z.output<typeof PlaceSchema>;

const frame = z.string().regex(/^[a-z0-9-]+\.webp$/, 'a picture of a practice stands beside it');
export const PracticeCopySchema = z.object({
  title: z.string(),
  /** What the reader did, once it is done. */
  done: z.string(),
  /** Where they do it for real, and the words of the button that goes there. */
  yours: z.object({ label: z.string(), href: z.string().regex(/^\/(?!\/)/, 'an address on this hub') }).optional(),
  width: z.number().positive(),
  height: z.number().positive(),
  steps: z.array(z.object({ img: frame, say: z.string(), box: PlaceSchema })).min(1),
  /** The screen it leaves. */
  end: frame,
});
export type PracticeCopy = z.output<typeof PracticeCopySchema>;

export const isPractice = (ref: string): boolean => /(^|\/)practices\/[a-z0-9-]+\.json$/.test(ref);

/** The practice a file holds; none when it is no practice. */
export function practiceOf(bytes: Uint8Array | undefined): PracticeCopy | undefined {
  if (!bytes) return undefined;
  try {
    return PracticeCopySchema.safeParse(JSON.parse(new TextDecoder().decode(bytes))).data;
  } catch {
    return undefined;
  }
}

/** The path of a practice's picture, from the path of the practice. */
export const frameAt = (practice: string, img: string): string => practice.replace(/[^/]+$/, img);
/** Every picture a practice draws, by path. */
export const framesOf = (practice: string, copy: PracticeCopy): string[] => [...copy.steps.map((s) => s.img), copy.end].map((img) => frameAt(practice, img));
