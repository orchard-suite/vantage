import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { SproutStepsModel } from '../../../hub/src/web/flow-page.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { SproutSteps } from './flow-sprout.tsx';

withDom();
withWire();

const STEP = { state: 'shaping', step: 'Shaping', button: 'Shape it with Sprout', instructions: '', guide: 'guide#the-base-for-agentic-work', ends: 'Ends with approve, to Ready. Plan approved by the agent, so Sprout makes it on a ready plan.' };
const MODEL: SproutStepsModel = { address: 'shop/team-work', version: 'v3', author: true, steps: [STEP] };

describe("Sprout's work at each step", () => {
  test('an author changes the button and the rules, and Save sends both from the version it started at', async () => {
    const sent = wire(() => ({ status: 'saved', version: 'v4' }));
    const c = drawIn(<SproutSteps m={MODEL} />).container;
    expect(c.querySelector('.fl-sprout h2')?.textContent).toBe('Sprout on each step');
    expect(c.querySelector('.st-lab small')?.textContent).toContain('Plan approved by the agent');
    expect(c.querySelector('textarea')?.getAttribute('placeholder')).toContain('guide#the-base-for-agentic-work');
    const save = [...c.querySelectorAll('button')].find((b) => b.textContent === 'Save')!;
    expect(save.disabled).toBe(true);
    fireEvent.change(c.querySelector('textarea')!, { target: { value: 'Approve a plan that names its tests.' } });
    fireEvent.click(save);
    await settle();
    const put = sent.find((s) => s.url === '/api/v1/kinds/shop%3Ateam-work/sprout/shaping')!;
    expect(put.body).toEqual({ button: 'Shape it with Sprout', instructions: 'Approve a plan that names its tests.', expectedVersion: 'v3' });
  });

  test('a reader sees the settings and cannot save, and a kind the hub ships says where its own are set', () => {
    const reader = drawIn(<SproutSteps m={{ ...MODEL, author: false }} />).container;
    expect(reader.querySelector('textarea')?.disabled).toBe(true);
    expect(reader.querySelector('.fl-sprout-save')).toBeNull();
    const shipped = drawIn(<SproutSteps m={{ ...MODEL, version: null }} />).container;
    expect(shipped.querySelector('.st-h p')?.textContent).toContain('ships with the hub');
    expect(shipped.querySelector('.fl-sprout-save')).toBeNull();
  });
});
