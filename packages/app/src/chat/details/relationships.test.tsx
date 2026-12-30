// upstream: t3code thread.linked@7d506d4d63e9dedb4fa6feee44b38ed2ed41436b
/**
 * The lineage and side chats, as T3's relationships panel shows them: the
 * parent and the forks, the agents running and the ones that finished
 * folded away, side chats in their own section, long groups in pages, and
 * a side chat that opens beside the chat, or in its place with the
 * modifier.
 */
import { withDom } from '../../testing/dom.ts';
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { cleanup } from '@testing-library/react';
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import type { ChatBuilder } from '../../../../hub/src/sprout/mark-shape.ts';
import { rightPanelStore } from '../panel/panel-store.ts';
import type { Task } from '../state/conversation.ts';
import { page } from '../testing/page.ts';
import { summary } from '../thread/chat-view.testing.tsx';
import { relationStatusLabel, threadRelationships } from './relationships.tsx';

withDom();
beforeEach(() => rightPanelStore.closeAllSurfaces('c1'));
afterEach(cleanup);

const conv = (id: string, title: string, over: Partial<ConversationSummary> = {}): ConversationSummary => ({ ...summary({ id, title }), ...over });
const task = (id: string, description: string, ended?: NonNullable<Task['ended']>['status']): Task => ({ id, description, background: false, startedAt: '2026-01-05T09:00:00.000Z', ...(ended ? { ended: { at: '2026-01-05T09:05:00.000Z', status: ended, summary: '' } } : {}) });

const LIST = [conv('c1', 'Shop opening hours', { forkedFrom: 'c0' }), conv('c0', 'Harbor plan'), conv('f1', 'Till receipts', { forkedFrom: 'c1', state: 'working' }), conv('s1', 'Why the dock', { forkedFrom: 'c1', side: true }), conv('x1', 'Lantern repair', { forkedFrom: 'c0' })];

describe('the relations of a conversation', () => {
  it('are its parent and forks, its running agents, its finished ones, and its side chats', () => {
    const r = threadRelationships('c1', LIST, [task('a1', 'Count the till'), task('a2', 'Check the dock', 'failed')]);
    expect(r.related.map((x) => `${x.kind} ${x.title}`)).toEqual(['parent Harbor plan', 'fork Till receipts']);
    expect(r.active.map((x) => x.title)).toEqual(['Count the till']);
    expect(r.previous.map((x) => x.title)).toEqual(['Check the dock']);
    expect(r.sideChats.map((x) => x.title)).toEqual(['Why the dock']);
    expect(r.related.map(relationStatusLabel)).toEqual([null, 'Running']);
    expect(r.previous.map(relationStatusLabel)).toEqual(['Failed']);
  });

  it('hold each builder its cards started: one at work or that asks first, a finished one among the previous agents by when it ended', () => {
    const b = (key: string, stand: ChatBuilder['stand'], at: string, more: Partial<ChatBuilder> = {}): ChatBuilder => ({ key, title: key, href: `/w/shop/work/${key}`, stand, at, ...more });
    const r = threadRelationships('c1', LIST, [task('a1', 'Count the till', 'completed')], [b('SW-1', 'done', '2026-01-05T09:01:00.000Z', { worked: 41 * 60_000 }), b('SW-2', 'aside', '2026-01-05T09:09:00.000Z'), b('SW-3', 'answer', '2026-01-05T08:00:00.000Z'), b('SW-4', 'working', '2026-01-05T08:00:00.000Z')]);
    expect(r.active.map((x) => [x.title, relationStatusLabel(x)])).toEqual([['SW-4', 'Working'], ['SW-3', 'Answer']]);
    expect(r.previous.map((x) => [x.title, relationStatusLabel(x)])).toEqual([['SW-2', 'Set aside'], ['Count the till', 'Done'], ['SW-1', 'Done · 41m']]);
  });

  it('follow no link of an agent but to T3 Code or the web', () => {
    const links = ['t3code://threads/env/thread-1', 'https://shop.example/chat/1', 'javascript:alert(1)', 'file:///etc/hosts'];
    const r = threadRelationships('c1', LIST, links.map((link, i) => ({ ...task(`a${i}`, 'Count the till'), link })));
    expect(r.active.map((x) => (x.kind === 'agent' ? x.link : ''))).toEqual([links[0], links[1], undefined, undefined]);
  });

});

