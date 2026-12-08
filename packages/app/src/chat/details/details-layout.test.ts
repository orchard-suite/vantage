// upstream: t3code thread.details@7d506d4d63e9dedb4fa6feee44b38ed2ed41436b
/**
 * Where the details card goes, as T3's card layout and chat canvas place
 * it: inline only where the chat keeps its least width beside it, with the
 * chat lane centered while it fits and moved only as far as it must.
 */
import { describe, expect, it } from 'bun:test';
import { chatLaneEndInset, CHAT_LANE_PADDING, DETAILS_CARD_CLEARANCE, resolveThreadDetailsCardDensity, resolveThreadDetailsCardLayout, THREAD_DETAILS_CARD_GAP, THREAD_DETAILS_CARD_WIDTH } from './details-layout.ts';

const narrowest = CHAT_LANE_PADDING + 640 + DETAILS_CARD_CLEARANCE + THREAD_DETAILS_CARD_WIDTH + THREAD_DETAILS_CARD_GAP;

describe('the details card layout', () => {
  it('sits inline at the top right only where the chat keeps its least width', () => {
    expect(resolveThreadDetailsCardLayout({ container: { width: narrowest - 1, height: 900 } })).toBeNull();
    expect(resolveThreadDetailsCardLayout({ container: { width: narrowest, height: 900 } })).toEqual({ x: narrowest - THREAD_DETAILS_CARD_WIDTH - THREAD_DETAILS_CARD_GAP, right: THREAD_DETAILS_CARD_GAP, width: THREAD_DETAILS_CARD_WIDTH, y: THREAD_DETAILS_CARD_GAP, height: 900 - THREAD_DETAILS_CARD_GAP * 2 });
  });

  it('is a popover in a canvas too short for it, and starts below the find bar', () => {
    expect(resolveThreadDetailsCardLayout({ container: { width: 1400, height: 180 } })).toBeNull();
    expect(resolveThreadDetailsCardLayout({ container: { width: 1400, height: 900 }, topInset: 40 })?.y).toBe(THREAD_DETAILS_CARD_GAP + 40);
  });

  it('drops to compact, then to the essentials, as the card gets shorter than what it holds', () => {
    expect(resolveThreadDetailsCardDensity(400, { full: 0, compact: 0 })).toBe('full');
    expect(resolveThreadDetailsCardDensity(400, { full: 500, compact: 0 })).toBe('compact');
    expect(resolveThreadDetailsCardDensity(400, { full: 500, compact: 300 })).toBe('compact');
    expect(resolveThreadDetailsCardDensity(200, { full: 500, compact: 300 })).toBe('essential');
  });

  it('keeps the chat lane centered while it fits beside the card, and moves it only as far as it must', () => {
    const wide = 1800;
    expect(chatLaneEndInset({ containerWidth: wide, card: resolveThreadDetailsCardLayout({ container: { width: wide, height: 900 } }) })).toBe(0);
    const card = resolveThreadDetailsCardLayout({ container: { width: 1200, height: 900 } })!;
    const inset = chatLaneEndInset({ containerWidth: 1200, card });
    // The lane's content ends clear of the card.
    const laneWidth = Math.min(736, 1200 - CHAT_LANE_PADDING * 2 - inset);
    const left = CHAT_LANE_PADDING + (1200 - CHAT_LANE_PADDING * 2 - inset - laneWidth) / 2;
    expect(left + laneWidth).toBeLessThanOrEqual(card.x - DETAILS_CARD_CLEARANCE);
    expect(left).toBeGreaterThanOrEqual(CHAT_LANE_PADDING);
    expect(chatLaneEndInset({ containerWidth: 1200, card: null })).toBe(0);
  });
});
