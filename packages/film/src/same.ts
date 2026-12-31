/**
 * Whether a new picture or film shows what the old one did. Two pictures
 * of one screen are never the same bytes: letters are drawn a hair apart,
 * and a count moves by one. A guide is kept in a repository, where each
 * new file stays for good, so one that shows nothing new is not kept.
 */
import { existsSync } from 'node:fs';

/** Runs ffmpeg and answers what it wrote. */
export type Ffmpeg = (args: readonly string[]) => Promise<Buffer>;

/** How far apart two dots are, of 255, before an eye tells them apart. */
const DOT_APART = 40;
/** The dots that may differ, of a sharp picture's: two or three small letters, as a count or a time that moved by one. */
const DOTS = 150;
/** How big a film's frame is when two are compared. */
const FRAME = { width: 320, height: 200 } as const;
/** How far one film may run ahead of the other, in seconds: on a busy machine each page takes longer to come, and the waits add up. */
const AHEAD = 8;
/** The seconds in a row only one film may show: a menu half open, or a page still coming. A screen that changed stays longer than that. */
const BRIEF = 2;
/** The part of a frame that may differ: the hand of one film is a little ahead of the other's. */
const FRAME_SHARE = 0.003;

function apart(a: Uint8Array, b: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i]! - b[i]!) > DOT_APART) n++;
  return n;
}

const dots = (ffmpeg: Ffmpeg, file: string): Promise<Buffer> => ffmpeg(['-i', file, '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);

/** How many dots of two pictures an eye tells apart: all there could be, when one is missing or of another size. */
export async function dotsApart(ffmpeg: Ffmpeg, was: string, is: string): Promise<number> {
  if (!existsSync(was) || !existsSync(is)) return Infinity;
  const [a, b] = await Promise.all([dots(ffmpeg, was), dots(ffmpeg, is)]);
  return a.length === b.length ? apart(a, b) : Infinity;
}

/** Whether two pictures show one screen. */
export const samePicture = async (ffmpeg: Ffmpeg, was: string, is: string): Promise<boolean> => (await dotsApart(ffmpeg, was, is)) <= DOTS;

/** A frame for each second of a film. */
async function seconds(ffmpeg: Ffmpeg, film: string): Promise<Uint8Array[]> {
  const all = await ffmpeg(['-i', film, '-vf', `fps=1,scale=${FRAME.width}:${FRAME.height}:flags=area,format=gray`, '-f', 'rawvideo', '-']);
  const size = FRAME.width * FRAME.height;
  return Array.from({ length: Math.floor(all.length / size) }, (_, i) => all.subarray(i * size, (i + 1) * size));
}

/** Whether two films show one task: each second of either is near a second of the other. */
export async function sameFilm(ffmpeg: Ffmpeg, was: string, is: string): Promise<boolean> {
  if (!existsSync(was)) return false;
  const [a, b] = await Promise.all([seconds(ffmpeg, was), seconds(ffmpeg, is)]);
  const shown = (x: Uint8Array, at: number, by: readonly Uint8Array[]): boolean => by.slice(Math.max(0, at - AHEAD), at + AHEAD + 1).some((y) => apart(x, y) <= x.length * FRAME_SHARE);
  const all = (these: readonly Uint8Array[], by: readonly Uint8Array[]): boolean => {
    let alone = 0;
    return these.every((x, i) => (alone = shown(x, i, by) ? 0 : alone + 1) <= BRIEF);
  };
  return all(a, b) && all(b, a);
}
