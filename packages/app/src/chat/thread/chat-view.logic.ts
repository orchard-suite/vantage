// upstream: t3code thread.view@67bcb9f534a8b47e70216b15a085c615296f94b3
/**
 * The chat page's rules, apart from its drawing: when it shows the new chat,
 * which sends the conversation does not show yet, and whether the reader is
 * at the end of the conversation.
 */
import type { Conversation } from '../state/conversation.ts';

/**
 * Whether the page shows the new chat: the heading over a message box in
 * the middle of the page. A send asks for the box to dock at once, before
 * the hub has answered.
 */
export function resolveNewChatState(input: { readonly isNewChat: boolean; readonly hasTimelineEntries: boolean; readonly isWorking: boolean; readonly dockRequested: boolean }): boolean {
  return input.isNewChat && !input.hasTimelineEntries && !input.isWorking && !input.dockRequested;
}

/** A message the person sent that the hub has not shown in the conversation yet. */
export interface PendingSend {
  /** Its own key on this page. */
  readonly key: string;
  readonly text: string;
  /** The conversation it was sent on; none while the hub is still starting one. */
  readonly conversation: string | null;
  /** Every message the conversation held when this was sent. */
  readonly known: ReadonlySet<string>;
  /** The id the hub gave it, once the hub answered. */
  readonly id?: string;
}

/** The ids of every message a conversation holds: those sent and those that wait. */
export function messageIds(conversation: Conversation | undefined): Set<string> {
  const ids = new Set<string>();
  if (!conversation) return ids;
  for (const e of conversation.entries) if (e.kind === 'message') ids.add(e.id);
  for (const q of conversation.queue) ids.add(q.id);
  return ids;
}

/**
 * The sends on this conversation that it does not show yet. One the hub has
 * answered is shown once its id is there. One the hub has not answered is
 * shown once a message with its words arrives that was not there before.
 */
export function unsettledSends(pending: readonly PendingSend[], conversationId: string | null, conversation: Conversation | undefined): readonly PendingSend[] {
  const mine = pending.filter((p) => p.conversation === conversationId);
  if (!mine.length || !conversation) return mine;
  const arrived = new Map<string, string>();
  for (const e of conversation.entries) if (e.kind === 'message') arrived.set(e.id, e.text);
  for (const q of conversation.queue) arrived.set(q.id, q.text);
  const taken = new Set<string>();
  return mine.filter((p) => {
    if (p.id !== undefined) return !arrived.has(p.id);
    for (const [id, text] of arrived) {
      if (p.known.has(id) || taken.has(id) || text !== p.text) continue;
      taken.add(id);
      return false;
    }
    return true;
  });
}

/** How close to the end still counts as at the end, in pixels. */
const END_SLACK = 24;

/** Whether a scrolled box shows its end. */
export function isAtEnd(box: { readonly scrollTop: number; readonly scrollHeight: number; readonly clientHeight: number }): boolean {
  return box.scrollHeight - box.scrollTop - box.clientHeight <= END_SLACK;
}
