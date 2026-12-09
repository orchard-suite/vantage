import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { AdminWriting } from './admin-writing.tsx';

withDom();
withWire();

const button = (root: ParentNode, label: string): HTMLButtonElement => [...root.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;
const field = (root: ParentNode, label: string): HTMLInputElement | HTMLTextAreaElement => root.querySelector(`[aria-label="${label}"]`) as HTMLInputElement;

const view = (custom = false): ViewOf<'admin-writing'> => ({
  kind: 'admin-writing',
  custom,
  writing: {
    warn: true,
    limits: { title: 65, opening: 160, line: 25 },
    sections: { why: 'Why', out: 'Not in this', agent: 'For the agent' },
    rules: ['Say what changes first.', 'Say why.'],
    examples: [{ name: 'A small item', text: '---\ntitle: March sales are in\n---\nFinance gets March.' }],
  },
});

describe('the admin Writing page (VAN-3150)', () => {
  test('shows the limits, the section names, the rules a line each, and each example', () => {
    const c = drawIn(<AdminWriting view={view()} />).container;
    expect((field(c, 'Title, in characters') as HTMLInputElement).value).toBe('65');
    expect((field(c, 'Detail for the worker') as HTMLInputElement).value).toBe('For the agent');
    expect(field(c, 'Rules, one a line').value).toBe('Say what changes first.\nSay why.');
    expect((field(c, "Example's name") as HTMLInputElement).value).toBe('A small item');
    expect(c.querySelector('.phead')?.textContent).toContain('The defaults.');
    expect(button(c, 'Use the defaults')).toBeUndefined();
  });

  test('saves everything together: a changed limit and name, the rules a line each, and no empty example', async () => {
    const sent = wire();
    const c = drawIn(<AdminWriting view={view()} />).container;
    fireEvent.change(field(c, 'One line of Done when, in words'), { target: { value: '20' } });
    fireEvent.change(field(c, 'Detail for the worker'), { target: { value: 'Details' } });
    fireEvent.change(field(c, 'Rules, one a line'), { target: { value: 'Say what changes first.\n\n  Name the store.  ' } });
    fireEvent.click(button(c, 'Add an example'));
    fireEvent.click(button(c, 'Save'));
    await settle();
    expect(sent[0]).toMatchObject({
      method: 'PUT',
      url: '/api/v1/admin/writing',
      body: { warn: true, limits: { title: 65, opening: 160, line: 20 }, sections: { why: 'Why', out: 'Not in this', agent: 'Details' }, rules: ['Say what changes first.', 'Name the store.'], examples: [{ name: 'A small item', text: '---\ntitle: March sales are in\n---\nFinance gets March.' }] },
    });
  });

  test('a changed page says so and offers the defaults back', () => {
    const c = drawIn(<AdminWriting view={view(true)} />).container;
    expect(c.querySelector('.phead')?.textContent).toContain('Changed from the defaults.');
    expect(button(c, 'Use the defaults')).toBeDefined();
  });
});
