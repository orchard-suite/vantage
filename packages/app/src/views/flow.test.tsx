import { withDom } from '../testing/dom.ts';
import { afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { templateSpec } from '../../../hub/src/flow/shape.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { payload } from './flow-editor.tsx';
import { FlowView } from './flow.tsx';

withDom();
withWire();

let realConfirm: typeof window.confirm;
beforeAll(() => {
  realConfirm = window.confirm;
});
afterEach(() => {
  window.confirm = realConfirm;
});

const HEAD = { title: 'Shop roadmap', words: 'The steps for Shop roadmap', label: 'Views', tabs: [{ label: 'Board', href: '/w/harbor/work?kind=SHOP' }, { label: 'Lifecycle', href: '/w/harbor/flow/SHOP', current: true }], looks: [] };

const VIEW: ViewOf<'flow'> = {
  kind: 'flow',
  head: HEAD,
  summary: { text: 'Work is shipped when deployed to production carries every commit.', nobody: true },
  origin: { name: 'the built-in expedited steps', own: false, lines: [] },
  self: 'Here, nobody approves their own work unless a check allows it.',
  picture: '<svg class="fl-rail"><text>first</text></svg>',
  rules: [{ html: '<b>Shipped</b> when deployed to production.' }],
  proof: { address: 'shop/shop', act: 'moves', version: 'v1', edits: true, reaches: [] },
  editor: { address: 'shop/shop', version: 'v1', spec: templateSpec('expedited'), templates: { expedited: templateSpec('expedited'), gated: templateSpec('gated') }, tiers: ['production', 'test'], intro: 'Change what moves an item into each step.', lifecycle: { states: [{ id: 'open', text: 'Open', class: 'not-started', checks: [] }, { id: 'done', text: 'Done', class: 'done', checks: [] }], moves: [{ from: 'open', to: 'done', label: 'finish', who: ['author'], by: 'both', approval: false, note: false }] }, roles: [], checks: [] },
};

const wait = (ms: number): Promise<void> => act(() => new Promise<void>((r) => setTimeout(r, ms)));

describe('how a kind flows', () => {

  test('an edit redraws the picture from the hub, and Save sends the path from the version it started at', async () => {
    const sent = wire((url) => (url.endsWith('/preview') ? { svg: '<svg><text>second</text></svg>', problems: ['Shipped needs evidence.'] } : { status: 'saved' }));
    const c = drawIn(<FlowView view={VIEW} />).container;
    fireEvent.change(c.querySelector('.fl-stage-row [aria-label="Stage name"]')!, { target: { value: 'Live' } });
    await wait(300);
    expect(c.querySelector('#fl-picture text')?.textContent).toBe('second');
    expect(c.querySelector('.fl-problems')?.textContent).toBe('Shipped needs evidence.');
    fireEvent.click([...c.querySelectorAll('button')].find((b) => b.textContent === 'Save this flow')!);
    await settle();
    const save = sent.find((s) => s.url === '/api/v1/kinds/shop%3Ashop/flow')!;
    expect(save.body).toMatchObject({ expectedVersion: 'v1', stages: [{ id: 'shipped', text: 'Live' }] });
  });

  test('a lifecycle that is no delivery path edits by its states and moves: a new state takes an id from its name, and its moves follow it', async () => {
    const sent = wire((url) => (url.endsWith('/preview') ? { svg: '<svg/>', problems: [] } : { status: 'saved' }));
    const c = drawIn(<FlowView view={{ ...VIEW, editor: { ...VIEW.editor!, spec: null } }} />).container;
    fireEvent.click([...c.querySelectorAll('button')].find((b) => b.textContent?.includes('Add a state'))!);
    fireEvent.change(c.querySelectorAll('.fl-state-row [aria-label="State name"]')[2]!, { target: { value: 'In review' } });
    fireEvent.click([...c.querySelectorAll('button')].find((b) => b.textContent?.includes('Add a move'))!);
    fireEvent.change(c.querySelectorAll('.fl-move-row [aria-label="To"]')[1]!, { target: { value: 'fresh-1' } });
    await wait(300);
    fireEvent.click([...c.querySelectorAll('button')].find((b) => b.textContent === 'Save these steps')!);
    await settle();
    const save = sent.find((s) => s.url === '/api/v1/kinds/shop%3Ashop/flow')!;
    expect(save.body).toMatchObject({ expectedVersion: 'v1', lifecycle: { states: [{ id: 'open' }, { id: 'done' }, { id: 'in-review', text: 'In review' }], moves: [{ from: 'open', to: 'done' }, { from: 'open', to: 'in-review' }] } });
  });

  test('a fresh stage takes an id from its name, unique among the rest', () => {
    expect(payload([{ id: 'shipped', text: 'Shipped', entry: { by: 'evidence', evidence: [] } }, { id: '', text: 'Shipped', fresh: true, entry: { by: 'evidence', evidence: [] } }, { id: '', text: 'In delivery', fresh: true, entry: { by: 'evidence', evidence: [] } }]).map((s) => s.id)).toEqual(['shipped', 'shipped-2', 'in-delivery']);
  });
});

