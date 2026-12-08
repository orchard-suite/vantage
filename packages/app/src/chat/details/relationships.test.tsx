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
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { rightPanelStore } from '../panel/panel-store.ts';
import type { Task } from '../state/conversation.ts';
import { page } from '../testing/page.ts';
import { summary } from '../thread/chat-view.testing.tsx';
import { relationStatusLabel, resolveThreadLineageWindow, threadRelationships, ThreadRelationshipsPanel, THREAD_LINEAGE_INITIAL_COUNT } from './relationships.tsx';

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

  it('shows six and then twelve more at a time', () => {
    const rows = Array.from({ length: 20 }, (_, i) => i);
    expect(resolveThreadLineageWindow(rows, THREAD_LINEAGE_INITIAL_COUNT)).toEqual({ visibleRows: rows.slice(0, 6), hiddenCount: 14 });
    expect(resolveThreadLineageWindow(rows, 18).hiddenCount).toBe(2);
  });
});

describe('the relationships panel', () => {
  const draw = (tasks: readonly Task[] = [], opened: string[] = []) =>
    render(<ThreadRelationshipsPanel conversationId="c1" list={LIST} tasks={tasks} showLineage showSideChats onOpen={(s) => opened.push(s.id)} />);

  it('folds finished agents under Previous agents until asked for them', async () => {
    draw([task('a2', 'Check the dock', 'completed')]);
    expect(page().queryByText('Check the dock')).toBeNull();
    await act(async () => void fireEvent.click(page().getByRole('button', { name: /Previous agents/ })));
    expect(page().getByText('Check the dock')).not.toBeNull();
  });

  it('opens a side chat beside the conversation, and in its place with the modifier', async () => {
    const opened: string[] = [];
    draw([], opened);
    const side = page().getByRole('button', { name: /Why the dock/ });
    await act(async () => void fireEvent.click(side));
    expect(rightPanelStore.getState().c1).toMatchObject({ open: true, activeSurfaceId: 'thread:s1' });
    expect(opened).toEqual([]);
    await act(async () => void fireEvent.click(side, { metaKey: true }));
    expect(opened).toEqual(['s1']);
    expect(rightPanelStore.getState().c1?.surfaces).toHaveLength(1);
  });

  it("opens the parent and a fork in the conversation's place", async () => {
    const opened: string[] = [];
    draw([], opened);
    await act(async () => void fireEvent.click(page().getByRole('button', { name: /Harbor plan/ })));
    await act(async () => void fireEvent.click(page().getByRole('button', { name: /Till receipts/ })));
    expect(opened).toEqual(['c0', 'f1']);
  });

  it('hides a section the person turned off, and shows nothing for a conversation with no relations', () => {
    const { unmount } = render(<ThreadRelationshipsPanel conversationId="c1" list={LIST} tasks={[]} showLineage={false} showSideChats onOpen={() => undefined} />);
    expect(page().queryByRole('region', { name: 'Lineage' })).toBeNull();
    expect(page().getByRole('region', { name: 'Side chats' })).not.toBeNull();
    unmount();
    const { container } = render(<ThreadRelationshipsPanel conversationId="x9" list={LIST} tasks={[]} showLineage showSideChats onOpen={() => undefined} />);
    expect(container.innerHTML).toBe('');
  });
});
