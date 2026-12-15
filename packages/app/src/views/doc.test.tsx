import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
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
      return { stop: () => seen.stopped++, unsaved: () => seen.unsaved, marks: () => undefined, slideMode: () => false };
    },
  };
  window.vantageViewer = bundle;
  return seen;
}

afterEach(() => {
  delete window.vantageViewer;
});

describe("a document's page", () => {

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
