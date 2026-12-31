/**
 * The reader's own builder at work, on its item's card (VAN-5085): the step
 * it is on, how long it has worked, its steps so far, and how long ago the
 * last one was. Read from the builder's own conversation as it goes, so
 * nothing here moves unless the builder does, but the clocks.
 */
import type { Conversation } from '../state/conversation.ts';
import { useConversation } from '../state/store.ts';
import { tickTextContent } from '../lib/tick-text.ts';
import { agoText, clockText, READY, stepNow, stepsOf, workedMs } from '../work-log/step-words.ts';
import { Icon } from '../../kit/icon.tsx';

export function BuilderLive({ chat }: { readonly chat: string }) {
  const held = useConversation(chat);
  // Its conversation is not the reader's to open, or is gone: the card's own words stand alone.
  if (!held || held.stream === 'closed') return null;
  return <Strip c={held.conversation} />;
}

function Strip({ c }: { readonly c: Conversation }) {
  const { count, last } = stepsOf(c);
  const read = c.seq > 0;
  return (
    <div className="nw-live" role="group" aria-label="What the builder does now">
      <span className="nw-bot">
        <Icon name="bee" size={18} />
      </span>
      <b>{read ? stepNow(c) : READY}</b>
      {read && c.turns.length ? <span className="nw-clk" title="How long it has worked" ref={tickTextContent((now) => clockText(workedMs(c.turns, now)), c.turns.some((t) => !t.ended))} /> : null}
      <small>
        {count ? `${count} ${count === 1 ? 'step' : 'steps'} so far` : 'Its first step shows here'}
        {last ? (
          <>
            {' · last one '}
            <span ref={tickTextContent((now) => agoText(last, now), true)} />
          </>
        ) : null}
      </small>
    </div>
  );
}
