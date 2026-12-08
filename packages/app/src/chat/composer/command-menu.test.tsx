import { withDom } from '../../testing/dom.ts';
import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { SPROUT_API, type ConversationSummary, type SproutModels } from '../../../../hub/src/sprout/contract.ts';
import type { PaletteAnswer } from '../../../../hub/src/palette/search.ts';
import type { Conversation } from '../state/conversation.ts';
import { page, settle } from '../testing/page.ts';
import { promptBox, promptValue, typeInto } from '../testing/prompt-box.ts';
import { wire, withWire } from '../../testing/wire.ts';
import { ChatComposer } from './chat-composer.tsx';
import { createAttachmentStore, type AttachmentStore } from './attachment-store.ts';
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

test('a / word at the start lists Sprout commands, and the box names the list for a screen reader', async () => {
  mount({ fresh: true });
  await typeInto('/');
  await menuOpens();
  expect(options().map((o) => o.match(/^\/[a-z]+/)?.[0])).toEqual(['/model', '/side', '/btw', '/clear']);
  expect(promptBox().getAttribute('aria-expanded')).toBe('true');
  expect(promptBox().getAttribute('aria-controls')).toBe(page().getByRole('listbox').id);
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

for (const modifier of ['ctrlKey', 'altKey', 'metaKey'] as const) {
  test(`an Arrow key with ${modifier} held leaves the highlight where it was`, async () => {
    mount({ fresh: true });
    await typeInto('/');
    await menuOpens();
    fireEvent.keyDown(promptBox(), { key: 'ArrowDown', [modifier]: true });
    expect(page().getAllByRole('option')[0]?.getAttribute('aria-selected')).toBe('true');
  });
}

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

test('/clear is offered only where there is a session to clear, and a command later in the message offers only /model', async () => {
  mount();
  await typeInto('Draw the shop /');
  await menuOpens();
  expect(options()).toHaveLength(1);
  expect(options()[0]).toContain('/model');
});

test('/side says why a side chat cannot start yet, and picking it leaves the draft as it was', async () => {
  mount();
  await typeInto('/side');
  await menuOpens();
  expect(options()[0]).toContain('Side chats start after the first message.');
  key('Enter');
  expect(promptValue()).toBe('/side');
});

test('/side, where a side chat can start, puts the command in the box for its question', async () => {
  mount({ side: null });
  await typeInto('/sid');
  await menuOpens();
  expect(options()[0]).toContain('Ask a side question in a new side chat');
  key('Enter');
  expect(promptValue()).toBe('/side ');
});

test('Escape closes the menu until the word changes, and Arrow keys move the highlight', async () => {
  mount({ fresh: true });
  await typeInto('/');
  await menuOpens();
  key('ArrowDown');
  expect(page().getAllByRole('option')[1]?.getAttribute('aria-selected')).toBe('true');
  key('Escape');
  await menuOpens();
  expect(page().queryByRole('listbox')).toBeNull();
});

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

const summary = (id: string, title: string): ConversationSummary => ({ id, title, state: 'done', model: 'harbor-large', mode: 'default', createdAt: '2026-01-05T09:00:00.000Z', updatedAt: '2026-01-05T09:00:00.000Z', seq: 4 });

test("an @ word offers the person's own conversations by title, never the one the box is in, and picking one adds its transcript as a file", async () => {
  const files = createAttachmentStore();
  const sent = wire((url) => (url === SPROUT_API ? { conversations: [summary('c1', 'Shop here'), summary('c2', 'Shop prices'), summary('c3', 'Garden')] } : url.endsWith('/transcript') ? '# Shop prices' : { ...ANSWER, items: [], docs: [] }));
  mount({ files });
  await typeInto('Compare @shop');
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 200));
  });
  expect(options()).toEqual(['Shop pricesConversation, added as its transcript']);
  await act(async () => {
    key('Enter');
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
  expect(promptValue()).toBe('Compare ');
  expect(sent.at(-1)?.url).toBe(`${SPROUT_API}/c2/transcript`);
  expect(files.files('c1').map((f) => [f.file.name.replace(/-[0-9a-f]{16}\.md$/, '.md'), f.file.type])).toEqual([['Shop prices.md', 'text/markdown']]);
});

test('a mention names an item or a record by key, a document by its space and name, and quotes one with a space', () => {
  expect(mentionAddress({ key: 'SHOP-12', href: '/w/harbor/items/SHOP-12' })).toBe('SHOP-12');
  expect(mentionAddress({ href: '/w/harbor/shop-floor' })).toBe('harbor/shop-floor');
  expect(mentionAddress({ href: '/w/harbor' })).toBe('harbor');
  expect(mentionAddress({ href: '/admin/people/1' })).toBeNull();
  expect(mentionSource('harbor/shop floor')).toBe('@"harbor/shop floor"');
});
