/**
 * What the reader's own builder does this minute, under the line that says
 * it is at work (VAN-5106): the step it is on, and for how long. Read from
 * the builder's own conversation as it goes. Until that is read, and where
 * it is not the reader's to open, the card's own words stand.
 */
import { useConversation } from '../state/store.ts';
import { tickTextContent } from '../lib/tick-text.ts';
import { nowOf, soFar } from '../work-log/step-words.ts';

export function BuilderNow({ chat, otherwise }: { readonly chat: string; readonly otherwise: string | undefined }) {
  const held = useConversation(chat);
  const now = held && held.stream !== 'closed' && held.conversation.seq > 0 ? nowOf(held.conversation) : undefined;
  if (!now) return otherwise ? <p className="nw-say2">{otherwise}</p> : null;
  const { text, since } = now;
  return (
    <p className="nw-say2">
      {`Now: ${text}`}
      {since ? <span ref={tickTextContent((at) => soFar(since, at), true)} /> : null}.
    </p>
  );
}
