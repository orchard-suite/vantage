import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { drawIn, testFrame } from '../testing/frame.tsx';
import { SpacesPanel } from './spaces.tsx';
import type { ShellSpace } from '../../../hub/src/web/shell-data.ts';

withDom();

const AREA: ShellSpace = { slug: 'me-area', kinds: [], registries: [], author: true, journal: false, own: true, personal: false, area: true, mirror: false, held: false };

/** The reader's frame with a restricted area inside their own space. */
function withArea() {
  const base = testFrame();
  return testFrame({ workspaces: [...base.workspaces, { slug: 'me-area', name: 'Restricted', count: 1 }], shell: { ...base.shell, spaces: { ...base.shell.spaces, 'me-area': AREA } } });
}

const panel = (open: string | undefined) => drawIn(<SpacesPanel frame={withArea()} open={open} node={undefined} onClose={() => undefined} onCreate={() => undefined} />, withArea()).container;

describe('the restricted area in the spaces panel', () => {
  test('is a line of Your space, shown while that space or the area is open, and never elsewhere', () => {
    expect(panel('me-area').querySelector('a[href="/w/me-area"]')).toBeTruthy();
    expect(panel('me').querySelector('a[href="/w/me-area"]')).toBeTruthy();
    const library = panel(undefined);
    expect(library.querySelector('a[href="/w/me-area"]')).toBeNull();
    expect(library.querySelector('a[href="/w/me"]')).toBeTruthy();
  });

  test('the journal is a line of the open space, beside its Room and never under More', () => {
    const open = panel('me');
    const journal = open.querySelectorAll('a[href="/w/me?tab=journal"]');
    expect(journal.length).toBe(1);
    expect(journal[0]!.closest('.tn-more')).toBeNull();
  });
});
