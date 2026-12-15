import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GOLDEN_SETS, layoutView } from '@vantage/layout';
import { loadModelFromFile, type Model, type ModelNode, type ResolvedView } from '@vantage/model';
import { bundleDraw, viewBundle } from '@vantage/render';
import { ViewDigests, namedNodes, nodesDrawn, nodesRead } from './view-digest.ts';

const root = join(import.meta.dir, '..', '..', '..', '..');
const ctx = { shared: 'test', document: 'doc', thresholdDays: 7, now: new Date('2026-11-01T00:00:00Z') };

/** A view's whole entry as a render stores it, picture included; drawn fresh, never from the layout cache. */
function entryOf(model: Model, view: ResolvedView): string {
  const layout = layoutView(model, view, undefined, new Map());
  return JSON.stringify(viewBundle(model, view, layout, bundleDraw(model)(layout)));
}

/** The model with one node changed the way an edit would change it. */
function edited(model: Model, id: string, change: (n: ModelNode) => ModelNode): Model {
  const nodes = new Map(model.nodes);
  nodes.set(id, change(model.nodes.get(id)!));
  return { ...model, nodes };
}

describe('view digests', () => {
  for (const set of GOLDEN_SETS) {
    test(`${set}: a view whose digest stays the same draws the same picture`, () => {
      const { model } = loadModelFromFile(join(root, 'examples', set));
      const views = model!.views.filter((v) => v.kind !== 'walkthrough' || model!.views.find((b) => b.id === v.view)?.kind === 'relation');
      const before = new ViewDigests(model!, ctx);
      const digests = new Map(views.map((v) => [v.id, before.digest(v, undefined)]));
      const pictures = new Map(views.map((v) => [v.id, entryOf(model!, v)]));
      // A sample of nodes spread over the example, so a large one stays quick: renamed, then given a new fact.
      const all = [...model!.nodes.keys()];
      const step = Math.max(1, Math.floor(all.length / 25));
      const ids = all.filter((_, i) => i % step === 0);
      for (const id of ids) {
        for (const change of [(n: ModelNode): ModelNode => ({ ...n, name: `${n.name} renamed` }), (n: ModelNode): ModelNode => ({ ...n, facts: [...n.facts, { label: 'added', value: 'a much longer value' }] })]) {
          const after = edited(model!, id, change);
          const digests2 = new ViewDigests(after, ctx);
          for (const v of views) {
            const same = digests2.digest(v, undefined) === digests.get(v.id);
            if (same) expect(entryOf(after, v)).toBe(pictures.get(v.id)!);
            // A node the view draws always moves its digest.
            if (v.kind === 'relation' && nodesDrawn(model!, v).has(id)) expect(same).toBe(false);
            if ((v.kind === 'sequence' || v.kind === 'flow' || v.kind === 'timeline') && namedNodes(model!, v).has(id)) expect(same).toBe(false);
          }
        }
      }
    }, 60_000);
  }

  test('a box a relation view does not draw still moves its digest when it moves in the tree', () => {
    const { model } = loadModelFromFile(join(root, 'examples', GOLDEN_SETS[0]));
    for (const v of model!.views) {
      if (v.kind !== 'relation') continue;
      const drawn = nodesDrawn(model!, v);
      const id = [...nodesRead(model!, v)].find((n) => !drawn.has(n) && model!.nodes.get(n)!.childIds.length === 0);
      if (id === undefined) continue;
      const parent = model!.nodes.get(id)!.parentId!;
      // A box that vanished: its container counts one fewer inside.
      const nodes = new Map(model!.nodes);
      nodes.delete(id);
      nodes.set(parent, { ...nodes.get(parent)!, childIds: nodes.get(parent)!.childIds.filter((c) => c !== id) });
      expect(new ViewDigests({ ...model!, nodes }, ctx).digest(v, undefined)).not.toBe(new ViewDigests(model!, ctx).digest(v, undefined));
      return;
    }
    throw new Error('no relation view holds a box it does not draw');
  });

  test('a deck moves its digest when a box its slides name or a view it embeds changes', () => {
    const dir = join(root, 'examples', 'shop');
    // A document that still holds a deck beside its pictures: the example's deck, written in the diagram's own words.
    const held = loadModelFromFile(join(dir, 'shop-review.vantage.yaml')).model!.views[0]!;
    const deck = { ...held, file: undefined, text: readFileSync(join(dir, 'pages', 'shop-review.md'), 'utf8').replaceAll('shop>', '') } as typeof held;
    const shop = loadModelFromFile(join(dir, 'shop.vantage.yaml')).model!;
    const model: typeof shop | undefined = { ...shop, views: [...shop.views, deck] };
    const withFiles = { ...ctx, file: (path: string) => new Uint8Array(readFileSync(path.startsWith('/') ? path : join(dir, path))) };
    const base = new ViewDigests(model!, withFiles).digest(deck, undefined);
    const renamed = (id: string): string => new ViewDigests(edited(model!, id, (n) => ({ ...n, name: `${n.name} renamed` })), { ...withFiles, document: 'edited' }).digest(deck, undefined);
    expect(renamed('stripe')).not.toBe(base);
    const retitle = (id: string): string => new ViewDigests({ ...model!, views: model!.views.map((v) => (v.id === id ? { ...v, title: `${v.title} renamed` } : v)) }, { ...withFiles, document: 'edited' }).digest(deck, undefined);
    expect(retitle('context')).not.toBe(base);
  });

  test('an anchor moved on a node the view reads moves its digest', () => {
    const { model } = loadModelFromFile(join(root, 'examples', GOLDEN_SETS[0]));
    const view = model!.views.find((v) => v.kind === 'relation')!;
    if (view.kind !== 'relation') throw new Error('expected a relation view');
    const read = [...nodesRead(model!, view)];
    const digests = new ViewDigests(model!, ctx);
    const base = digests.digest(view, new Map([[read[0]!, { x: 1, y: 1 }]]));
    expect(digests.digest(view, new Map([[read[0]!, { x: 2, y: 1 }]]))).not.toBe(base);
  });
});
