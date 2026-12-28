/**
 * Vantage's own guide against the rest of its release: each break here
 * would ship a page that is missing, a help mark that opens nothing, or a
 * film nobody can make.
 */
import { describe, expect, test } from 'bun:test';
import { Glob } from 'bun';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { docDiagnostics } from '@vantage/render';
import { GUIDE_PAGES } from '../packages/app/src/frame/page-guide.ts';
import { shippedCovered } from '../packages/hub/src/guide/coverage.ts';
import { guideHits } from '../packages/hub/src/guide/hits.ts';
import { shippedGuide } from '../packages/hub/src/guide/shipped.ts';
import { guideHelp } from '../packages/hub/src/web/guide-model.ts';

const ROOT = join(import.meta.dir, '..');
const book = shippedGuide();
const held = new Set([...book.pages.values()].flatMap((p) => p.features));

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

  test('a film a page names that no walk makes', () => {
    // Read from the files: a film that is not made yet is cut from the page the hub shows.
    const films = [...new Glob('guide/pages/**/*.md').scanSync(ROOT)].flatMap((f) => [...readFileSync(join(ROOT, f), 'utf8').matchAll(/\(films\/([a-z0-9-]+)\.mp4\)/g)].map((m) => m[1]!));
    expect(films.length).toBeGreaterThan(0);
    expect(films.filter((f) => !existsSync(join(ROOT, 'guide/walks', `${f}.walk.yaml`)))).toEqual([]);
  });
});
