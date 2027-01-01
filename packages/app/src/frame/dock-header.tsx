/**
 * The dock's header. Its title opens the menu of the person's conversations
 * (conversation-menu.tsx). In any other chat a briefcase stays in the
 * header, so the chief of staff is one press away with the menu shut: a
 * count on it is what waits on the person, a dot is news they have not seen.
 * The pen starts a new conversation at once, in the space of the page beside
 * it, else the open chat's, else none. A conversation on no item says its
 * space under its title.
 */
import { useRef, useState } from 'react';
import type { ChiefNews } from '../../../hub/src/sprout/chief-news-shape.ts';
import type { ConversationSummary } from '../../../hub/src/sprout/contract.ts';
import { CHIEF, rowTitle } from '../chat/list/mark.ts';
import { Mark } from '../chat/list/row-parts.tsx';
import { planAct } from '../chat/list/acts.ts';
import { CustomSnoozeDialog } from '../chat/list/snooze-menu.tsx';
import { useConversationList, useListActions } from '../chat/list/use-list.ts';
import { SpaceMark } from '../chat/list/turn-mark.tsx';
import { BuilderPulse } from '../chat/thread/builder-pulse.tsx';
import { spaceOfChat, useNewChat } from '../chat/start/use-new-chat.ts';
import { Menu, MenuPopup, MenuTrigger } from '../chat/ui/menu.tsx';
import { Icon } from '../kit/icon.tsx';
import { reasonIn } from './chief-news.tsx';
import { ConversationMenu } from './conversation-menu.tsx';
import { NEW_CHAT, type DockStore } from './dock-store.ts';
import { FACE_SAYS, SproutFace, type FaceState } from './sprout-face.tsx';
import { TuneButton } from './tune-button.tsx';
import { useChiefNews } from './use-chief-news.ts';

/** The way back to the chief of staff from any other chat, and whether there is a reason to take it. */
function ChiefButton({ news, seen, onOpen }: { readonly news: ChiefNews | undefined; readonly seen: string | undefined; readonly onOpen: () => void }) {
  const { waits, fresh } = reasonIn(news, seen);
  const says = waits ? `${CHIEF}: ${waits} ${waits === 1 ? 'thing waits' : 'things wait'} on you` : fresh ? `${CHIEF}: news` : CHIEF;
  return (
    <button type="button" className="ib chief" aria-label={says} title={says} onClick={onOpen}>
      <Icon name="briefcase" size={16} />
      {waits ? <span className="chief-n">{waits}</span> : fresh ? <span className="chief-new" /> : null}
    </button>
  );
}

export interface DockHeaderProps {
  /** The conversation on screen; none is a chat with no message yet. */
  readonly shown: string | null;
  /** The dock stands on today's conversation, made or not. */
  readonly forToday: boolean;
  readonly chief: ConversationSummary | undefined;
  /** The title of the conversation on screen. */
  readonly title: string | undefined;
  readonly face: FaceState;
  /** The space of the page beside the dock, by its slug. */
  readonly beside?: string | undefined;
  readonly from: DockStore;
  /** Closes the dock and goes full screen on a conversation, none for today's; absent in a pane, which the app outside opens and closes, and which has no page to fill. */
  readonly leave?: { readonly close: () => void; readonly full: (conversation: string | null) => void } | undefined;
}

export function DockHeader({ shown, forToday, chief, title, face, beside, from, leave }: DockHeaderProps) {
  const { conversations } = useConversationList();
  const news = useChiefNews(chief);
  const newChat = useNewChat(() => from.show(NEW_CHAT));
  const head = useRef<HTMLElement>(null);
  /** The menu closes on words for the message box, so the keys go there. */
  const toBox = useRef(false);
  const [open, setOpen] = useState(false);
  /** The conversation a time of the person's own is asked for. */
  const [snoozing, setSnoozing] = useState<string | null>(null);
  const { change } = useListActions();
  const atChief = forToday || (shown !== null && shown === chief?.id);
  const full = title || 'New conversation';
  const at = conversations.find((c) => c.id === shown);
  const said = atChief ? CHIEF : at?.day ? full : rowTitle({ title: full }, false);
  return (
    <>
    <header ref={head} className="sdock-head">
      <span className="sdock-face" title={FACE_SAYS[face]}>
        <SproutFace state={face} size={22} label={FACE_SAYS[face]} />
      </span>
      <Menu open={open} onOpenChange={setOpen}>
        <MenuTrigger className="sdock-title" aria-label={`${said}: open another conversation`} title={atChief ? (title ?? CHIEF) : full}>
          <span className="sdock-name">
            <b dir="auto">{said}</b>
            <Icon name="chevron" size={12} />
          </span>
          {at?.mark && !atChief ? (
            <span className="sdock-mark">
              <Mark mark={at.mark} />
              {at.settledAt ? <span>Settled</span> : at.state === 'working' ? <span className="text-accent-ink">Working</span> : null}
            </span>
          ) : at?.space && !atChief ? (
            <span className="sdock-mark">
              <SpaceMark slug={at.space.slug} name={at.space.name} />
              <span dir="auto" className="min-w-0 truncate">{at.space.name}</span>
            </span>
          ) : null}
        </MenuTrigger>
        <MenuPopup
          align="start"
          anchor={head}
          alignOffset={8}
          className="w-[min(calc(var(--anchor-width)-16px),28rem)] max-w-none overflow-hidden [&>div]:flex [&>div]:flex-col [&>div]:overflow-hidden [&>div]:p-0"
          finalFocus={() => {
            if (!toBox.current) return true;
            toBox.current = false;
            return head.current?.parentElement?.querySelector<HTMLElement>('[contenteditable=true],textarea') ?? true;
          }}
        >
          <ConversationMenu
            conversations={conversations}
            chief={chief}
            news={news}
            shown={atChief ? null : shown}
            atChief={atChief}
            onOpen={(id) => from.show(id)}
            onAsk={(words) => {
              toBox.current = true;
              from.toChief(words);
            }}
            onNew={newChat}
            onCustomSnooze={(id) => {
              setOpen(false);
              setSnoozing(id);
            }}
            onAll={leave && (() => leave.full(null))}
          />
        </MenuPopup>
      </Menu>
      <CustomSnoozeDialog
        open={snoozing !== null}
        onOpenChange={(open) => !open && setSnoozing(null)}
        count={1}
        onSnooze={(until) => {
          const plan = planAct({ kind: 'snooze', until });
          if (snoozing && plan) void change([{ id: snoozing, change: plan.change }], plan.undo);
        }}
      />
      <span className="sdock-acts">
        <TuneButton />
        {atChief ? null : <ChiefButton news={news} seen={chief?.visitedAt} onOpen={() => from.show(null)} />}
        <button type="button" className="ib" aria-label="New conversation" title="New conversation" onClick={() => newChat(beside ?? spaceOfChat(from.get().conversation, conversations))}>
          <Icon name="pen" size={15} />
        </button>
        {leave ? (
          <>
            <button type="button" className="ib" aria-label="Full screen" title="Full screen" onClick={() => leave.full(forToday ? null : (shown ?? from.get().conversation))}>
              <Icon name="expand" size={15} />
            </button>
            <button type="button" className="ib" aria-label="Close Sprout" title="Close  Esc" onClick={leave.close}>
              <Icon name="close" size={15} />
            </button>
          </>
        ) : null}
      </span>
    </header>
    {atChief ? null : <BuilderPulse of={at} />}
    </>
  );
}
