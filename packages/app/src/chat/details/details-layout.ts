// upstream: t3code thread.details@7d506d4d63e9dedb4fa6feee44b38ed2ed41436b
/**
 * Where the details card goes, from T3's details card layout and chat
 * canvas: inline at the canvas's top right when the chat keeps its least
 * width beside it, with the chat's lane moved clear of it; otherwise a
 * popover from the header's toggle. A card too short for what it holds
 * drops to a compact form, then to the essentials.
 */

export const THREAD_DETAILS_CARD_GAP = 12;
export const DETAILS_CARD_CLEARANCE = 32;
export const THREAD_DETAILS_CARD_WIDTH = 280;
/** The chat lane's padding on each side, at the widths where the card can sit inline. */
export const CHAT_LANE_PADDING = 48;
export const CHAT_MIN_WIDTH = 640;
/** The lane's widest: the timeline's own width with its padding. */
export const CHAT_MAX_WIDTH = 736 + CHAT_LANE_PADDING * 2;
const MIN_CARD_HEIGHT = 160;

export type ThreadDetailsDensity = 'full' | 'compact' | 'essential';

export function resolveThreadDetailsCardDensity(height: number, content: { readonly full: number; readonly compact: number }): ThreadDetailsDensity {
  if (content.full === 0 || content.full <= height) return 'full';
  if (content.compact === 0 || content.compact <= height) return 'compact';
  return 'essential';
}

export interface ThreadDetailsCardPlacement {
  readonly x: number;
  readonly right: number;
  readonly width: number;
  readonly y: number;
  readonly height: number;
}

export function resolveThreadDetailsCardLayout({ container, width = THREAD_DETAILS_CARD_WIDTH, padding = CHAT_LANE_PADDING, minChatWidth = CHAT_MIN_WIDTH, topInset = 0 }: { readonly container: { readonly width: number; readonly height: number }; readonly width?: number; readonly padding?: number; readonly minChatWidth?: number; readonly topInset?: number }): ThreadDetailsCardPlacement | null {
  const gap = THREAD_DETAILS_CARD_GAP;
  const x = container.width - width - gap;
  if (container.width - width - gap - DETAILS_CARD_CLEARANCE - padding < minChatWidth) return null;
  const y = gap + topInset;
  const height = container.height - y - gap;
  if (height < MIN_CARD_HEIGHT) return null;
  return { x, right: gap, width, y, height };
}

/**
 * How much the chat lane gives up at its end to clear an inline card: the
 * lane stays centered on the canvas while it fits beside the card, and
 * moves toward the start only as far as it must.
 */
export function chatLaneEndInset({ containerWidth, card, padding = CHAT_LANE_PADDING, maxChatWidth = CHAT_MAX_WIDTH - CHAT_LANE_PADDING * 2 }: { readonly containerWidth: number; readonly card: ThreadDetailsCardPlacement | null; readonly padding?: number; readonly maxChatWidth?: number }): number {
  if (card === null) return 0;
  const centeredWidth = Math.max(0, Math.min(maxChatWidth, containerWidth - padding * 2));
  const laneRight = card.x - DETAILS_CARD_CLEARANCE;
  const width = Math.max(0, Math.min(centeredWidth, laneRight - padding));
  const left = Math.max(padding, Math.min((containerWidth - width) / 2, laneRight - width));
  return Math.max(0, containerWidth - left * 2 - width);
}
