// upstream: t3code apps/web/src/components/chat/composerMentionDrag.test.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
import { withDom } from '../../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { Conversation } from '../state/conversation.ts';
import { promptValue } from '../testing/prompt-box.ts';
import { ChatComposer } from './chat-composer.tsx';
import { createDraftStore } from './draft-store.ts';
import { COMPOSER_MENTION_DRAG_TYPE, composerMentionFromHref, makeComposerMentionDragHandlers, type ComposerMentionDropHost } from './mention-drag.ts';

withDom();
afterEach(cleanup);

const makeDragEvent = (options?: { mention?: string; types?: ReadonlyArray<string>; format?: string }) => {
  const mention = options?.mention ?? '@SHOP-12';
  const format = options?.format ?? COMPOSER_MENTION_DRAG_TYPE;
  const calls: Array<string> = [];
  const event = {
    dataTransfer: {
      types: options?.types ?? [format, 'text/plain'],
      getData: (requested: string) => (requested === format ? mention : ''),
      dropEffect: 'none',
    },
    nativeEvent: { stopPropagation: () => void calls.push('nativeStopPropagation') },
    preventDefault: () => void calls.push('preventDefault'),
    stopPropagation: () => void calls.push('stopPropagation'),
  };
  return { event, calls };
};

const makeHost = (insertResult = true) => {
  const log: Array<string> = [];
  const host: ComposerMentionDropHost = {
    insertMentionAtEnd: (text) => {
      log.push(`insert:${text}`);
      return insertResult;
    },
    setDragActive: (active) => void log.push(`active:${active}`),
    onInsertRejected: () => void log.push('rejected'),
  };
  return { host, log };
};

describe('makeComposerMentionDragHandlers', () => {
  test('leaves drags without the mention payload alone', () => {
    const { host, log } = makeHost();
    const handlers = makeComposerMentionDragHandlers(host);
    const { event, calls } = makeDragEvent({ types: ['Files'] });
    handlers.onDragEnter(event);
    handlers.onDragOver(event);
    handlers.onDrop(event);
    expect(calls).toEqual([]);
    expect(log).toEqual([]);
  });

  test('claims a mention drag, keeps it from the editor, and inserts the mention with a space after it', () => {
    const { host, log } = makeHost();
    const handlers = makeComposerMentionDragHandlers(host);
    const { event, calls } = makeDragEvent();
    handlers.onDragOver(event);
    expect(event.dataTransfer.dropEffect).toBe('copy');
    handlers.onDrop(event);
    expect(calls).toEqual(['preventDefault', 'stopPropagation', 'nativeStopPropagation', 'preventDefault', 'stopPropagation', 'nativeStopPropagation']);
    expect(log).toEqual(['active:true', 'active:false', 'insert:@SHOP-12 ']);
  });

  test('says so when the box refuses the mention', () => {
    const { host, log } = makeHost(false);
    makeComposerMentionDragHandlers(host).onDrop(makeDragEvent().event);
    expect(log).toEqual(['active:false', 'insert:@SHOP-12 ', 'rejected']);
  });
});

describe('composerMentionFromHref', () => {
  test('mentions an item, a record, a document, and a space by their links', () => {
    expect(composerMentionFromHref('/w/harbor/work/SHOP-12')).toBe('@SHOP-12');
    expect(composerMentionFromHref('/w/harbor/decisions/SHOP-2001')).toBe('@SHOP-2001');
    expect(composerMentionFromHref('/w/harbor/shop-floor?tab=pages')).toBe('@harbor/shop-floor');
    expect(composerMentionFromHref('/w/harbor')).toBe('@harbor');
    expect(composerMentionFromHref('/w/harbor/Shop%20floor')).toBe('@"harbor/Shop floor"');
  });

  test('mentions nothing for any other page or another site', () => {
    expect(composerMentionFromHref('/admin/people/1')).toBeNull();
    expect(composerMentionFromHref('/w/harbor/shop-floor/pages/intro.md')).toBeNull();
    expect(composerMentionFromHref('https://example.com/w/harbor')).toBeNull();
  });
});

describe('a mention dropped on the box', () => {
  const conversation: Conversation = { seq: 1, title: '', state: 'done', model: 'harbor-large', mode: 'default', entries: [], turns: [], queue: [], todos: [], tasks: [] };

  test('lands at the end of the draft as a mention', async () => {
    const view = render(<ChatComposer draftKey="c1" conversation={conversation} configured roomy={false} mode="default" onMode={() => undefined} onSend={() => true} onStop={() => undefined} onForceStop={async () => undefined} drafts={createDraftStore()} editingQueued={false} onSteerQueued={() => false} onEditLatestQueued={() => false} />);
    const surface = view.container.querySelector<HTMLElement>('[data-chat-composer-surface]');
    if (!surface) throw new Error('no surface');
    const dataTransfer = { types: [COMPOSER_MENTION_DRAG_TYPE], getData: (format: string) => (format === COMPOSER_MENTION_DRAG_TYPE ? '@SHOP-12' : ''), dropEffect: 'none' };
    await act(async () => {
      fireEvent.dragEnter(surface, { dataTransfer });
    });
    expect(surface.hasAttribute('data-mention-drop')).toBe(true);
    await act(async () => {
      fireEvent.drop(surface, { dataTransfer });
    });
    expect(surface.hasAttribute('data-mention-drop')).toBe(false);
    expect(promptValue()).toBe('@SHOP-12 ');
    expect(view.container.querySelector('[data-composer-mention-chip]')?.textContent).toBe('@SHOP-12');
  });
});
