/** Laid out views of the example documents, shared by the export tests. */
import { join } from 'node:path';
import { loadModelFromFile, loadModelFromText } from '@vantage/model';
import { layoutView, type Layout } from '@vantage/layout';
import { FileIconSource } from '@vantage/render';

const EXAMPLES = join(import.meta.dir, '..', '..', '..', 'examples');

export const icons = new FileIconSource();

export function layoutsOf(example: 'shop' | 'harbor', ids: readonly string[]): Layout[] {
  const { model } = loadModelFromFile(join(EXAMPLES, example, `${example}.vantage.yaml`));
  if (!model) throw new Error(`${example} example failed to load`);
  return ids.map((id) => {
    const view = model.views.find((v) => v.id === id);
    if (!view) throw new Error(`no view ${id}`);
    return layoutView(model, view);
  });
}

/** A view whose box names a key, laid out, and the links a copy carries (VAN-0005). */
export function keyedLayout(): Layout {
  const { model } = loadModelFromText('title: Keys\nnodes:\n  - name: Cache SW-12\n    type: api\n    subtitle: after UTF-8\n    tags: [one]\n  - name: Shoppers\n    type: users\n    tags: [one]\nrelations:\n  - { from: shoppers, to: cache-sw-12, label: reads, tags: [one] }\nviews:\n  - id: one\n    title: One\n    include: { tags: [one] }\n');
  if (!model) throw new Error('keys model failed to load');
  return layoutView(model, model.views[0]!);
}

export const keyLinks = { get: (k: string) => (k === 'SW-12' ? { url: 'https://hub.example.com/w/shop/work/SW-12' } : undefined) };
