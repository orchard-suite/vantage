import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { EditorKit } from '../../../viewer/src/editor/kit.ts';
import type { NewPageOptions } from '../../../viewer/src/editor/new-page.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle } from '../testing/wire.ts';
import { NewView } from './new.tsx';

withDom();

const VIEW: ViewOf<'new'> = {
  kind: 'new',
  workspace: 'harbor',
  spaces: [
    { slug: 'me', name: 'Your space' },
    { slug: 'harbor', name: 'Harbor' },
  ],
  starts: [
    { id: 'blank', title: 'Blank', href: '/new?in=harbor', on: false },
    { id: 'shop', title: 'Shop Architecture', href: '/new?in=harbor&from=shop', on: true },
  ],
  starter: { title: 'Shop Architecture', yaml: 'title: Shop Architecture\n' },
  limits: { description: 4000, notes: 20000 },
};

/** A stand-in editor bundle: it keeps where it mounted, with what, and how often it stopped. */
function stubEditor() {
  const seen = { roots: [] as HTMLElement[], opts: [] as NewPageOptions[], stopped: 0 };
  const kit = {
    create: () => {
      throw new Error('not in this test');
    },
    mountNew: (root: HTMLElement, o: NewPageOptions) => {
      seen.roots.push(root);
      seen.opts.push(o);
      return () => seen.stopped++;
    },
  } as unknown as EditorKit;
  window.VantageEditor = kit;
  return seen;
}

afterEach(() => {
  delete window.VantageEditor;
});

describe('the new diagram page', () => {
  test('draws the start, the space it saves to, and the YAML, then mounts the editor on it and takes it down on leaving', async () => {
    const e = stubEditor();
    const r = drawIn(<NewView view={VIEW} />);
    await settle();
    const c = r.container;
    expect(c.querySelector('[aria-current=page]')?.textContent).toBe('Shop Architecture');
    expect(c.querySelector<HTMLSelectElement>('#new-ws')?.value).toBe('harbor');
    expect(c.querySelector<HTMLTextAreaElement>('#new-yaml')?.value).toBe('title: Shop Architecture\n');
    expect(c.querySelector('#new-describe')).toBeNull();
    expect(e.roots[0]?.querySelector('#new')).not.toBeNull();
    expect(e.opts[0]?.describe).toBeUndefined();
    r.unmount();
    expect(e.stopped).toBe(1);
  });

  test('offers Describe it when the hub has a model API, and a created diagram opens in place', async () => {
    const e = stubEditor();
    const describe = { models: ['model-a', 'model-b'], defaultModel: 'model-a', allowance: { daily: 5000, used: 0, monthly: 100000, usedMonth: 0 } } as unknown as NonNullable<ViewOf<'new'>['describe']>;
    const c = drawIn(<NewView view={{ ...VIEW, describe }} />).container;
    await settle();
    expect(c.querySelector('#new-describe')).not.toBeNull();
    expect(c.querySelector<HTMLTextAreaElement>('#new-desc')?.maxLength).toBe(4000);
    expect(e.opts[0]?.describe).toBe(describe);
    history.replaceState(null, '', '/new');
    e.opts[0]!.opened('/w/harbor/shop-architecture');
    expect(location.pathname).toBe('/w/harbor/shop-architecture');
  });
});
