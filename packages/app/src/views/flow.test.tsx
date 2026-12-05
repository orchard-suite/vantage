import { withDom } from '../testing/dom.ts';
import { afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { templateSpec } from '../../../hub/src/flow/shape.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { payload } from './flow-editor.tsx';
import { FlowView, NewKindView } from './flow.tsx';

withDom();
withWire();

let realConfirm: typeof window.confirm;
beforeAll(() => {
  realConfirm = window.confirm;
});
afterEach(() => {
  window.confirm = realConfirm;
});

const HEAD = { title: 'Shop roadmap', words: 'The steps for Shop roadmap', label: 'Views', tabs: [{ label: 'Board', href: '/w/harbor/work?kind=SHOP' }, { label: 'Lifecycle', href: '/w/harbor/flow/SHOP', current: true }] };

const VIEW: ViewOf<'flow'> = {
  kind: 'flow',
  head: HEAD,
  summary: { text: 'Work is shipped when deployed to production carries every commit.', nobody: true },
  origin: { follows: 'expedited', prefix: 'SHOP' },
  self: 'Here, nobody approves their own work unless a check allows it.',
  picture: '<svg class="fl-rail"><text>first</text></svg>',
  rules: [{ html: '<b>Shipped</b> when deployed to production.' }],
  editor: { prefix: 'SHOP', version: 'v1', spec: templateSpec('expedited'), templates: { expedited: templateSpec('expedited'), gated: templateSpec('gated') }, environments: ['production', 'test'], intro: 'Change what moves an item into each step.' },
};

const wait = (ms: number): Promise<void> => act(() => new Promise<void>((r) => setTimeout(r, ms)));

describe('how a kind flows', () => {
  test('draws the answer, where its steps come from, the path, and each stage in words', () => {
    const { editor, ...reader } = VIEW;
    expect(editor).toBeDefined();
    const c = drawIn(<FlowView view={reader} />).container;
    expect(c.querySelector('.fl-summary .pill.bad')?.textContent).toBe('A gate has nobody to approve it');
    expect(c.querySelector('.ws-meta b')?.textContent).toBe('expedited');
    expect(c.querySelector('#fl-picture text')?.textContent).toBe('first');
    expect(c.querySelector('.fl-rules b')?.textContent).toBe('Shipped');
    expect(c.querySelector('[aria-current=page], .vt-tabs [aria-current]')).not.toBeNull();
    expect(c.querySelector('.fl-edit')).toBeNull();
  });

  test('an edit redraws the picture from the hub, and Save sends the path from the version it started at', async () => {
    const sent = wire((url) => (url.endsWith('/preview') ? { svg: '<svg><text>second</text></svg>', problems: ['Shipped needs evidence.'] } : { status: 'saved' }));
    const c = drawIn(<FlowView view={VIEW} />).container;
    fireEvent.change(c.querySelector('.fl-stage-row [aria-label="Stage name"]')!, { target: { value: 'Live' } });
    await wait(300);
    expect(c.querySelector('#fl-picture text')?.textContent).toBe('second');
    expect(c.querySelector('.fl-problems')?.textContent).toBe('Shipped needs evidence.');
    fireEvent.click([...c.querySelectorAll('button')].find((b) => b.textContent === "Save SHOP's flow")!);
    await settle();
    const save = sent.find((s) => s.url === '/api/v1/kinds/SHOP/flow')!;
    expect(save.body).toMatchObject({ expectedVersion: 'v1', stages: [{ id: 'shipped', text: 'Live' }] });
  });

  test('Add a test check puts a test stage and an approval before the last, and a template asks before it replaces', async () => {
    wire(() => ({ svg: '<svg/>' }));
    const c = drawIn(<FlowView view={VIEW} />).container;
    fireEvent.click([...c.querySelectorAll('button')].find((b) => b.textContent?.includes('Add a test check'))!);
    expect([...c.querySelectorAll<HTMLInputElement>('[aria-label="Stage name"]')].map((i) => i.value)).toEqual(['In test', 'Validated', 'Shipped']);
    expect(c.querySelectorAll('.fl-stage-row.gate')).toHaveLength(1);
    window.confirm = () => false;
    fireEvent.click([...c.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Gated'))!);
    expect(c.querySelectorAll('.fl-stage-row')).toHaveLength(3);
    await wait(300);
  });

  test('a fresh stage takes an id from its name, unique among the rest', () => {
    expect(payload([{ id: 'shipped', text: 'Shipped', entry: { by: 'evidence', evidence: [] } }, { id: '', text: 'Shipped', fresh: true, entry: { by: 'evidence', evidence: [] } }, { id: '', text: 'In delivery', fresh: true, entry: { by: 'evidence', evidence: [] } }]).map((s) => s.id)).toEqual(['shipped', 'shipped-2', 'in-delivery']);
  });
});

describe('a new kind of work', () => {
  test('asks who approves only for the gated template, and opens the new kind once made', async () => {
    const sent = wire(() => ({ prefix: 'SHOP' }));
    const c = drawIn(<NewKindView view={{ kind: 'new-kind', workspace: 'harbor' }} />).container;
    expect(c.querySelector('[name=approvers]')).toBeNull();
    fireEvent.click(c.querySelector('input[value=gated]')!);
    fireEvent.change(c.querySelector('[name=name]')!, { target: { value: 'Shop roadmap' } });
    fireEvent.change(c.querySelector('[name=prefix]')!, { target: { value: 'shop' } });
    fireEvent.change(c.querySelector('[name=approvers]')!, { target: { value: 'ada@example.com, team:qa' } });
    fireEvent.submit(c.querySelector('form')!);
    await settle();
    expect(sent[0]).toEqual({ url: '/api/v1/workspaces/harbor/kinds', method: 'POST', body: { name: 'Shop roadmap', prefix: 'SHOP', template: 'gated', approvers: ['ada@example.com', 'team:qa'] } });
    expect(location.pathname).toBe('/w/harbor/flow/SHOP');
  });
});
