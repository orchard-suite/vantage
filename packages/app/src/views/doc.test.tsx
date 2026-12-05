import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { QueryClientProvider } from '@tanstack/react-query';
import type { ViewerBundle, ViewerMountOptions } from '../../../viewer/src/main.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle } from '../testing/wire.ts';
import { navigate } from '../lib/router.ts';
import { DocView } from './doc.tsx';

withDom();

/** A stand-in viewer bundle on the page: it keeps what it mounted, what it stopped, and whether its YAML is unsaved. */
function stubViewer() {
  const seen = { mounted: [] as ViewerMountOptions[], on: [] as HTMLElement[], stopped: 0, unsaved: false };
  const bundle: ViewerBundle = {
    mount: (el, o) => {
      seen.mounted.push(o);
      seen.on.push(el);
      return { stop: () => seen.stopped++, unsaved: () => seen.unsaved };
    },
  };
  window.vantageViewer = bundle;
  return seen;
}

afterEach(() => {
  delete window.vantageViewer;
});

describe("a document's page", () => {
  test('mounts the viewer on its file in a canvas the bare page leaves alone, and takes it down on leaving', async () => {
    const v = stubViewer();
    const r = drawIn(<DocView view={{ kind: 'doc', file: 'harbor/orders', theme: 'dark' }} />);
    await settle();
    expect(v.mounted).toEqual([{ file: 'harbor/orders', theme: 'dark' }]);
    const el = v.on[0]!;
    expect([el.id, el.className, el.hasAttribute('data-frame'), el.hasAttribute('data-app')]).toEqual(['vantage', 'vt-doc', true, true]);
    r.unmount();
    expect(v.stopped).toBe(1);
  });

  test('another document mounts again, after the first is taken down', async () => {
    const v = stubViewer();
    const r = drawIn(<DocView view={{ kind: 'doc', file: 'harbor/orders' }} />);
    await settle();
    r.rerender(
      <QueryClientProvider client={r.client}>
        <DocView view={{ kind: 'doc', file: 'harbor/billing' }} />
      </QueryClientProvider>,
    );
    await settle();
    expect(v.mounted.map((o) => o.file)).toEqual(['harbor/orders', 'harbor/billing']);
    expect(v.stopped).toBe(1);
  });

  test('asks before the app leaves while the YAML holds a change not yet saved', async () => {
    const v = stubViewer();
    history.replaceState(null, '', '/w/harbor/orders');
    drawIn(<DocView view={{ kind: 'doc', file: 'harbor/orders' }} />);
    await settle();
    const asked: string[] = [];
    const realConfirm = window.confirm;
    window.confirm = (q?: string) => {
      asked.push(q ?? '');
      return false;
    };
    try {
      navigate('/w/harbor/billing');
      expect(location.pathname).toBe('/w/harbor/billing');
      history.replaceState(null, '', '/w/harbor/orders');
      v.unsaved = true;
      navigate('/w/harbor/billing');
      expect(asked).toEqual(['The YAML has changes that are not saved. Leave anyway?']);
      expect(location.pathname).toBe('/w/harbor/orders');
    } finally {
      window.confirm = realConfirm;
    }
  });
});
