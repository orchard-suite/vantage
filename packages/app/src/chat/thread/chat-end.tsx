/**
 * The last line of a chat opened on an item, or of a settled one (VAN-5087).
 * While its step is not over and nothing runs, it says what the step waits
 * for, with the one act that goes on with it: the question to answer, a
 * word that has Sprout go on, or the item where only the person's yes is
 * left. Once settled it says so, with Un-settle, and when it goes away.
 */
import { useContext } from 'react';
import { useConversationList, useListActions } from '../list/use-list.ts';
import { useListClock } from '../list/use-list-clock.ts';
import { chatEnd } from '../list/mark.ts';
import { OpenThingCtx } from '../timeline/made-row.tsx';
import { Button } from '../ui/button.tsx';
import { FinishedIcon, PausedIcon } from '../ui/icons.tsx';
import { useAgentName } from '../state/agent-name.ts';

export interface ChatEndProps {
  readonly conversationId: string | null;
  /** Nothing runs, and nothing is on its way to Sprout. */
  readonly quiet: boolean;
  /** The chat's own element: the question cards stand in it. */
  readonly root: HTMLElement | null;
  readonly focusBox: () => void;
  /** Sends words as the person's next message. */
  readonly onSay: (words: string) => void;
}

/** Brings the last question card in the chat into view, with the keys on it; answers whether there is one. */
function toCard(root: HTMLElement | null): boolean {
  const card = [...(root?.querySelectorAll<HTMLElement>('[data-row="turn-asks"]') ?? [])].at(-1);
  if (!card) return false;
  card.scrollIntoView({ block: 'center' });
  card.querySelector<HTMLElement>('button,input,textarea,[contenteditable=true]')?.focus({ preventScroll: true });
  return true;
}

const ACT = 'ms-auto h-6 shrink-0 self-start px-2.75 text-s sm:h-6';

export function ChatEndLine({ conversationId, quiet, root, focusBox, onSay }: ChatEndProps) {
  const agent = useAgentName();
  const { conversations } = useConversationList(false);
  const now = useListClock(conversations);
  const actions = useListActions();
  const openThing = useContext(OpenThingCtx);
  const c = quiet ? conversations.find((x) => x.id === conversationId && x.side !== true) : undefined;
  const end = c ? chatEnd(c, now, agent) : null;
  if (!c || !end) return null;
  const line = 'mx-auto mt-1 flex w-full max-w-(--chat-content-max-width) items-start gap-2.5 pb-3 text-muted text-s leading-4.5';
  if (end.kind === 'settled')
    return (
      <div className={line} role="status" data-chat-end="settled">
        <FinishedIcon className="mt-px size-4 shrink-0" />
        <span>
          {end.head} ·{' '}
          <button type="button" className="cursor-pointer border-0 bg-transparent p-0 font-sans font-semibold text-ink text-s hover:underline" onClick={() => void actions.change([{ id: c.id, change: { settled: false } }])}>
            Un-settle
          </button>
          {end.line ? <span className="block">{end.line}</span> : null}
        </span>
      </div>
    );
  const act = end.act;
  const href = c.mark!.href;
  return (
    <div className={line} role="status" data-chat-end="open">
      <PausedIcon className="mt-px size-4 shrink-0" />
      <span className="min-w-0">
        <b className="block font-semibold text-ink">{end.head}</b>
        {end.line}
      </span>
      {act.does === 'open' ? (
        <Button size="xs-pill" variant="outline" className={ACT} onClick={() => openThing(href)}>
          Open item
        </Button>
      ) : act.does === 'answer' ? (
        <Button size="xs-pill" variant="outline" className={ACT} onClick={() => (toCard(root) ? undefined : c.state === 'waiting' ? focusBox() : openThing(href))}>
          Answer
        </Button>
      ) : (
        <Button size="xs-pill" variant="outline" className={ACT} onClick={() => onSay(act.says)}>
          Continue
        </Button>
      )}
    </div>
  );
}
