/**
 * Vantage's own guide against the rest of its release: each break here
 * would ship a page that is missing, a help mark that opens nothing, or a
 * film or a picture nobody can make.
 */
import { describe, expect, test } from 'bun:test';
import { Glob } from 'bun';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { headingSlug } from '@vantage/model';
import { docDiagnostics, isFilm, stillOf } from '@vantage/render';
import { GUIDE_PAGES } from '../packages/app/src/frame/page-guide.ts';
import { picturesIn, practicesIn } from '../packages/film/src/index.ts';
import { shippedCovered } from '../packages/hub/src/guide/coverage.ts';
import { guideHits } from '../packages/hub/src/guide/hits.ts';
import { shippedGuide } from '../packages/hub/src/guide/shipped.ts';
import { guideHelp } from '../packages/hub/src/web/guide-model.ts';

const ROOT = join(import.meta.dir, '..');
const book = shippedGuide();
const held = new Set([...book.pages.values()].flatMap((p) => p.features));

/** How many questions each page ends with: its part's quiz draws ten of them, and new ones at each try. */
const QUESTIONS = 4;
/** Pages for what works out of sight, or on another app's screen: they have nothing of Vantage's to show. */
const NO_SCREEN = new Set(['move-work-in', 'search-index']);
/** Each page as its file has it, with every film and picture it names. */
const pages = (): { id: string; text: string; media: string[] }[] =>
  [...new Glob('guide/pages/*.md').scanSync(ROOT)].map((f) => {
    const text = readFileSync(join(ROOT, f), 'utf8');
    return { id: basename(f, '.md'), text, media: [...text.matchAll(/\]\(((?:films|pictures)\/[^)\s]+)\)/g)].map((m) => m[1]!) };
  });
/** How many lines the numbered list right under a picture has: the key to the numbers drawn on it. */
const keyUnder = (text: string, picture: string): number => {
  // A picture inside a step belongs to that step, and the steps after it go on.
  if (new RegExp(`^ {3,}!\\[[^\\]]*\\]\\(${picture}\\)`, 'm').test(text)) return 0;
  const after = text.slice(text.indexOf(`](${picture})`)).split('\n').slice(1);
  const from = after.findIndex((l) => l.trim());
  const till = after.findIndex((l, i) => i >= from && !/^\s*(\d+\. .*)?$/.test(l) && !/^\s{3,}\S/.test(l));
  return after.slice(from, till < 0 ? undefined : till).filter((l) => /^\d+\. /.test(l)).length;
};

describe("Vantage's own guide", () => {
  test('a page whose basics use a word before it is taught, or a link in a page to nothing', () => {
    expect(docDiagnostics(book.model, { assets: book.assets }).filter((d) => d.severity === 'error').map((d) => d.message)).toEqual([]);
    // An old link to a part that moved goes on to a page that has the part.
    const moved = [...book.was].filter(([old]) => old.includes('#'));
    expect(moved.filter(([old, now]) => !guideHelp({ book, place: { read: [] }, away: new Set() }, now)?.parts.some((p) => p.id === old.split('#')[1]))).toEqual([]);
  });

  test('a feature people have with no page, and a page for a feature that is gone', () => {
    const features = shippedCovered();
    expect(features.filter((f) => ['released', 'preview'].includes(f.status) && !held.has(f.id)).map((f) => f.id)).toEqual([]);
    const known = new Set(features.map((f) => f.id));
    expect([...held].filter((f) => !known.has(f))).toEqual([]);
  });

  test('a help button or a question mark that opens a page or a part the guide does not have', () => {
    const at: string[] = Object.values(GUIDE_PAGES).flatMap((v) => (typeof v === 'string' ? [v] : []));
    at.push('plans', 'work-list', 'map');
    for (const file of new Glob('packages/app/src/**/*.tsx').scanSync(ROOT)) {
      const text = readFileSync(join(ROOT, file), 'utf8');
      for (const m of text.matchAll(/<GuideMark at="([^"]+)"|\bguide="([^"]+)"/g)) at.push(m[1] ?? m[2]!);
    }
    const ask = { book, place: { read: [] }, away: new Set<string>() };
    const missing = [...new Set(at)].filter((x) => {
      const [page, part] = x.split('#') as [string, string?];
      const help = guideHelp(ask, page);
      return !help || (part !== undefined && !help.parts.some((p) => p.id === part));
    });
    expect(missing).toEqual([]);
  });

  test('a question typed in search that no longer finds its page', () => {
    const first = (q: string): string | undefined => guideHits(q, 1)[0]?.title;
    expect([first('how do I make a plan'), first('customize sprout'), first('comment on a slide'), first('BCN-10')]).toEqual(['Plans and sprints', 'Set up your Sprout', 'Comments', undefined]);
  });

  test('a film or a picture a page names that Vantage has no way to make', () => {
    // Read from the files: what is not made yet is cut from the page the hub shows.
    const named = pages().flatMap((p) => p.media);
    const walks = join(ROOT, 'guide/walks');
    const pictures = new Set([...picturesIn(walks).map((p) => `pictures/${p.name}.webp`), ...practicesIn(walks).map((p) => `pictures/practices/${p.name}.json`)]);
    expect(named.length).toBeGreaterThan(0);
    expect(named.filter((m) => !pictures.has(m) && !existsSync(join(walks, m.replace(/^films\/(.+)\.mp4$/, '$1.walk.yaml'))))).toEqual([]);
    // One no page shows is taken every day for nobody.
    const shown = new Set(named);
    expect([...pictures].filter((p) => !shown.has(p))).toEqual([]);
    expect((book.guide.try ?? []).filter((x) => !shown.has(`pictures/practices/${x}.json`))).toEqual([]);
  });

  test('a page that would ship with an empty place: a film or a picture it shows was never taken, and make films ONLY="<name>" takes it', () => {
    const looks = JSON.parse(readFileSync(join(ROOT, 'guide/films/looks.json'), 'utf8')) as Record<string, unknown>;
    const made = (m: string): boolean => m in looks && existsSync(join(ROOT, 'guide', m)) && (!isFilm(m) || existsSync(join(ROOT, 'guide', stillOf(m))));
    expect([...new Set(pages().flatMap((p) => p.media))].filter((m) => !made(m))).toEqual([]);
  });

  test('a picture whose numbers no list under it explains, or a list numbered like a picture that has none', () => {
    const all = pages();
    const off = picturesIn(join(ROOT, 'guide/walks')).flatMap((p) => all.filter((x) => x.media.includes(`pictures/${p.name}.webp`)).map((x) => ({ at: `${x.id}: ${p.name}`, marks: p.marks.length, key: keyUnder(x.text, `pictures/${p.name}.webp`) })));
    expect(off.length).toBeGreaterThan(0);
    expect(off.filter((o) => o.marks !== o.key)).toEqual([]);
  });

  test('a page with no questions on it, or a question that sends its reader to a part the page does not have', () => {
    const off = pages().flatMap(({ id, text }) => {
      const parts = new Set([...text.matchAll(/^#{2,3} (.+?)(?: \{#([\w-]+)\})?$/gm)].map((m) => m[2] ?? headingSlug(m[1]!)));
      const { questions } = book.pages.get(id)!;
      const lost = questions.filter((q) => q.part !== undefined && !parts.has(headingSlug(q.part))).map((q) => `${id}: ${q.part}`);
      return questions.length === QUESTIONS ? lost : [`${id} has ${questions.length} questions`, ...lost];
    });
    expect(off).toEqual([]);
  });

  test('a page about a screen that shows no picture of it', () => {
    expect(pages().filter((p) => p.media.length === 0 && !NO_SCREEN.has(p.id)).map((p) => p.id)).toEqual([]);
  });
});
