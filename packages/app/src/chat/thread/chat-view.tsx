// upstream: t3code thread.view@1b9a7d73b98e4e95506904e3d893aac87656d148
/**
 * The chat page: a conversation over its message box, under its header.
 * One view serves the new chat and every conversation, and it stays
 * mounted as the reader moves between them, so a conversation it starts
 * grows out of the new chat in place. It reads the conversation from the
 * hub's stream and knows nothing of the address bar: its host says which
 * conversation is shown and is told when another one should be.
 *
 * The message box is a plain stand-in. The find bar, the side panel,
 * questions, and the banners over the message box belong to the features
 * that build them.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { ConversationSummary, Send } from '../../../../hub/src/sprout/contract.ts';
import { layoutMotion } from '../lib/layout-motion.ts';
import { observeResize } from '../lib/observe-resize.ts';
import { useStableCallback } from '../lib/use-stable-callback.ts';
import { ThreadActivityAnnouncer } from '../announce/thread-activity-announcer.tsx';
import { threadActivitySnapshot } from '../announce/thread-activity-announcement.ts';
import { deleteConversation, renameConversation, sendOn, startConversation } from '../state/api.ts';
import { conversations, useConversation, type Conversations } from '../state/store.ts';
import { MessagesTimeline, type MessagesTimelineHandle } from '../timeline/messages-timeline.tsx';
import { forgetTimelinePosition } from '../timeline/timeline-scroll-anchoring.ts';
import { syncPhase } from '../timeline/status-line.logic.ts';
import { ThreadSyncStatus } from '../timeline/status-line.tsx';
import { Button } from '../ui/button.tsx';
import { AlertDialog, AlertDialogClose, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogPopup, AlertDialogTitle } from '../ui/dialog.tsx';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from '../ui/small.tsx';
import { toastManager } from '../ui/toast.tsx';
import { ChatHeader } from './chat-header.tsx';
import { messageIds, resolveNewChatState, unsettledSends, type PendingSend } from './chat-view.logic.ts';
import { NewChatHeadline } from './new-chat-headline.tsx';
import { MOBILE_COMPOSER_VIEW_TRANSITION_NAME, MOBILE_DRAFT_HEADLINE_VIEW_TRANSITION_NAME, runMobileComposerTransition } from './new-chat-transition.ts';
import { PlainMessageBox, type PageScrollKeys } from './plain-message-box.tsx';
import { ScrollToEndButton } from './timeline-overlays.tsx';
import { useDraftHeroLayoutTransition } from './use-new-chat-layout-transition.ts';

/** What the chat asks of the hub about a conversation. */
export interface ChatApi {
  start(): Promise<ConversationSummary>;
  send(id: string, what: Send): Promise<{ readonly id?: string }>;
  rename(id: string, title: string): Promise<unknown>;
  remove(id: string): Promise<unknown>;
}

const hubApi: ChatApi = { start: startConversation, send: sendOn, rename: renameConversation, remove: deleteConversation };

export interface ChatViewProps {
  /** The conversation shown; none is the new chat. */
  readonly conversationId: string | null;
  /** What the hub last said of that conversation, when the host knows. */
  readonly summary?: ConversationSummary | undefined;
  /** Whether the hub holds a model credential; with none, nothing can be sent. */
  readonly configured: boolean;
  /** This view started a conversation: the host shows it from now on. */
  readonly onOpen: (summary: ConversationSummary) => void;
  /** The reader asked for the new chat. */
  readonly onNew: () => void;
  readonly api?: ChatApi;
  readonly from?: Conversations;
}

/** The new chat's key among the conversations' ids. */
const NEW = '';
const NEW_TITLE = 'New conversation';
const NOT_CONFIGURED = 'Sprout has no model to talk to yet. Whoever runs this hub can set one up.';

const HERO = 'pointer-events-none absolute inset-0 z-20 flex flex-col before:basis-[max(0px,calc(50%-5rem))] *:shrink-0 [@media(max-height:34rem)]:before:basis-[max(0px,calc(100%-12rem))]';
const DOCKED = 'pointer-events-none absolute inset-x-0 bottom-0 z-20 pt-1.5 sm:pt-2';

// What a screen reader hears of a turn: how it stands. A person cannot choose more yet.
const ANNOUNCE = 'status';

const words = (error: unknown): string => (error instanceof Error && error.message ? error.message : 'Something went wrong.');

export function ChatView({ conversationId, summary, configured, onOpen, onNew, api = hubApi, from = conversations }: ChatViewProps) {
  // A conversation this view started is shown at once, before the host has moved to it.
  const [promoted, setPromoted] = useState<ConversationSummary | null>(null);
  if (promoted !== null && conversationId !== null) setPromoted(null);
  const shown = conversationId ?? promoted?.id ?? null;
  const key = shown ?? NEW;
  /** The conversations this view started, by id: each is known to have begun empty. */
  const started = useRef(new Map<string, ConversationSummary>());
  const known = shown === null ? undefined : summary?.id === shown ? summary : started.current.get(shown);

  const held = useConversation(shown, known, from);
  const conversation = held?.conversation;
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({});
  const [pending, setPending] = useState<readonly PendingSend[]>([]);
  const [dockedFor, setDockedFor] = useState<string | null>(null);
  const [showScrollToEnd, setShowScrollToEnd] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [overlayHeight, setOverlayHeight] = useState(0);
  const [motion] = useState(layoutMotion);
  const [phone] = useState(() => (typeof window === 'undefined' ? false : (window.matchMedia?.('(max-width: 639px)').matches ?? false)));
  const sends = useRef(0);
  const timeline = useRef<MessagesTimelineHandle>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const deleteAskedFrom = useRef<HTMLElement | null>(null);
  // The page keys of the message box move the conversation.
  const [pageKeys] = useState<PageScrollKeys>(() => ({
    onKeyDown: (pressed) => timeline.current?.onPageScrollKeyDown(pressed),
    onKeyUp: (released) => timeline.current?.onPageScrollKeyUp(released),
    onRelease: () => timeline.current?.onPageScrollRelease(),
  }));

  const text = drafts[key] ?? '';
  const setText = (k: string, value: string): void => setDrafts((d) => ({ ...d, [k]: value }));
  const unsettled = unsettledSends(pending, shown, conversation);
  const closed = held?.stream === 'closed';
  const sync = syncPhase(held?.stream);
  const isWorking = conversation?.state === 'working';
  const hasTimelineEntries = (conversation ? conversation.entries.length + conversation.queue.length : 0) + unsettled.length > 0;
  const isNewChatState = resolveNewChatState({
    // A conversation is as good as new while the hub says it began and nothing was said on it.
    isNewChat: shown === null || (known !== undefined && held !== undefined && !held.loading && !closed),
    hasTimelineEntries,
    isWorking,
    dockRequested: dockedFor === key,
  });
  const { transitionGroupRef, composerAnchorRef, captureComposerRect } = useDraftHeroLayoutTransition(isNewChatState, motion.active, motion.durationMs);
  const blocked = configured ? undefined : NOT_CONFIGURED;
  const activity = useMemo(() => threadActivitySnapshot(conversation), [conversation]);
  const title = conversation?.title || known?.title || NEW_TITLE;

  // A send the conversation now shows is no longer this view's to draw.
  const mine = pending.filter((p) => p.conversation === shown).length;
  useEffect(() => {
    if (unsettled.length === mine) return;
    const keep = new Set(unsettled.map((p) => p.key));
    setPending((all) => all.filter((p) => p.conversation !== shown || keep.has(p.key)));
  }, [unsettled, mine, shown]);

  // The conversation's end stays clear of the message box that lies over it.
  useLayoutEffect(() => {
    const stack = overlay.current;
    if (!stack) return;
    const measure = (): void => setOverlayHeight(Math.ceil(stack.getBoundingClientRect().height));
    measure();
    return observeResize(stack, measure);
  }, [closed]);

  // A reader with a keyboard starts typing at once, on the new chat and on each conversation opened.
  useEffect(() => {
    if (typeof window !== 'undefined' && (window.matchMedia?.('(pointer: fine)').matches ?? true)) box.current?.focus({ preventScroll: true });
  }, [key]);

  const send = useStableCallback((): void => {
    const said = text.trim();
    if (!said || blocked !== undefined) return;
    const sendKey = `send-${++sends.current}`;
    const from0 = shown;
    const wasNew = isNewChatState;
    captureComposerRect();
    // The box docks and the words show at once; the hub's answer follows.
    void runMobileComposerTransition(
      () => {
        setPending((all) => [...all, { key: sendKey, text: said, conversation: from0, known: messageIds(conversation) }]);
        setText(key, '');
        if (wasNew) setDockedFor(key);
      },
      { active: motion.active && wasNew, durationMs: motion.durationMs },
    );
    // A message that starts a turn is framed near the top; one that waits its turn joins the end.
    if (isWorking) timeline.current?.scrollToEnd();
    else timeline.current?.anchorNewTurn(sendKey);
    let on = from0;
    void (async () => {
      try {
        if (on === null) {
          const made = await api.start();
          on = made.id;
          started.current.set(made.id, made);
          // The new chat becomes this conversation in one commit, so the page never falls back to the heading.
          flushSync(() => {
            setPromoted(made);
            setPending((all) => all.map((p) => (p.key === sendKey ? { ...p, conversation: made.id } : p)));
            setDockedFor((d) => (d === NEW ? made.id : d));
          });
          onOpen(made);
        }
        const answer = await api.send(on, { type: 'send', text: said, zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
        if (answer.id !== undefined) setPending((all) => all.map((p) => (p.key === sendKey ? { ...p, id: answer.id! } : p)));
      } catch (error) {
        const at = on ?? NEW;
        setPending((all) => all.filter((p) => p.key !== sendKey));
        setDockedFor((d) => (d === at ? null : d));
        // The words go back in the box, unless the person has typed others since.
        setDrafts((d) => (d[at] ? d : { ...d, [at]: said }));
        toastManager.add({ type: 'error', title: 'The message was not sent', description: words(error) });
      }
    })();
  });

  const stop = useStableCallback((): void => {
    if (shown === null) return;
    api.send(shown, { type: 'stop' }).catch((error: unknown) => toastManager.add({ type: 'error', title: 'The turn did not stop', description: words(error) }));
  });

  // A click on a held act's card: the hub makes or drops that one act, and the card shows what it answers.
  const act = useStableCallback((id: string, go: boolean): Promise<unknown> => (shown === null ? Promise.resolve() : api.send(shown, { type: 'act', act: id, send: go })));

  const remove = useStableCallback((id: string): void => {
    setDeleting(null);
    api.remove(id).then(
      () => {
        from.forget(id);
        forgetTimelinePosition(id);
        started.current.delete(id);
        onNew();
      },
      (error: unknown) => toastManager.add({ type: 'error', title: 'The conversation was not deleted', description: words(error) }),
    );
  });

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col" data-chat-view="true">
      <ChatHeader conversationId={closed ? null : shown} title={closed ? 'Conversation' : title} onRename={(next) => (shown === null ? Promise.resolve() : api.rename(shown, next))} onNew={onNew} onDelete={(from) => {
          deleteAskedFrom.current = from;
          setDeleting(shown);
        }}
      />
      <div className="relative min-h-0 flex-1" data-chat-canvas="true">
        {closed ? (
          <Empty className="absolute inset-0">
            <EmptyHeader>
              <EmptyTitle>This conversation is not here</EmptyTitle>
              <EmptyDescription>It was deleted, or it belongs to someone else.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent className="mt-4">
              <Button variant="outline" onClick={onNew}>
                New conversation
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <>
            <MessagesTimeline ref={timeline} conversationId={shown} conversation={conversation} pending={unsettled} loading={held?.loading ?? false} endInset={isNewChatState ? 0 : overlayHeight} hideEmpty={isNewChatState} onShowScrollToEndChange={setShowScrollToEnd} onAct={act} />
            <ThreadActivityAnnouncer threadKey={shown} {...activity} detailBehind={held?.loading ?? false} level={ANNOUNCE} conversation={undefined} />
            {showScrollToEnd && !isNewChatState ? <ScrollToEndButton bottom={overlayHeight + 4} onScrollToEnd={() => timeline.current?.scrollToEnd(true)} /> : null}
            <div data-chat-composer-overlay="true" data-new-chat={isNewChatState ? 'true' : undefined} className={isNewChatState ? HERO : DOCKED}>
              <div ref={transitionGroupRef} className="chat-lane w-full">
                <div ref={overlay} data-chat-composer-stack="true" className="pointer-events-auto relative z-10 mx-auto w-full max-w-(--chat-content-max-width)">
                  {isNewChatState ? (
                    <div className="absolute inset-x-0 bottom-full">
                      <div className="pb-4" style={phone ? { viewTransitionName: MOBILE_DRAFT_HEADLINE_VIEW_TRANSITION_NAME } : undefined}>
                        <NewChatHeadline />
                      </div>
                    </div>
                  ) : null}
                  <div ref={composerAnchorRef} className={isNewChatState ? 'relative z-10' : 'relative z-10 bg-panel'} style={phone ? { viewTransitionName: MOBILE_COMPOSER_VIEW_TRANSITION_NAME } : undefined}>
                    {sync === null ? null : <ThreadSyncStatus phase={sync} />}
                    <PlainMessageBox ref={box} pageKeys={pageKeys} value={text} onChange={(value) => setText(key, value)} onSend={send} onStop={stop} working={isWorking} blocked={blocked} roomy={isNewChatState} />
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
      <AlertDialog open={deleting !== null && deleting === shown} onOpenChange={(open) => (open ? undefined : setDeleting(null))}>
        <AlertDialogPopup finalFocus={deleteAskedFrom}>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this conversation?</AlertDialogTitle>
            <AlertDialogDescription>"{title}" and everything said in it is removed for good.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" />}>Cancel</AlertDialogClose>
            <Button variant="destructive" onClick={() => (deleting === null ? undefined : remove(deleting))}>
              Delete
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </div>
  );
}
