import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import { drawIn } from '../testing/frame.tsx';
import { railOf, TabBar } from './rail.tsx';

withDom();

describe('the rail', () => {
  test('a search lights Search, whatever place it is', () => {
    expect(railOf({ kind: 'other' }, true)).toBe('search');
    expect(railOf({ kind: 'home' }, true)).toBe('search');
  });

  test('each rail place lights its own button, and a page in a space lights none', () => {
    expect(railOf({ kind: 'home' }, false)).toBe('desk');
    expect(railOf({ kind: 'runs' }, false)).toBe('floor');
    expect(railOf({ kind: 'library' }, false)).toBe('library');
    expect(railOf({ kind: 'workspace', slug: 'harbor' }, false)).toBeUndefined();
  });
});

describe('the phone bar', () => {
  test('holds Desk, Floor, Create, the Spaces sheet, and Search, with the Desk lit at home', () => {
    const asked: string[] = [];
    const { container, getByLabelText, getByText } = drawIn(<TabBar on="desk" inSpace={false} badges={{ desk: 3, floor: 0 }} onPanel={() => void asked.push('panel')} onCreate={() => void asked.push('create')} />);
    const bar = container.querySelector('nav.tabbar')!;
    expect([...bar.querySelectorAll('span:not(.rb-badge)')].map((s) => s.textContent)).toEqual(['Desk', 'Floor', 'Spaces', 'Search']);
    expect(bar.querySelector('a[href="/"]')?.getAttribute('aria-current')).toBe('page');
    expect(bar.querySelector('a[href="/search"]')).toBeTruthy();
    expect(bar.querySelector('.rb-badge')?.textContent).toBe('3');
    fireEvent.click(getByLabelText('Create'));
    fireEvent.click(getByText('Spaces'));
    expect(asked).toEqual(['create', 'panel']);
  });
});
