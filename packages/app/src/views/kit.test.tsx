import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import { drawIn } from '../testing/frame.tsx';
import { KitView } from './kit.tsx';

withDom();

describe('the interface kit', () => {
  test('shows every part of the kit, and its switches, segments, and tabs work without saving', () => {
    const c = drawIn(<KitView />).container;
    const panels = [...c.querySelectorAll('.k-panel h2')].map((h) => h.textContent);
    expect(panels.length).toBeGreaterThan(5);
    const sw = c.querySelector('[role=switch]')!;
    const was = sw.getAttribute('aria-checked');
    fireEvent.click(sw);
    expect(sw.getAttribute('aria-checked')).not.toBe(was);
    const dark = [...c.querySelectorAll('button[aria-pressed]')].find((b) => b.textContent === 'Dark')!;
    fireEvent.click(dark);
    expect(dark.getAttribute('aria-pressed')).toBe('true');
    const tabs = [...c.querySelectorAll('[role=tab]')];
    fireEvent.click(tabs[1]!);
    expect(tabs[1]!.getAttribute('aria-selected')).toBe('true');
    expect(tabs[0]!.getAttribute('aria-selected')).toBe('false');
  });
});
