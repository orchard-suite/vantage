import { withDom } from '../../testing/dom.ts';
import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { SPROUT_API, type SproutModels } from '../../../../hub/src/sprout/contract.ts';
import type { PaletteAnswer } from '../../../../hub/src/palette/search.ts';
import type { Conversation } from '../state/conversation.ts';
import { page, settle } from '../testing/page.ts';
import { promptBox, promptValue, typeInto } from '../testing/prompt-box.ts';
import { wire, withWire } from '../../testing/wire.ts';
import { ChatComposer } from './chat-composer.tsx';
import { type AttachmentStore } from './attachment-store.ts';
import { createDraftStore } from './draft-store.ts';
import { mentionAddress, mentionSource } from './menu-items.ts';

withDom();
withWire();
// The test browser lays nothing out, and the menu floats only over a box it can measure. The spy sits where the method lives, so its restore leaves no copy on a prototype below it to hide another file's stub.
let measured: { mockRestore(): void } | undefined;
beforeEach(() => {
  measured = spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 600, 360, 80));
});
afterEach(async () => {
  measured?.mockRestore();
  cleanup();
  await settle();
});

const conversation: Conversation = { seq: 1, title: '', state: 'done', model: 'harbor-large', mode: 'default', entries: [], turns: [], queue: [], todos: [], tasks: [] };
const MODELS: SproutModels = { models: [{ value: 'harbor-large', name: 'Harbor Large', description: 'The most able', efforts: [] }], default: 'harbor-large', reach: { state: 'ready', checkedAt: '2026-01-05T09:00:00.000Z' } };
const ANSWER: PaletteAnswer = { q: 'shop', spaces: [], items: [{ key: 'SHOP-12', title: 'Paint the shop', href: '/w/harbor/items/SHOP-12', where: 'Harbor', mark: { ring: 'in-progress' } }], records: [], docs: [{ title: 'Shop floor', href: '/w/harbor/shop-floor', where: 'Harbor', mark: { icon: 'diagram' } }], people: [] };

function mount(over: { fresh?: boolean; files?: AttachmentStore; side?: string | null } = {}) {
  const seen = { fresh: 0, sends: [] as string[] };
  render(
    <ChatComposer
      draftKey="c1"
      conversation={conversation}
      configured
      roomy={false}
      mode="default"
      onMode={() => undefined}
      modelPicker={{ models: MODELS, model: '', effort: undefined, onModel: () => undefined, onEffort: () => undefined }}
      onSend={(text) => void seen.sends.push(text)}
      onStop={() => undefined}
      onForceStop={async () => undefined}
      drafts={createDraftStore()}
      onFreshSession={over.fresh ? () => void seen.fresh++ : undefined}
      {...(over.side !== undefined ? { sideChatDisabledReason: over.side } : {})}
      {...(over.files ? { files: over.files } : {})}
    />,
  );
  return seen;
}

const key = (k: string): boolean => fireEvent.keyDown(promptBox(), { key: k });
const options = (): string[] => page().queryAllByRole('option').map((o) => o.textContent ?? '');
const menuOpens = (): Promise<void> => act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
});

test('typing narrows the list, and Enter on /clear arms a fresh session and empties the word', async () => {
  const seen = mount({ fresh: true });
  await typeInto('/cl');
  await menuOpens();
  expect(options()).toHaveLength(1);
  key('Enter');
  expect(seen.fresh).toBe(1);
  expect(seen.sends).toEqual([]);
  expect(promptValue()).toBe('');
});

for (const modifier of ['ctrlKey', 'metaKey'] as const) {
  test(`a ${modifier} Enter sends the draft instead of picking the highlighted command`, async () => {
    const seen = mount({ fresh: true });
    await typeInto('/cl');
    await menuOpens();
    expect(options()).toHaveLength(1);
    fireEvent.keyDown(promptBox(), { key: 'Enter', [modifier]: true });
    await settle();
    expect(seen.fresh).toBe(0);
    expect(seen.sends).toEqual(['/cl']);
  });
}

test('an @ word searches the hub, and Enter writes the mention into the draft with a space after it', async () => {
  const sent = wire((url) => (url === SPROUT_API ? { conversations: [] } : ANSWER));
  mount();
  await typeInto('Look at @shop');
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 200));
  });
  expect(sent.map((s) => s.url)).toEqual(['/api/v1/palette?q=shop', SPROUT_API]);
  expect(options()).toHaveLength(2);
  key('Enter');
  expect(promptValue()).toBe('Look at @SHOP-12 ');
});

test('a mention names an item or a record by key, a document by its space and name, and quotes one with a space', () => {
  expect(mentionAddress({ key: 'SHOP-12', href: '/w/harbor/items/SHOP-12' })).toBe('SHOP-12');
  expect(mentionAddress({ href: '/w/harbor/shop-floor' })).toBe('harbor/shop-floor');
  expect(mentionAddress({ href: '/w/harbor' })).toBe('harbor');
  expect(mentionAddress({ href: '/admin/people/1' })).toBeNull();
  expect(mentionSource('harbor/shop floor')).toBe('@"harbor/shop floor"');
});
