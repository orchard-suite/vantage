import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { SpaceSproutModel } from '../../../hub/src/web/space-settings.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { SpaceSproutSec } from './space-sprout.tsx';

withDom();
withWire();

const SAVED: SpaceSproutModel = { address: 'instructions/harbor', owner: true, text: 'Name the order behind each answer.', version: 2, at: '2026-03-02T10:00:00.000Z', when: '2 days ago', by: 'user@example.com' };
const button = (root: ParentNode, label: string): HTMLButtonElement => [...root.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;

describe("a space's instructions for Sprout", () => {
  test('an owner sees the version and who saved it, and Save writes the layer', async () => {
    const sent = wire(() => ({ results: [{ status: 'saved' }] }));
    const c = drawIn(<SpaceSproutSec s={SAVED} />).container;
    expect(c.querySelector('#h-sp-sprout')?.textContent).toBe('Sprout in this space');
    expect(c.querySelector('.st-lab small')?.textContent).toContain('Version 2, saved');
    expect(c.querySelector('.st-lab small')?.textContent).toContain('by user@example.com');
    expect(button(c, 'Save').disabled).toBe(true);
    fireEvent.change(c.querySelector('textarea')!, { target: { value: 'Name the order and its shipment.' } });
    fireEvent.click(button(c, 'Save'));
    await settle();
    expect(sent.find((s) => s.url === '/api/v1/text/write')?.body).toMatchObject({ writes: [{ address: 'instructions/harbor', text: 'Name the order and its shipment.' }] });
  });

  test('a member reads the text and has nothing to save it with; a space with none says so', () => {
    const member = drawIn(<SpaceSproutSec s={{ ...SAVED, owner: false }} />).container;
    expect(member.querySelector('textarea')?.readOnly).toBe(true);
    expect(button(member, 'Save')).toBeUndefined();
    expect(member.querySelector('.st-lab small')?.textContent).toContain('Only the owner and Platform admins change this.');
    const none = drawIn(<SpaceSproutSec s={{ address: 'instructions/harbor', owner: true, text: '', version: 0 }} />).container;
    expect(none.querySelector('.st-lab small')?.textContent).toContain('None yet.');
  });
});
