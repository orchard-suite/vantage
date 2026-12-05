import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { drawIn } from '../testing/frame.tsx';
import { ActsContext, type Acts } from '../lib/acts.tsx';
import { StandardView } from './standard.tsx';

withDom();

const LINE = {
  id: 'line-1',
  n: 1,
  binding: 'must',
  line: 'Every release carries a signed proof',
  marks: [
    { key: 'HBR-3001', href: '/w/harbor/decisions/HBR-3001', title: 'Sign every release' },
    { text: 'Harbor' },
    { text: 'Applies to releases' },
    { pill: 'Conflicts with rule 2', tone: 'bad' as const, href: '/conflicts/4' },
    { pill: 'Exception 3 until May 1', tone: 'warn' as const, href: '/w/harbor/standard/exceptions/3' },
  ],
};

const VIEW: ViewOf<'standard'> = {
  kind: 'standard',
  title: 'The standard for Harbor',
  sub: ['Harbor', 'Version 2, published Apr 2', '2 rules of its own'],
  steward: 'nina',
  propose: 'harbor',
  compare: [{ label: 'With version 1', href: '/w/harbor/standard?compare=1' }],
  filters: [
    { label: 'All 3', href: '/w/harbor/standard', pressed: true },
    { label: 'Set by Dock 1', href: '/w/harbor/standard?from=set%3Adock', pressed: false },
  ],
  bands: [{ title: 'Platform rules, set by Dock', count: '1 rule', note: 'Dock sets the platform rules. They apply to everyone.', areas: [{ title: 'Delivery', count: '1 rule', fold: true, lines: [{ ...LINE, id: 'line-3', n: 3, marks: [{ text: 'Set by Dock', strong: true }] }] }] }],
  areas: [{ title: 'Security', count: '1 rule', fold: true, lines: [LINE] }],
  side: {
    space: 'Harbor',
    conflicts: [{ text: 'Rule 1 and rule 2 clash. Both apply until it is settled. Decided by', keys: [{ ref: 'HBR-3001' }, { ref: 'HBR-3002' }], link: { label: 'Open conflict 4', href: '/conflicts/4' } }],
    exceptions: [{ label: 'Exception 3 to HBR-3001', href: '/w/harbor/standard/exceptions/3', note: 'Rule 1, ends May 1' }],
    versions: [
      { label: 'Version 2', href: '/w/harbor/standard?edition=2', current: true, note: 'Apr 2, 2 rules, 1 change' },
      { label: 'Version 1', href: '/w/harbor/standard?edition=1', current: false, note: 'Mar 1, 1 rule, 1 change' },
    ],
  },
};

describe('the standard', () => {
  test('draws each line with its number, binding word, record, and the pills that bend or hold it, the domain band first', () => {
    const c = drawIn(<StandardView view={VIEW} />).container;
    const line = c.querySelector('#line-1')!;
    expect(line.querySelector('.sd-n')?.textContent).toBe('1');
    expect(line.querySelector('.bind.must')?.textContent).toBe('MUST');
    expect(line.querySelector('a.key')?.getAttribute('href')).toBe('/w/harbor/decisions/HBR-3001');
    expect([...line.querySelectorAll('a.pill')].map((a) => [a.className, a.getAttribute('href')])).toEqual([
      ['pill bad', '/conflicts/4'],
      ['pill warn', '/w/harbor/standard/exceptions/3'],
    ]);
    expect([...c.querySelectorAll('.sd-main > *')].map((e) => e.className)).toEqual(['sd-bar', 'sd-band', 'sd-area']);
    expect(c.querySelector('.sd-band h2')?.textContent).toBe('Platform rules, set by Dock1 rule');
    expect(c.querySelector('.sd-band .sd-by')?.textContent).toBe('Set by Dock');
    expect(c.querySelector('[aria-label="Where rules come from"] [aria-current=page]')?.textContent).toBe("All 3");
  });

  test('says who follows it, its conflicts, exceptions, and versions beside the lines', () => {
    const c = drawIn(<StandardView view={VIEW} />).container;
    expect(c.querySelector('#sd-c')?.textContent).toBe('Open conflicts1');
    expect(c.querySelector('.sd-card.bad p')?.textContent).toBe('Rule 1 and rule 2 clash. Both apply until it is settled. Decided by HBR-3001 and HBR-3002.');
    expect(c.querySelector('[aria-labelledby=sd-ed] [aria-current=page]')?.textContent).toBe('Version 2');
    expect(c.querySelector('.psub')?.textContent).toContain('Every standard');
  });

  test('Propose a rule opens the create dialog as a record in the space', () => {
    const asked: string[] = [];
    const acts: Acts = { act: (n) => asked.push(n), say: () => undefined, refresh: async () => undefined };
    const c = drawIn(
      <ActsContext.Provider value={acts}>
        <StandardView view={VIEW} />
      </ActsContext.Provider>,
    ).container;
    fireEvent.click([...c.querySelectorAll('button')].find((b) => b.textContent === 'Propose a rule')!);
    expect(asked).toEqual(['create:record:harbor']);
  });

  test('an older version says which is newest, and a comparison strikes the old words', () => {
    const diff = { title: 'Version 2 against version 1', said: '1 changed', close: '/w/harbor/standard', rows: [{ change: 'changed' as const, word: 'Changed', before: { binding: 'should', line: 'Sign releases' }, after: { binding: 'must', line: 'Every release carries a signed proof' }, key: { ref: 'HBR-3001' } }] };
    const c = drawIn(<StandardView view={{ ...VIEW, old: { version: 1, newest: 2, href: '/w/harbor/standard' }, diff }} />).container;
    expect(c.querySelector('.banner')?.textContent).toBe('You are reading version 1. Version 2 is the newest.');
    expect(c.querySelector('.sd-cmp.changed .sd-was')?.textContent).toBe('SHOULDSign releases');
  });

  test('with no edition yet, says accepted decisions become rules', () => {
    const c = drawIn(<StandardView view={{ ...VIEW, empty: true, bands: [], areas: [], filters: [], compare: [] }} />).container;
    expect(c.querySelector('.none-here')?.textContent).toBe('No rules yet. Accepted decisions become rules here.');
    expect(c.querySelector('.sd-body')).toBeNull();
  });
});
