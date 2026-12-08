// upstream: t3code apps/web/src/components/chat/composerTypingGuard.test.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
import { describe, expect, test } from 'bun:test';
import { createComposerTypingGuardState, updateComposerTypingGuard } from './typing-guard.ts';

function typing() {
  return updateComposerTypingGuard(updateComposerTypingGuard(createComposerTypingGuardState(), { type: 'focus' }), { type: 'type', now: 1000 });
}

describe('composer typing guard', () => {
  test.each(['idle'] as const)('releases on %s and never re-holds the request', (type) => {
    let state = updateComposerTypingGuard(typing(), {
      type: 'requests',
      requestIds: ['question'],
      now: 1200,
    });
    state = updateComposerTypingGuard(state, { type });
    expect([...state.held]).toEqual([]);
    const released = state.held;
    state = updateComposerTypingGuard(state, { type });
    expect(state.held).toBe(released);
    state = updateComposerTypingGuard(state, { type: 'focus' });
    state = updateComposerTypingGuard(state, { type: 'type', now: 2000 });
    state = updateComposerTypingGuard(state, { type: 'requests', requestIds: [], now: 2100 });
    state = updateComposerTypingGuard(state, {
      type: 'requests',
      requestIds: ['question', 'new-question'],
      now: 2200,
    });
    expect([...state.held]).toEqual(['new-question']);
  });
});
