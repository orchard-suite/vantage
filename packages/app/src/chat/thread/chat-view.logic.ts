// upstream: t3code thread.view@7d506d4d63e9dedb4fa6feee44b38ed2ed41436b
/**
 * The chat page's rules, apart from its drawing: when it shows the new chat,
 * which sends the conversation does not show yet, and whether the reader is
 * at the end of the conversation.
 */
import type { ShownFile } from '../composer/attachment-strip.tsx';
import type { Conversation } from '../state/conversation.ts';
import type { GoPoints } from '../../../../hub/src/go/acts.ts';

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
  /** Sent while Sprout answered: it joins the queue, and the queue shows it. */
  readonly queued?: boolean;
  /** What a door outside the hub handed in with it. */
  readonly points?: GoPoints;
  /** The files sent with it, shown from this page until the hub has them. */
  readonly files?: readonly ShownFile[];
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
