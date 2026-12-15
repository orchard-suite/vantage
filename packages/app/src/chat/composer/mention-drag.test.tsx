// upstream: t3code apps/web/src/components/chat/composerMentionDrag.test.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
import { withDom } from '../../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { cleanup } from '@testing-library/react';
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

