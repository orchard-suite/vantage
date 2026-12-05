import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { drawIn, testFrame } from '../testing/frame.tsx';
import { crumbsOf, scopePath, TopBar } from './topbar.tsx';

withDom();

const frame = testFrame({
  shell: {
    ...testFrame().shell,
    scopes: [
      { id: 'acme', name: 'Acme', kind: 'organization' },
      { id: 'platform', name: 'Platform', kind: 'team', parent: 'acme' },
      { id: 'harbor', name: 'Harbor', kind: 'program', parent: 'platform' },
    ],
    spaces: { ...testFrame().shell.spaces, harbor: { ...testFrame().shell.spaces['harbor']!, program: 'harbor' } },
  },
});

const record = { title: 'HAR-3001 Only the feed leaves', crumbs: [{ label: 'Harbor', href: '/w/harbor' }, { label: 'HAR records', href: '/w/harbor/records?registry=HAR' }, { label: 'HAR-3001' }] };

const draw = (settings = false) => drawIn(<TopBar list={crumbsOf(frame, record, 'harbor')} actions={[]} creates settings={settings} onPalette={() => undefined} onCreate={() => undefined} onAct={() => undefined} />, frame).container;

describe('the top bar', () => {
  test('the scope path skips a program named for its space and climbs to the scope it works under', () => {
    expect(scopePath(frame, 'harbor')).toEqual([{ label: 'Platform' }, { label: 'Harbor', href: '/w/harbor' }]);
    expect(scopePath(frame, undefined)).toEqual([]);
  });

  test('the breadcrumb is the scope path and the page steps, the space said once, a key as a key chip', () => {
    const c = draw();
    const words = [...c.querySelectorAll('.crumb > a, .crumb > span, .crumb > b')].map((e) => e.textContent);
    expect(words).toEqual(['Platform', 'Harbor', 'HAR records', 'HAR-3001']);
    expect(c.querySelector('.crumb b[aria-current=page] .key')?.textContent).toBe('HAR-3001');
    expect(c.querySelector('.crumb a[href="/w/harbor/records?registry=HAR"] .key')?.textContent).toBe('HAR');
  });

  test('a phone shows the parent as a way back and the page name', () => {
    const c = draw();
    expect(c.querySelector('.crumb-ph a')?.getAttribute('href')).toBe('/w/harbor/records?registry=HAR');
    expect(c.querySelector('.crumb-ph b')?.textContent).toBe('HAR-3001');
  });

  test('New sits beside search, except in Settings', () => {
    expect(draw().querySelector('[aria-label="New, C"]')).not.toBeNull();
    expect(draw().querySelector('.kbtn')?.textContent).toContain('Search or run a command');
    expect(draw(true).querySelector('[aria-label="New, C"]')).toBeNull();
  });
});
