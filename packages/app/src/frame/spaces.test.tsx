import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { drawIn, testFrame } from '../testing/frame.tsx';
import { shortKind, SpacesPanel } from './spaces.tsx';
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

describe('Starred and hidden spaces in the panel', () => {
  const draw = (frame: ReturnType<typeof testFrame>) => drawIn(<SpacesPanel frame={frame} open={undefined} node={undefined} onClose={() => undefined} onCreate={() => undefined} />, frame).container;
  const base = testFrame();
  const three = testFrame({ workspaces: [...base.workspaces, { slug: 'web', name: 'Web', count: 0 }], shell: { ...base.shell, spaces: { ...base.shell.spaces, web: { ...base.shell.spaces['harbor']!, slug: 'web', kinds: [], registries: [] } } } });

  test("lists the reader's own in order after the organization's pin, which they cannot unstar", () => {
    const frame = { ...three, user: { ...three.user, favorites: { setting: { pinned: [{ workspace: 'harbor', at: 0 }], hideable: false }, own: { mine: ['web'], hidden: [] } } } };
    const c = draw(frame);
    expect([...c.querySelectorAll('nav[aria-label=Starred] [data-fav]')].map((e) => e.getAttribute('data-fav'))).toEqual(['harbor', 'web']);
    expect(c.querySelector('.sp-pin')?.getAttribute('title')).toBe('Pinned for everyone');
    expect(c.querySelector('[aria-label="Unstar Web"]')?.getAttribute('aria-pressed')).toBe('true');
  });

  test('a pin the reader hid waits to be shown again, when the organization lets them hide it', () => {
    const frame = { ...three, user: { ...three.user, favorites: { setting: { pinned: [{ workspace: 'harbor', at: 0 }], hideable: true }, own: { mine: ['web'], hidden: ['harbor'] } } } };
    const c = draw(frame);
    expect([...c.querySelectorAll('nav[aria-label=Starred] [data-fav]')].map((e) => e.getAttribute('data-fav'))).toEqual(['web']);
    expect(c.querySelector('[aria-label="Show Harbor in your Starred again"]')).not.toBeNull();
  });

  test('a space the reader hid waits under Show hidden, with a way to show it', () => {
    const frame = testFrame({ shell: { ...base.shell, prefs: { ...base.shell.prefs, 'spaces.hidden': { hide: ['harbor'], show: [] } } } });
    const c = draw(frame);
    const hidden = c.querySelector('.spx-hidden')!;
    expect(hidden.querySelector('.ct')?.textContent).toBe('1');
    expect(hidden.querySelector('a[href="/w/harbor"]')).not.toBeNull();
    expect(hidden.querySelector('[aria-label="Show Harbor in your Spaces"]')).not.toBeNull();
  });
});

describe('a space with goals in the panel', () => {
  test('shows one Goals line after Work with its goals counted, and its goal kind leaves the Work tree', () => {
    const base = testFrame();
    const harbor = base.shell.spaces['harbor']!;
    const frame = testFrame({ shell: { ...base.shell, spaces: { ...base.shell.spaces, harbor: { ...harbor, kinds: [...harbor.kinds, { prefix: 'HGL', name: 'Harbor goals', count: 2, goal: true }] } } } });
    const c = drawIn(<SpacesPanel frame={frame} open="harbor" node={undefined} onClose={() => undefined} onCreate={() => undefined} />, frame).container;
    const goals = c.querySelector('a[href="/w/harbor/goals"]')!;
    expect(goals.textContent).toContain('Goals');
    expect(goals.textContent).toContain('2');
    const html = c.innerHTML;
    expect(html.indexOf('kind=HBR')).toBeGreaterThan(0);
    expect(html.indexOf('href="/w/harbor/goals"')).toBeGreaterThan(html.indexOf('kind=HBR'));
    expect(html).not.toContain('kind=HGL');
  });
});

describe('a kind in the panel', () => {
  test('a kind inside its own space drops the space name', () => {
    expect(shortKind('Platform Engineering goals', 'Platform Engineering')).toBe('Goals');
    expect(shortKind('Roadmap', 'Platform Engineering')).toBe('Roadmap');
    expect(shortKind('Platform Engineering', 'Platform Engineering')).toBe('Platform Engineering');
  });
});
