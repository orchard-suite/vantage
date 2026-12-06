import { withDom } from '../chat/testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { page } from '../chat/testing/page.ts';
import { drawIn } from '../testing/frame.tsx';
import { viewKey } from './index.tsx';
import { conversationAt, SproutView } from './sprout.tsx';

withDom();

describe("Sprout's page", () => {
  test('the address names the conversation shown, and the new chat names none', () => {
    expect(conversationAt('/sprout')).toBeNull();
    expect(conversationAt('/sprout/')).toBeNull();
    expect(conversationAt('/sprout/c1')).toBe('c1');
    expect(conversationAt('/sprout/c%201?from=desk#end')).toBe('c 1');
    expect(conversationAt('/w/shop')).toBeNull();
  });

  test('its view stays mounted between its addresses, where every other page starts fresh', () => {
    expect(viewKey('sprout', '/sprout')).toBe(viewKey('sprout', '/sprout/c1'));
    expect(viewKey('desk', '/')).not.toBe(viewKey('desk', '/w/shop'));
  });

  test('at its own address it draws the new chat, and says when the hub has no model', () => {
    drawIn(<SproutView view={{ kind: 'sprout', configured: false }} />);
    expect(page().getByRole('heading', { name: 'What should we work on?' })).not.toBeNull();
    const box = page().getByRole('textbox', { name: 'Message Sprout' }) as HTMLTextAreaElement;
    expect(box.disabled).toBe(true);
    expect(box.placeholder).toMatch(/no model/);
  });
});
