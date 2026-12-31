/**
 * Tells a screen that changed from one that wobbles: a list whose ties fall
 * another way, or a token drawn anew, looks a little different each time
 * it is taken, with nothing changed in the app.
 */
import { copyFileSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { dotsApart, ffmpeg } from '../packages/film/src/index.ts';

/** A change is real when it is this many times what two takings of one app differ by. */
const TIMES = 3;

/** What a picture's file is part of, by its key in looks.json: a practice's screens change together, since its steps say where on them to press. */
const keyOf = (file: string): string => (file.startsWith('practices/') ? `pictures/${file.replace(/(-\d+\.webp|\.json)$/, '')}.json` : `pictures/${file}`);

/** Puts back each picture and practice of `guide` whose change since `kept` is no more than its two takings (`first`, and `guide` itself) differ by. Answers their names. */
export async function backToKept(guide: string, kept: string, first: string): Promise<string[]> {
  const at = (root: string, file: string): string => join(root, 'pictures', file);
  const files = (root: string): string[] => (readdirSync(join(root, 'pictures'), { recursive: true }) as string[]).filter((f) => /\.(webp|json)$/.test(f));
  const same = (a: string, b: string): boolean => existsSync(a) && existsSync(b) && readFileSync(a).equals(readFileSync(b));
  const units = new Map<string, string[]>();
  for (const f of new Set([...files(kept), ...files(guide)])) units.set(keyOf(f), [...(units.get(keyOf(f)) ?? []), f]);
  const wobbles = async (f: string): Promise<boolean> => {
    if (same(at(kept, f), at(guide, f))) return true;
    // Where to press moved with what wobbled, if it is not where it was the first time either.
    if (f.endsWith('.json')) return existsSync(at(kept, f)) && !same(at(first, f), at(guide, f));
    const [change, wobble] = await Promise.all([dotsApart(ffmpeg, at(kept, f), at(guide, f)), dotsApart(ffmpeg, at(first, f), at(guide, f))]);
    return Number.isFinite(change) && change <= TIMES * wobble;
  };
  const book = join(guide, 'films', 'looks.json');
  const looks = JSON.parse(readFileSync(book, 'utf8')) as Record<string, unknown>;
  const was = JSON.parse(readFileSync(join(kept, 'films', 'looks.json'), 'utf8')) as Record<string, { broke?: string }>;
  const back: string[] = [];
  for (const [key, own] of units) {
    if (!was[key] || (looks[key] as { broke?: string } | undefined)?.broke || own.every((f) => same(at(kept, f), at(guide, f)))) continue;
    if (!(await Promise.all(own.map(wobbles))).every(Boolean)) continue;
    for (const f of own) existsSync(at(kept, f)) ? copyFileSync(at(kept, f), at(guide, f)) : rmSync(at(guide, f));
    looks[key] = was[key];
    back.push(basename(key).replace(/\.\w+$/, ''));
  }
  writeFileSync(book, `${JSON.stringify(looks, null, 2)}\n`);
  return back.sort();
}
