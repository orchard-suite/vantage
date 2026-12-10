import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import type { PaletteAnswer } from '../../../hub/src/palette/search.ts';
import { drawIn } from '../testing/frame.tsx';
import { wire, withWire } from '../testing/wire.ts';
import { filterHref, phraseClause, useListFilter, type ListFilter } from './list-filter.ts';
import { Palette } from './palette.tsx';

withDom();
withWire();

const ANSWER: PaletteAnswer = {
  q: 'replica',
  spaces: [{ title: 'Harbor', href: '/w/harbor', filter: 'workspace: harbor', mark: { space: 'harbor', letter: 'H', fam: 'a' } }],
  items: [{ key: 'HW-4', title: 'Move the replica', href: '/w/harbor/work/HW-4', where: 'Harbor', state: 'In review', filter: 'under: HW-4', mark: { ring: 'in-progress' } }],
  records: [{ key: 'HBR-2001', title: 'Replicas stay private', href: '/w/harbor/decisions/HBR-2001', where: 'Harbor', filter: 'rests-on: HBR-2001', mark: { seal: 'accepted' } }],
  docs: [{ title: 'Replica map', href: '/w/harbor/replica-map', where: 'Harbor', mark: { icon: 'diagram' } }],
  people: [],
};

const LIST: ListFilter = { action: '/w/harbor/work', keep: { view: 'all' }, query: 'state: review' };
function OnAList({ children }: { readonly children: React.ReactNode }) {
  useListFilter(LIST);
  return <>{children}</>;
}

const wait = (): Promise<void> => act(() => new Promise<void>((r) => setTimeout(r, 160)));
async function typeIn(text: string, list = false) {
  wire((url) => (url.startsWith('/api/v1/palette') ? { ...ANSWER, q: text.replace(/^\?\s*/, '') } : {}));
  const pal = <Palette open start="" onClose={() => undefined} onAct={() => undefined} />;
  const c = drawIn(list ? <OnAList>{pal}</OnAList> : pal).container;
  const input = c.querySelector<HTMLInputElement>('input[role=combobox]')!;
  fireEvent.change(input, { target: { value: text } });
  await wait();
  return { c, input };
}

describe('the palette', () => {
  test('asks Sprout first, then groups results under Work, Docs, Filter, and Go to', async () => {
    const { c } = await typeIn('replica', true);
    expect([...c.querySelectorAll('.gh')].map((g) => g.textContent)).toEqual(['Work', 'Docs', 'Filter', 'Go to']);
    const first = c.querySelector('[role=option]')!;
    expect(first.textContent).toContain('Ask Sprout: replica');
    expect(first.querySelector('kbd')?.textContent).toBe('?');
    // A single word is a search: nothing is chosen, so Enter searches everything.
    expect(c.querySelector('[aria-selected=true]')).toBeNull();
  });

  test('a work result shows its state mark and its state', async () => {
    const { c } = await typeIn('replica');
    const row = [...c.querySelectorAll('[role=option]')].find((o) => o.textContent?.includes('HW-4'))!;
    expect(row.querySelector('.ring.in-progress')).not.toBeNull();
    expect(row.querySelector('.r')?.textContent).toBe('In review');
    // With no list on the page there is nothing to filter.
    expect([...c.querySelectorAll('.gh')].map((g) => g.textContent)).toEqual(['Work', 'Docs', 'Go to']);
  });

  test('a phrase that starts with ? has Sprout chosen', async () => {
    const { c } = await typeIn('? replica');
    const chosen = c.querySelector('[aria-selected=true]');
    expect(chosen?.textContent).toContain('Ask Sprout: replica');
  });

  test('Tab turns the chosen result into a filter on the list', async () => {
    const { input } = await typeIn('replica', true);
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Tab' });
    expect(`${location.pathname}${location.search}`).toBe('/w/harbor/work?view=all&query=state%3A+review+under%3A+HW-4');
  });

  test('a list adds a clause once, and a phrase of words is quoted', () => {
    expect(phraseClause('active directory')).toBe('"active directory"');
    expect(phraseClause('replica')).toBe('replica');
    expect(filterHref(LIST, 'state: review')).toBe('/w/harbor/work?view=all&query=state%3A+review');
  });
});
