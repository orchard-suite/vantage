import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { drawIn } from '../testing/frame.tsx';
import { ScopeFrontView, StandardsView } from './standards.tsx';

withDom();

const SCOPES: ViewOf<'standards'>['scopes'] = [
  { name: 'Harbor Co', kind: 'organization', depth: 0, href: '/standards/harbor', current: false, lines: '2 lines' },
  { name: 'Dock', kind: 'department', depth: 1, href: '/standards/dock', current: true, lines: '1 line, and house lines for its members', front: '/scopes/dock' },
];

const LINE = { binding: 'must', line: 'Every workload runs on the platform', marks: [{ text: 'DOCK-2001', strong: true as const }, { text: 'Run on the platform' }, { pill: 'By domain', tone: 'info' as const }], reach: 'Reaches harbor, dock.' };

describe('the standards library', () => {
  test('before a scope is picked, lists every scope and asks to pick one', () => {
    const c = drawIn(<StandardsView view={{ kind: 'standards', title: 'Standards library', sub: 'Every scope and the lines that bind it.', lead: 'Pick a scope to read each line that binds it.', areas: [], scopes: SCOPES }} />).container;
    expect(c.querySelector('.sec-note')?.textContent).toBe('Pick a scope to read each line that binds it.');
    expect([...c.querySelectorAll('.lib-tree li')].map((l) => l.getAttribute('style'))).toEqual(['--d: 0;', '--d: 1;']);
    expect(c.querySelector('.lib-tree [aria-current=page]')?.textContent).toBe('Dock');
    expect(c.querySelector('.lib-tree a.gov-sets')?.getAttribute('href')).toBe('/scopes/dock');
  });

  test("a scope's page draws each line with why it binds and where it reaches, or says none may be read", () => {
    const view: ViewOf<'standards'> = { kind: 'standards', title: 'Standards: Dock', sub: 'department, edition 2', withheld: 'Some lines are read only to the scope.', areas: [{ title: 'Domain: platform', note: 'Dock sets it when you build on the platform.', lines: [LINE] }], scopes: SCOPES };
    const c = drawIn(<StandardsView view={view} />).container;
    expect(c.querySelector('.sd-area h3')?.textContent).toBe('Domain: platform');
    expect(c.querySelector('.sd-line .sd-meta b')?.textContent).toBe('DOCK-2001');
    expect(c.querySelector('.sd-line .pill.info')?.textContent).toBe('By domain');
    expect(c.querySelector('.sd-reach')?.textContent).toBe('Reaches harbor, dock.');
    expect(c.querySelector('.banner')?.textContent).toBe('Some lines are read only to the scope.');
    const none = drawIn(<StandardsView view={{ ...view, areas: [], none: 'No line you may read binds Dock.' }} />).container;
    expect(none.querySelector('.none-line')?.textContent).toBe('No line you may read binds Dock.');
  });
});

describe("a department's front page", () => {
  const FRONT: ViewOf<'scope-front'> = { kind: 'scope-front', title: 'Dock', scopeKind: 'department', steward: 'nina', library: '/standards/dock', areas: [{ title: 'Domain: platform', note: 'When you build on the platform.', none: 'No line yet.', lines: [] }], people: ['nina', 'user@example.com'], programs: [], workspaces: ['Dock'] };

  test('draws its domains, its people, programs, and workspaces, each saying when it has none', () => {
    const c = drawIn(<ScopeFrontView view={FRONT} />).container;
    expect(c.querySelector('.sd-area .none-line')?.textContent).toBe('No line yet.');
    expect([...c.querySelectorAll('.sd-side .sd-card h2')].map((h) => h.textContent)).toEqual(['People2', 'Programs0', 'Workspaces1']);
    expect(c.querySelector('.sd-side .none-line')?.textContent).toBe('No program.');
    expect(c.querySelector('.psub a.link')?.getAttribute('href')).toBe('/standards/dock');
    expect(c.querySelector('.pacts')).toBeNull();
  });

  test('offers its home space to a reader who may open it, and says when it holds no domain', () => {
    const c = drawIn(<ScopeFrontView view={{ ...FRONT, areas: [], none: 'Dock holds no domain yet.', home: { label: 'Open Dock', href: '/w/dock' } }} />).container;
    expect(c.querySelector('.pacts a')?.getAttribute('href')).toBe('/w/dock');
    expect(c.querySelector('.sd-main .none-line')?.textContent).toBe('Dock holds no domain yet.');
  });
});
