/**
 * Vantage's own guide against the rest of its release: each break here
 * would ship a page that is missing, a help mark that opens nothing, or a
 * film or a picture nobody can make.
 */
import { describe, expect, test } from 'bun:test';
import { Glob } from 'bun';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { docDiagnostics } from '@vantage/render';
import { GUIDE_PAGES } from '../packages/app/src/frame/page-guide.ts';
import { picturesIn } from '../packages/film/src/index.ts';
import { shippedCovered } from '../packages/hub/src/guide/coverage.ts';
import { guideHits } from '../packages/hub/src/guide/hits.ts';
import { shippedGuide } from '../packages/hub/src/guide/shipped.ts';
import { guideHelp } from '../packages/hub/src/web/guide-model.ts';

const ROOT = join(import.meta.dir, '..');
const book = shippedGuide();
const held = new Set([...book.pages.values()].flatMap((p) => p.features));

/** Pages for what works out of sight, or on another app's screen: they have nothing of Vantage's to show. */
const NO_SCREEN = new Set(['addresses', 'catalog-feed', 'event-feed', 'files', 'icons', 'mappings', 'nightly-review', 'proving', 'push', 'sprout-office', 'tracker-mirror', 'work-imports']);
/** Each chapter and look-up page as its file has it, with every film and picture it names. */
const pages = (): { id: string; media: string[] }[] =>
  [...new Glob('guide/pages/{learn,look}/*.md').scanSync(ROOT)].map((f) => ({
    id: basename(f, '.md'),
    media: [...readFileSync(join(ROOT, f), 'utf8').matchAll(/\]\(((?:films|pictures)\/[^)\s]+)\)/g)].map((m) => m[1]!),
  }));

describe("Vantage's own guide", () => {
  test('a chapter that uses a word before it is taught, or a link in a page to nothing', () => {
    expect(docDiagnostics(book.model, { assets: book.assets }).filter((d) => d.severity === 'error').map((d) => d.message)).toEqual([]);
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
    expect([first('how do I make a plan'), first('customize sprout'), first('comment on a slide'), first('BCN-10')]).toEqual(['Plans', 'Your Sprout', 'Comments', undefined]);
  });

  test('a film or a picture a page names that Vantage has no way to make', () => {
    // Read from the files: what is not made yet is cut from the page the hub shows.
    const named = pages().flatMap((p) => p.media);
    const walks = join(ROOT, 'guide/walks');
    const pictures = new Set(picturesIn(walks).map((p) => `pictures/${p.name}.webp`));
    expect(named.length).toBeGreaterThan(0);
    expect(named.filter((m) => !pictures.has(m) && !existsSync(join(walks, m.replace(/^films\/(.+)\.mp4$/, '$1.walk.yaml'))))).toEqual([]);
  });

  test('a page about a screen that shows no picture of it', () => {
    expect(pages().filter((p) => p.media.length === 0 && !NO_SCREEN.has(p.id)).map((p) => p.id)).toEqual([]);
  });
});
