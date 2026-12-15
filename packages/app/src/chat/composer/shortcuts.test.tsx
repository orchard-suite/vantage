import { withDom } from '../../testing/dom.ts';
import { afterEach, expect, test } from 'bun:test';
import { cleanup } from '@testing-library/react';
import type { Conversation } from '../state/conversation.ts';
import { page, settle } from '../testing/page.ts';
import { keyCommandOf } from '../keys/keys.ts';

withDom();
afterEach(async () => {
  cleanup();
  await settle();
});

const conversation: Conversation = { seq: 1, title: '', state: 'done', model: 'harbor-large', mode: 'default', entries: [], turns: [], queue: [], todos: [], tasks: [] };

test('Command or Control with Shift and a letter names a control, and nothing else does', () => {
  expect(keyCommandOf({ key: 'M', metaKey: true, ctrlKey: false, shiftKey: true, altKey: false }, { platform: 'MacIntel' })).toBe('modelPicker.toggle');
  expect(keyCommandOf({ key: 'e', metaKey: false, ctrlKey: true, shiftKey: true, altKey: false }, { platform: 'Win32' })).toBe('composer.effort');
  expect(keyCommandOf({ key: 'a', metaKey: false, ctrlKey: true, shiftKey: true, altKey: false }, { platform: 'MacIntel' })).toBeNull();
  expect(keyCommandOf({ key: 'a', metaKey: true, ctrlKey: false, shiftKey: false, altKey: false }, { platform: 'MacIntel' })).toBeNull();
});

