import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { defaultPrefs } from '../../../hub/src/prefs/model.ts';
import { drawIn, testFrame } from '../testing/frame.tsx';
import { Time } from './time.tsx';

withDom();

const reading = (prefs: Partial<ReturnType<typeof defaultPrefs>>, zone = 'UTC') => testFrame({ zone, shell: { ...testFrame().shell, prefs: { ...defaultPrefs(), ...prefs } } });

describe('a time on a page', () => {

  test('a calendar day keeps the day it names, and carries no clock', () => {
    const t = drawIn(<Time at="2026-11-28">Nov 28</Time>, reading({ 'dates.form': 'day', 'time.zone': 'Pacific/Auckland' })).container.querySelector('time')!;
    expect([t.textContent, t.hasAttribute('title')]).toEqual(['28 Nov 2026', false]);
  });
});
