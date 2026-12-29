/**
 * The space the new chat on screen will be kept in, for the chat view: read
 * from its draft, changed over the message box, and put back when a send
 * fails. A new chat of another kind (today's, or one on a thing) is no
 * space's to name, so it offers none.
 */
import { useFrame } from '../../lib/frame.ts';
import { useComposerDraft, type DraftStore } from '../composer/draft-store.ts';
import { chatSpaces, useChatSpace, type ChatSpace } from './spaces.ts';
import { useNewChat, type NewChat } from './use-new-chat.ts';

/** What the heading over the box shows and changes. */
export interface NewChatPlace {
  /** The space picked, when the person still sees it. */
  readonly space: ChatSpace | undefined;
  readonly onSpace: (space: string | null) => void;
}

export interface NewChatSpace {
  readonly newChat: NewChat;
  /** The space's slug, for the start; none starts it in no space. */
  readonly space: string | undefined;
  /** None where the new chat names no space, or the person has none to name. */
  readonly place: NewChatPlace | undefined;
  /** Puts the space back on the draft, after a start that failed. */
  readonly restore: (space: string | undefined) => void;
}

export function useNewChatSpace({ key, plain, drafts, onNew }: { readonly key: string; readonly plain: boolean; readonly drafts: DraftStore; readonly onNew: () => void }): NewChatSpace {
  const frame = useFrame();
  const newChat = useNewChat(onNew, drafts);
  const picked = useComposerDraft(key, drafts).space;
  const space = useChatSpace(plain ? picked : undefined);
  const onSpace = (next: string | null): void => drafts.setSpace(key, next);
  return {
    newChat,
    space: space?.slug,
    place: plain && (space !== undefined || chatSpaces(frame).length > 0) ? { space, onSpace } : undefined,
    restore: (was) => was !== undefined && drafts.read(key).space === undefined && drafts.setSpace(key, was),
  };
}
