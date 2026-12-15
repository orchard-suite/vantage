import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { loadModelFromFile } from '@vantage/model';
import { buildBundle } from '@vantage/render';
import type { Bundle, BundlePicture } from './bundle.ts';
import { Reshaper } from './reshape.ts';

const { model } = loadModelFromFile(join(import.meta.dir, '..', '..', '..', 'examples', 'harbor', 'harbor.vantage.yaml'));
const kind = (p: BundlePicture | undefined, id: string): string | undefined => p?.boxes.find((b) => b.id === id)?.kind;
const box = (p: BundlePicture, id: string) => p.boxes.find((b) => b.id === id)!;

test('a reader\'s opened groups survive a zoom and a second open, and undoing them all is the view as authored', async () => {
  const bundle = buildBundle(model!, { embedFonts: false }) as unknown as Bundle;
  // The engine bundle as the build makes it, so the test talks to a real worker.
  const engine = await Bun.build({ entrypoints: [join(import.meta.dir, 'engine-worker.ts')], target: 'browser', format: 'iife' });
  const shaper = new Reshaper(bundle, { text: await engine.outputs[0]!.text() });
  const base = bundle.views.find((v) => v.id === 'subscriptions')!;
  expect(shaper.canOpen(base, base.boxes.find((b) => b.kind === 'leaf')!.id)).toBe(false);
  shaper.toggle(base, box(base, 'rg-prod-web'));
  shaper.toggle(base, box(base, 'rg-test-web'));
  const two = await shaper.picture(base, undefined);
  expect([kind(two, 'rg-prod-web'), kind(two, 'rg-test-web')]).toEqual(['container', 'container']);
  expect(kind(await shaper.picture(base, 'prod-sub'), 'devtest-sub')).toBe('collapsed');
  const back = shaper.ready(base, undefined);
  expect([kind(back, 'rg-prod-web'), kind(back, 'rg-test-web')]).toEqual(['container', 'container']);
  shaper.toggle(base, box(back!, 'rg-prod-web'));
  shaper.toggle(base, box(back!, 'rg-test-web'));
  expect(shaper.ready(base, undefined)).toBe(base);
  // A depth is a change like any other, and the authored depth undoes it.
  const ctx = bundle.views.find((v) => v.id === 'context')!;
  shaper.setDepth(ctx, 1);
  expect((await shaper.picture(ctx, undefined))!.boxes.length).toBeGreaterThan(ctx.boxes.length);
  shaper.setDepth(ctx, 0);
  expect(shaper.ready(ctx, undefined)).toBe(ctx);
  const { kit: _, ...plain } = bundle;
  shaper.setBundle(plain);
});

test('a follower adopts a leader\'s changes as plain lists, and says whether its picture changed', () => {
  const { kit: _, ...bundle } = buildBundle(model!, { embedFonts: false }) as unknown as Bundle;
  const base = bundle.views.find((v) => v.id === 'subscriptions')!;
  const leader = new Reshaper(bundle, undefined);
  const follower = new Reshaper(bundle, undefined);
  expect(leader.changes(base)).toBeUndefined();
  leader.toggle(base, base.boxes.find((b) => b.kind !== 'leaf')!);
  leader.setDepth(base, 2);
  const g = leader.changes(base)!;
  expect([g.detail, g.open.length + g.shut.length]).toEqual([2, 1]);
  expect([follower.adopt(base, g), follower.adopt(base, g)]).toEqual([true, false]);
  expect(follower.changes(base)).toEqual(g);
  expect(follower.adopt(base, undefined)).toBe(true);
  expect(follower.changes(base)).toBeUndefined();
});
