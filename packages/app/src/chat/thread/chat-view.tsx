// upstream: t3code thread.view@7d506d4d63e9dedb4fa6feee44b38ed2ed41436b
/**
 * The chat page: a conversation over its message box, under its header.
 * One view serves the new chat and every conversation, and it stays
 * mounted as the reader moves between them, so a conversation it starts
 * grows out of the new chat in place. It reads the conversation from the
 * hub's stream and knows nothing of the address bar: its host says which
 * conversation is shown and is told when another one should be.
 *
 * Embedded, it is a side chat in its conversation's panel: no header, and
 * its keys answer only inside its pane.
 */
import { ExpandedImageDialogHost } from '../media/expanded-image-dialog.tsx';
import { SourcesProvider } from '../timeline/sources-provider.tsx';
import { ImageExpandContext, openExpandedImage } from '../media/expanded-image.ts';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import type { Answer, ConversationSummary, Effort, PageRef, SproutPlace } from '../../../../hub/src/sprout/contract.ts';
import type { StartPicks } from '../../../../hub/src/sprout/abilities.ts';
import { providerStatusBannerKey, providerStatusItem, useProviderStatusBannerDismissed } from '../model/provider-status.tsx';
import { readModels, useSproutModels, type ReadModels } from '../model/use-models.ts';
import { readPersonas, useSproutPersonas, type ReadPersonas } from '../composer/persona-picker.tsx';
import { readHosts, useSproutHosts, type ReadHosts } from '../composer/runs-on.tsx';
import { layoutMotion } from '../lib/layout-motion.ts';
import { observeResize } from '../lib/observe-resize.ts';
import { useStableCallback } from '../lib/use-stable-callback.ts';
import { ThreadActivityAnnouncer } from '../announce/thread-activity-announcer.tsx';
import { threadActivitySnapshot } from '../announce/thread-activity-announcement.ts';
import { hubApi, words, type ChatApi } from './chat-api.ts';
import { useTimelineRewind } from './use-timeline-rewind.ts';
import { draftFiles, releaseDraftFiles, shownDraftFiles, type AttachmentStore, type DraftFile } from '../composer/attachment-store.ts';
import { openAsk, type Queued } from '../state/conversation.ts';
import { conversations, useConversation, type Conversations } from '../state/store.ts';
import { MessagesTimeline, type MessagesTimelineHandle } from '../timeline/messages-timeline.tsx';
import { forgetTimelinePosition } from '../timeline/timeline-scroll-anchoring.ts';
import { syncPhase } from '../timeline/status-line.logic.ts';
import { ThreadSyncStatus } from '../timeline/status-line.tsx';
import { Button } from '../ui/button.tsx';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from '../ui/small.tsx';
import { serializeQuote, type Quote } from '../../../../hub/src/sprout/quotes.ts';
import type { QuoteSourceAnchor } from '../quote/text-selection.ts';
import { toastManager } from '../ui/toast.tsx';
import { ChatComposer, type ChatComposerHandle } from '../composer/chat-composer.tsx';
import { composerDrafts, type DraftStore } from '../composer/draft-store.ts';
import { planApprovalBannerItem } from '../composer/plan-approval.tsx';
import { useLimitCard } from '../composer/limit-card.tsx';
import { freshSessionArms, freshSessionBannerItem, isClearComposerCommand, useFreshSessionArmed, type FreshSessionArms } from '../composer/fresh-session.ts';
import type { PageScrollKeys } from '../composer/prompt-editor.tsx';
import { queuedEdits as sharedQueuedEdits, useQueuedEdit, type QueuedEdits } from '../composer/queued-edit.ts';
import { QueuedRunsControl, type QueuedRunsControlHandle } from '../composer/queued-runs-control.tsx';
import { ChatEndLine } from './chat-end.tsx';
import { BuilderPulse } from './builder-pulse.tsx';
import { ChatHeader } from './chat-header.tsx';
import { messageIds, resolveNewChatState, unsettledSends, type PendingSend } from './chat-view.logic.ts';
import { MakersLine, makersOf } from './makers.tsx';
import { heroOf, NewChatHeadline, type NewChatOffer } from './new-chat-headline.tsx';
import { MOBILE_COMPOSER_VIEW_TRANSITION_NAME, MOBILE_DRAFT_HEADLINE_VIEW_TRANSITION_NAME, runMobileComposerTransition } from './new-chat-transition.ts';
import { useStanding } from '../timeline/use-asked.ts';
import { ScrollToEndButton } from './timeline-overlays.tsx';
import { useDraftHeroLayoutTransition } from './use-new-chat-layout-transition.ts';
import { useRedirectToComposer } from '../composer/use-redirect-to-composer.ts';
import { useFocusComposerOnThreadOpen } from '../composer/use-focus-on-open.ts';
import { useComposerFocus } from '../composer/use-composer-focus.ts';
import { ComposerSurface } from '../composer/surface.tsx';
import type { ComposerSubmissionIntent } from '../keys/intent.ts';
import type { ChatShortcutCommands } from '../keys/use-chat-shortcuts.ts';
import { planAdvanceToNext } from '../list/advance.ts';
import { startInBackground } from './background-send.ts';
import { threadShortcutContext, useThreadCommands } from './use-thread-commands.ts';
import { ThreadFindBar } from '../find/find-bar.tsx';
import { useThreadFind } from '../find/use-thread-find.ts';
import { workspaceAreaProps } from '../keys/workspace-focus.ts';
import { rightPanelStore } from '../panel/panel-store.ts';
import { WatchCtx } from '../timeline/watch-context.ts';
import { NO_SIDE_CHAT, parseSideChatCommand, type SideChat } from '../panel/side-chat.ts';
import { DeleteConversationDialog } from './delete-conversation-dialog.tsx';
import { useOnPage } from '../../lib/on-page.ts';
import { useConversationActs } from './use-conversation-acts.ts';
import { tellNotSent } from './ask-more.ts';
import { useFirstDay } from './first-day.ts';
import { useThreadDetails } from '../details/use-thread-details.tsx';
import { handInAnswer, handInAsk, handInQuestion, type HandIn } from '../hand-in/hand-in.ts';
import { useAgreedSend } from '../hand-in/use-agreed-send.ts';
import type { GoPoints } from '../../../../hub/src/go/acts.ts';
import { useFrame } from '../../lib/frame.ts';
import { useNewChatSpace } from '../start/use-new-chat-space.ts';
import { chatAbout } from '../../frame/thing-chat.ts';
import { AgentNameCtx, agentName } from '../state/agent-name.ts';
import { didIt } from '../../lib/did.ts';
import { isPhone } from '../../lib/window-width.ts';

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
  /** The person forked the conversation: the host shows the fork, as a new place to go back from. */
  readonly onFork?: (made: ConversationSummary) => void;
  readonly api?: ChatApi;
  readonly from?: Conversations;
  /** Where the words not sent yet are kept. */
  readonly drafts?: DraftStore;
  /** Where the files not sent yet are kept. */
  readonly files?: AttachmentStore;
  /** The queued message each conversation has open in the box. */
  readonly queuedEdits?: QueuedEdits;
  /** The conversations whose next message starts a fresh session. */
  readonly freshArms?: FreshSessionArms;
  /** Reads the models a person may pick. */
  readonly readModels?: ReadModels;
  /** Reads the personas a person may pick. */
  readonly readPersonas?: ReadPersonas;
  /** Reads the machines a person named as hosts. */
  readonly readHosts?: ReadHosts;
  /** The page's own keyboard commands: the list, the panel. */
  readonly commands?: ChatShortcutCommands;
  /** A conversation's address, for the link a copy puts on the clipboard. */
  readonly addressOf?: (id: string) => string;
  /** Starts side chats from the conversation shown; none offers none. */
  readonly sideChat?: SideChat;
  /** The header's own controls, after the title: the panel's toggle. */
  readonly headerControls?: ReactNode;
  /** A side chat in its conversation's panel: no header, and keys only inside its pane. */
  readonly embedded?: boolean;
  /** What its empty box asks for, in place of its own words. */
  readonly asks?: string | undefined;
  /** The page the person writes from, read as each message goes so Sprout knows it: the dock's page. */
  readonly page?: (() => PageRef | undefined) | undefined;
  /** Over the message box, what Sprout sees of a page the person cannot see it reading: another app's. */
  readonly sees?: ReactNode;
  /** What the person has open beside a door's pane, read as each new message goes, for the message to point at: the email Outlook shows. */
  readonly pointsNow?: ((conversation: string | null) => GoPoints | undefined) | undefined;
  /** What a new chat offers to start from, in place of its heading. */
  readonly starters?: NewChatOffer;
  /** The new chat stands for today's conversation: its first message finds or makes the person's conversation for the day (VAN-5042 point 5). */
  readonly today?: boolean;
  /** The new chat is the one on a thing, by its address: its first message makes it, and until then its draft is its own (VAN-5021 point 7). */
  readonly about?: { readonly address: string; readonly title?: string } | undefined;
  /** What a door outside the hub handed in (VAN-5076): asked as a card, sent only on the person's yes, and then done. */
  readonly handIn?: HandIn | undefined;
  readonly onHandedIn?: ((id: string) => void) | undefined;
}

/** The new chat's key among the conversations' ids. */
const NEW = '';
const NEW_TITLE = 'New conversation';

const DOCKED = 'pointer-events-none outline-none absolute inset-x-0 bottom-0 z-20 pt-1.5 sm:pt-2';

/** How far under the top of the view a run's card lands when its row in the Lineage is pressed. */
const RUN_OFFSET = 64;

const NO_QUEUE: readonly Queued[] = [];

/** The same list as last time while it holds the same sends, so what it is handed to need not draw again. */
function useSameSends(next: readonly PendingSend[]): readonly PendingSend[] {
  const held = useRef(next);
  const was = held.current;
  if (was.length !== next.length || next.some((p, i) => p !== was[i])) held.current = next;
  return held.current;
}

export function ChatView({ conversationId, summary, configured, onOpen, onNew, onFork = onOpen, api = hubApi, from = conversations, drafts = composerDrafts, files = draftFiles, queuedEdits = sharedQueuedEdits, freshArms = freshSessionArms, readModels: models = readModels, readPersonas: personas = readPersonas, readHosts: hosts = readHosts, commands: pageCommands, addressOf, sideChat = NO_SIDE_CHAT, headerControls, embedded = false, asks, page, sees, pointsNow, starters, today = false, about, handIn, onHandedIn }: ChatViewProps) {
  // A conversation this view started is shown at once, before the host has moved to it.
  const [promoted, setPromoted] = useState<ConversationSummary | null>(null);
  if (promoted !== null && conversationId !== null) setPromoted(null);
  const shown = conversationId ?? promoted?.id ?? null;
  const fresh = about ? chatAbout(about.address) : NEW;
  const key = shown ?? fresh;
  /** A plain new chat is kept in the space its draft names. Today's chat and one on a thing name none. */
  const kept = useNewChatSpace({ key, plain: shown === null && !today && !about, drafts, onNew });
  /** The conversations this view started, by id: each is known to have begun empty. */
  const started = useRef(new Map<string, ConversationSummary>());
  const known = shown === null ? undefined : summary?.id === shown ? summary : started.current.get(shown);

  const held = useConversation(shown, known, from);
  const conversation = held?.conversation;
  // A run's own conversation shows what it asks, as its item's card does.
  useOnPage('conversation', conversation?.entries.some((e) => e.kind === 'about' && e.about.works) ? shown : null);
  // The model and level the new chat's first message starts its conversation with.
  const [newModel, setNewModel] = useState('');
  const [newEffort, setNewEffort] = useState<Effort | undefined>();
  const [newPersona, setNewPersona] = useState('');
  // Where the new chat runs (ORC-0077): a machine of the person's own, or a template they hold on the shared host; none takes where the hub puts it.
  const [newPlace, setNewPlace] = useState<SproutPlace>({ host: '' });
  const newHost = newPlace.host;
  const hostList = useSproutHosts(hosts);
  const personaList = useSproutPersonas(personas);
  const { models: modelList, refreshing: refreshingModels, refresh: refreshModels } = useSproutModels(models);
  const providerDismissed = useProviderStatusBannerDismissed(providerStatusBannerKey(modelList));
  const [pending, setPending] = useState<readonly PendingSend[]>([]);
  const [dockedFor, setDockedFor] = useState<string | null>(null);
  const [showScrollToEnd, setShowScrollToEnd] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [overlayHeight, setOverlayHeight] = useState(0);
  const [motion] = useState(layoutMotion);
  const [phone] = useState(isPhone);
  const sends = useRef(0);
  // The previews of files sent from this page, which their messages show until the hub's copies take over.
  const sent = useRef<DraftFile[]>([]);
  useEffect(() => () => releaseDraftFiles(sent.current), []);
  const timeline = useRef<MessagesTimelineHandle>(null);
  // How many steps show, what a finished turn folds, and what a screen reader hears: the reader's preferences, which follow them to every device.
  const prefs = useFrame().shell.prefs;
  const aloud = prefs['sprout.aloud'];
  const view = useMemo(() => ({ tools: prefs['sprout.tools'], fold: prefs['sprout.fold'] }), [prefs]);
  const overlay = useRef<HTMLDivElement>(null);
  const box = useRef<ChatComposerHandle>(null);
  // Cite puts the selected words in the message box; a box that cannot take them says why.
  const citeQuote = useStableCallback((quote: Quote, anchor: QuoteSourceAnchor): boolean => {
    const cited = box.current?.citeQuote(quote, anchor) ?? false;
    if (!cited) toastManager.add({ type: 'warning', title: 'The message box is not ready', description: 'Answer the question first, or try again once Sprout is set up.' });
    return cited;
  });
  const rewind = useTimelineRewind({ shown, conversation, api, drafts, files, focusBox: () => box.current?.focusAtEnd(), onFork });
  useRedirectToComposer(box, !embedded);
  const queueControl = useRef<QueuedRunsControlHandle>(null);
  const deleteAskedFrom = useRef<HTMLElement | null>(null);
  // The page keys of the message box move the conversation.
  const [pageKeys] = useState<PageScrollKeys>(() => ({
    onKeyDown: (pressed) => timeline.current?.onPageScrollKeyDown(pressed),
    onKeyUp: (released) => timeline.current?.onPageScrollKeyUp(released),
    onRelease: () => timeline.current?.onPageScrollRelease(),
  }));

  const unsettled = unsettledSends(pending, shown, conversation);
  const saving = useSameSends(unsettled.filter((p) => p.queued));
  const onTimeline = saving.length === 0 ? unsettled : unsettled.filter((p) => !p.queued);
  const closed = held?.stream === 'closed';
  const find = useThreadFind(closed ? null : shown);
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
  const model = shown === null ? newModel : (conversation?.model ?? known?.model ?? '');
  const effort = shown === null ? newEffort : conversation ? conversation.effort : known?.effort;
  const persona = shown === null ? newPersona : (conversation?.persona ?? known?.persona ?? '');
  // A new chat that names no place runs where the hub puts it, so it shows that place and offers only what runs there.
  const newAt = newHost ? newPlace : (hostList.default ?? newPlace);
  const host = shown === null ? newAt.host : (known?.host ?? '');
  const agent = agentName(personaList, { host, persona });
  // A new chat with no place, where the hub said why, cannot start: Sprout is off for its person.
  const off = shown === null && host === '' ? hostList.off : undefined;
  const talks = configured && off === undefined;
  const firstDay = useFirstDay(talks && !starters && isNewChatState, agent, api.firstDay);
  const offer = talks ? (starters ?? firstDay) : undefined;
  const activity = useMemo(() => threadActivitySnapshot(conversation), [conversation]);
  const { asked, chief, past } = useStanding(shown, conversation, known?.day !== undefined, onTimeline.length > 0);
  const title = conversation?.title || known?.title || about?.title || NEW_TITLE;
  // Only a conversation with something said in it has a session to clear.
  const freshAvailable = shown !== null && (conversation?.entries.some((e) => e.kind === 'message') ?? false);
  // Its first message set its persona, which it keeps, and its model where its place changes none after (runs-on.tsx): they show, locked.
  const began = shown !== null && (freshAvailable || !!known?.sentAt || pending.some((p) => p.conversation === shown));
  const freshArmed = useFreshSessionArmed(key, freshArms) && freshAvailable;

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

  // Nothing runs and nothing is on its way, so the chat's last line may say how it stands.
  const ended = !isWorking && !held?.loading && onTimeline.length === 0 && saving.length === 0 && !conversation?.queue.length;
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const { focusComposer } = useComposerFocus(box);
  useFocusComposerOnThreadOpen(key, root, !closed, focusComposer);

  const queued = useQueuedEdit({
    conversation: shown,
    queue: conversation?.queue,
    drafts,
    edits: queuedEdits,
    api: {
      edit: (id, text) => (shown === null ? Promise.resolve() : api.send(shown, { type: 'queue.edit', id, text })),
      now: (id) => (shown === null ? Promise.resolve() : api.send(shown, { type: 'queue.now', id })),
      drop: (id) => (shown === null ? Promise.resolve() : api.send(shown, { type: 'queue.drop', id })),
    },
    focus: () => box.current?.focus(),
  });

  // What Sprout waits on: questions the box answers, or a plan that waits for a yes.
  const waitingOn = openAsk(conversation);
  // Sprout's own question comes first; a hand-in waits behind any ask.
  const question = useMemo(() => (waitingOn?.body.kind === 'question' ? { ask: waitingOn.id, questions: waitingOn.body.questions } : !waitingOn && handIn && !handIn.agreed ? handInQuestion(handIn, agent) : undefined), [waitingOn, handIn, agent]);
  const planAsk = waitingOn?.body.kind === 'plan' ? waitingOn.id : undefined;
  const [approving, setApproving] = useState<string | null>(null);
  const answer = useStableCallback((ask: string, given: Answer): Promise<unknown> => {
    if (handIn && ask === handInAsk(handIn)) {
      const said = handInAnswer(handIn, given);
      onHandedIn?.(handIn.id);
      if (said.send) {
        if (handIn.points?.mail) didIt('mail-to-work');
        send(said.say, false, 'foreground', handIn.points);
      }
      return Promise.resolve();
    }
    return shown === null ? Promise.resolve() : api.send(shown, { type: 'answer', ask, answer: given }).catch((error: unknown) => toastManager.add({ type: 'error', title: `${agent} did not get the answer`, description: words(error) }));
  });
  const approvePlan = useStableCallback((): void => {
    if (planAsk === undefined) return;
    setApproving(planAsk);
    void answer(planAsk, { allow: true }).finally(() => setApproving((a) => (a === planAsk ? null : a)));
  });

  const send = useStableCallback((said: string, now: boolean, intent: ComposerSubmissionIntent = 'foreground', points?: GoPoints): boolean => {
    if (!talks) return false;
    // Files go only with a new message, never as an answer or over a queued one.
    const withFiles = planAsk === undefined && queued.editingId === null && files.files(key).length > 0;
    if (!said && !withFiles && !points) return false;
    // `/side` beats an open question and a plan's change, which would send the words here.
    const side = queued.editingId === null ? parseSideChatCommand(said) : null;
    if (side) return sendToSideChat(side.prompt);
    // Words sent while a plan waits for a yes go back as the change asked for.
    if (planAsk !== undefined && queued.editingId === null) {
      void answer(planAsk, { allow: false, note: said });
      drafts.clear(key);
      return true;
    }
    // With a queued message open, a send saves the words over it.
    if (queued.editingId !== null) {
      void queued.save(said, now && isWorking);
      return true;
    }
    if (isClearComposerCommand(said)) {
      // On a conversation with nothing said yet there is nothing to clear: the command only empties the box.
      if (freshAvailable) freshArms.arm(key);
      drafts.setPrompt(key, '');
      return true;
    }
    // The new chat's words start a conversation the person stays off.
    if (intent === 'background' && shown === null) return sendInBackground(said);
    // Where the page goes once the words are on their way, read from the list as it stands now.
    const after = shown === null ? null : intent === 'next' ? planAdvanceToNext(shown) : intent === 'background' ? onNew : null;
    // Read once: an arm made while this send is on its way belongs to the next message.
    const arm = freshAvailable ? freshArms.read(key) : undefined;
    const sendKey = `send-${++sends.current}`;
    // A hand-in goes as it was asked, without the files that wait in the box; any other message points at what the pane's app has open.
    const sending = points ? [] : files.take(key);
    const pointing = points ?? pointsNow?.(shown);
    const from0 = shown;
    const { space } = kept;
    const wasNew = isNewChatState;
    captureComposerRect();
    // The box docks and the words show at once; the hub's answer follows.
    void runMobileComposerTransition(
      () => {
        setPending((all) => [...all, { key: sendKey, text: said, conversation: from0, known: messageIds(conversation), ...(isWorking && !now ? { queued: true } : {}), ...(sending.length ? { files: shownDraftFiles(sending) } : {}), ...(pointing ? { points: pointing } : {}) }]);
        drafts.clear(key);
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
          // Every pick goes with the start: the chat begins on them, and keeps them.
          const picks: StartPicks = { model: newModel || undefined, effort: newEffort, persona: newPersona || undefined };
          const made = await (today && api.today ? api.today(picks) : api.start(picks, newHost ? newPlace : undefined, about?.address, space));
          on = made.id;
          started.current.set(made.id, made);
          // The new chat becomes this conversation in one commit, so the page never falls back to the heading.
          flushSync(() => {
            setPromoted(made);
            setPending((all) => all.map((p) => (p.key === sendKey ? { ...p, conversation: made.id } : p)));
            setDockedFor((d) => (d === fresh ? made.id : d));
          });
          onOpen(made);
          setNewEffort(undefined);
          setNewPersona('');
          setNewModel('');
        }
        // Each file goes up first, and the message names what the hub kept.
        const attachments = await Promise.all(sending.map((f) => api.attach(on!, f.file)));
        const at = page?.();
        const answer = await api.send(on, { type: 'send', text: said, zone: Intl.DateTimeFormat().resolvedOptions().timeZone, ...(at ? { page: at } : {}), ...(now ? { now: true } : {}), ...(arm !== undefined ? { fresh: true } : {}), ...(attachments.length ? { attachments } : {}), ...(pointing ? { points: pointing } : {}) });
        sent.current.push(...sending);
        if (arm !== undefined) freshArms.disarm(on, arm);
        if (answer.id !== undefined) setPending((all) => all.map((p) => (p.key === sendKey ? { ...p, id: answer.id! } : p)));
        after?.();
      } catch (error) {
        const at = on ?? fresh;
        setPending((all) => all.filter((p) => p.key !== sendKey));
        setDockedFor((d) => (d === at ? null : d));
        // The words go back in the box, unless the person has typed others since; the files go back beside them.
        if (!drafts.read(at).prompt) drafts.setPrompt(at, said);
        if (at === fresh) kept.restore(space);
        files.restore(at, sending);
        tellNotSent(error);
      }
    })();
    return true;
  });

  useAgreedSend({ handIn, ready: talks && (shown === null || held?.loading === false), held: waitingOn !== undefined || queued.editingId !== null || files.files(key).length > 0, starts: shown === null, box: { read: () => drafts.read(key).prompt, write: (text) => drafts.setPrompt(key, text) }, send: (text) => send(text, false), done: onHandedIn });

  const sendToSideChat = (prompt: string): boolean => {
    if (sideChat.disabledReason !== null) {
      toastManager.add({ type: 'warning', title: 'Side chat not started', description: sideChat.disabledReason });
      return false;
    }
    if (files.files(key).length > 0) {
      toastManager.add({ type: 'warning', title: 'Side chat not started', description: 'Remove the attachments, then send it again.' });
      return false;
    }
    drafts.clear(key);
    void sideChat.open(prompt ? { text: prompt } : undefined).then((started) => {
      if (!started && !drafts.read(key).prompt) drafts.setPrompt(key, prompt ? `/side ${prompt}` : '/side ');
    });
    return true;
  };
  // The quote goes to the side chat's own box, unsent; this conversation's box stays as it is.
  const askInSideChat = useStableCallback((quote: Quote): boolean => sideChat.openDraft(`${serializeQuote(quote)} `));

  const sendInBackground = (said: string): boolean => {
    const sending = files.take(key);
    const { space } = kept;
    // The next one starts in the same space.
    drafts.setPrompt(key, '');
    startInBackground({ ...api, start: (picks, place) => api.start(picks, place, about?.address, space) }, { text: said, files: sending, model: newModel, effort: newEffort, persona: newPersona, place: newPlace }).then(
      () => sent.current.push(...sending),
      (error: unknown) => {
        if (!drafts.read(key).prompt) drafts.setPrompt(key, said);
        files.restore(key, sending);
        toastManager.add({ type: 'error', title: 'The conversation did not start', description: words(error) });
      },
    );
    return true;
  };

  const acts = useConversationActs({ shown, conversation, api, newChat: { setModel: setNewModel, setEffort: setNewEffort, setPersona: setNewPersona }, agent });
  const { stop, resumable, resume } = acts;
  const limitCard = useLimitCard(conversation, known?.mark?.works === 'start', acts, agent);

  const keepSession = useStableCallback(() => freshArms.disarm(key));
  const notices = useMemo(() => {
    if (queued.editingId !== null) return undefined;
    const provider = providerStatusItem({ models: modelList, dismissed: providerDismissed, refreshing: refreshingModels, onRefresh: refreshModels });
    const all = [...(provider ? [provider] : []), ...(planAsk !== undefined ? [planApprovalBannerItem(approvePlan, approving === planAsk, agent)] : []), ...(freshArmed ? [freshSessionBannerItem(keepSession, agent)] : []), ...(limitCard ? [limitCard] : [])];
    return all.length > 0 ? all : undefined;
  }, [limitCard, freshArmed, queued.editingId, keepSession, planAsk, approvePlan, approving, modelList, providerDismissed, refreshingModels, refreshModels, agent]);

  const secretAsk = waitingOn?.body.kind === 'secret' ? waitingOn.id : undefined;
  const onSecret = useMemo(() => ({ waiting: secretAsk, save: acts.saveAsked, decline: acts.declineAsked }), [secretAsk, acts.saveAsked, acts.declineAsked]);

  const shortcutState = {
    shown,
    turnRunning: isWorking,
    composerEmpty: () => queued.editingId === null && question === undefined && !drafts.read(key).prompt.trim() && files.files(key).length === 0,
  };
  const [composerElement, setComposerElement] = useState<HTMLDivElement | null>(null);
  // A run's conversation opens beside this one, which stays put.
  const watch = useMemo(() => (embedded || shown === null ? null : (id: string, item: string) => rightPanelStore.openThread(shown, id, item)), [embedded, shown]);
  const showRun = useStableCallback((href: string): void => {
    const card = conversation?.entries.findLast((e) => e.kind === 'offer' && e.settled?.href?.endsWith(href));
    if (card) timeline.current?.jumpToRow(card.id, RUN_OFFSET);
  });
  const details = useThreadDetails({ shown, conversation, off: embedded || closed, onOpen, onShowRun: showRun });
  useThreadCommands({
    ...shortcutState,
    title,
    enabled: !closed,
    ...(embedded ? { embedded: true, composerElement } : {}),
    box,
    queue: queueControl,
    canStop: isWorking,
    onStop: stop,
    onNew: () => kept.newChat(shown === null ? (kept.space ?? null) : (known?.space?.slug ?? null)),
    onNewWithoutSpace: () => kept.newChat(null),
    ...(addressOf ? { addressOf } : {}),
    find,
    ...(embedded ? {} : { extra: { ...details.commands, ...pageCommands } }),
  });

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
    <AgentNameCtx value={agent}>
    <div ref={setRoot} className="relative flex min-h-0 min-w-0 flex-1 flex-col" data-chat-view="true">
      {embedded ? null : (
        <ChatHeader conversationId={closed ? null : shown} title={closed ? 'Conversation' : title} controls={<>{details.toggle}{headerControls}</>} onRename={(next) => (shown === null ? Promise.resolve() : api.rename(shown, next))} onNew={() => kept.newChat(kept.space ?? known?.space?.slug)} onDelete={(from) => {
            deleteAskedFrom.current = from;
            setDeleting(shown);
          }}
        />
      )}
      {embedded || closed ? null : <BuilderPulse of={known} named />}
      <div ref={details.setCanvas} style={details.canvasStyle} {...(embedded ? {} : workspaceAreaProps('conversation', 1))} className="relative min-h-0 flex-1 outline-none" data-chat-canvas="true">
        {closed ? (
          <Empty className="absolute inset-0">
            <EmptyHeader>
              <EmptyTitle>This conversation is not here</EmptyTitle>
              <EmptyDescription>It was deleted, or it belongs to someone else.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent className="mt-4">
              <Button variant="outline" onClick={() => kept.newChat(null)}>
                New conversation
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <>
          <ThreadFindBar {...find.bar} />
          {details.card}
          <ImageExpandContext value={(preview) => openExpandedImage(shown ?? key, preview)}>
          <WatchCtx value={watch}>
          <SourcesProvider conversationId={shown} conversation={conversation} embedded={embedded === true} onSay={(words) => void send(words, false)}>
            <MessagesTimeline
              ref={timeline}
              conversationId={shown}
              conversation={conversation}
              pending={onTimeline}
              loading={held?.loading ?? false}
              endInset={isNewChatState ? 0 : overlayHeight}
              hideEmpty={isNewChatState}
              onShowScrollToEndChange={setShowScrollToEnd}
              onAct={acts.act}
              onOffer={acts.offer}
              onForm={acts.form}
              onTune={acts.tune}
              onSecret={onSecret}
              onStop={acts.stop}
              onCite={citeQuote}
              {...(sideChat.available ? { onAskInSideChat: askInSideChat } : {})}
              rewind={rewind}
              onRate={acts.rate}
              find={find.timeline}
              {...{ view, asked, chief }}
              footer={
                <>
                  <ChatEndLine conversationId={shown} quiet={ended} root={root} focusBox={focusComposer} onSay={(words) => void send(words, false)} />
                  <QueuedRunsControl ref={queueControl} queue={conversation?.queue ?? NO_QUEUE} saving={saving} editingId={queued.editingId} onSendNow={acts.sendQueuedNow} onRemove={acts.removeQueued} onEdit={queued.begin} onCancelEdit={queued.cancel} />
                </>
              }
            />
          </SourcesProvider>
          </WatchCtx>
            <ThreadActivityAnnouncer threadKey={shown} {...activity} detailBehind={held?.loading ?? false} level={aloud} conversation={aloud === 'status' ? undefined : conversation} />
            {showScrollToEnd && !isNewChatState ? <ScrollToEndButton bottom={overlayHeight + 4} onScrollToEnd={() => timeline.current?.scrollToEnd(true)} /> : null}
            <div {...(embedded ? {} : workspaceAreaProps('composer', 2))} ref={setComposerElement} data-chat-composer-overlay="true" data-new-chat={isNewChatState ? 'true' : undefined} className={isNewChatState ? heroOf(offer) : DOCKED}>
              <div ref={transitionGroupRef} className="chat-lane w-full">
                <ComposerSurface.Shell ref={overlay} data-chat-composer-stack="true" className="pointer-events-auto z-10">
                  {isNewChatState ? <NewChatHeadline offer={offer} place={kept.place} draftKey={shown === null ? key : queued.draftKey} drafts={drafts} onPicked={() => box.current?.open()} transitionName={phone ? MOBILE_DRAFT_HEADLINE_VIEW_TRANSITION_NAME : undefined} /> : null}
                  <div ref={composerAnchorRef} className={isNewChatState ? 'relative z-10' : 'relative z-10 bg-panel'} style={phone ? { viewTransitionName: MOBILE_COMPOSER_VIEW_TRANSITION_NAME } : undefined}>
                    {sees}
                    {sync === null ? null : <ThreadSyncStatus phase={sync} />}
                    <ChatComposer
                      ref={box}
                      draftKey={shown === null ? key : queued.draftKey}
                      conversation={conversation}
                      configured={talks}
                      off={off}
                      roomy={isNewChatState}
                      {...(modelList?.locked ? {} : { modelPicker: { models: modelList, model, effort, locked: began, onModel: acts.changeModel, onEffort: acts.changeEffort } })}
                      personaPicker={{ list: personaList, persona, locked: began, onPersona: acts.changePersona }}
                      runsOn={{ hosts: hostList.hosts, templates: hostList.templates, shared: hostList.shared, standard: hostList.default, host, agent: shown === null ? newAt.template : known?.template, ...(shown === null && !today ? { onHost: setNewPlace } : {}) }}
                      onSend={send}
                      onStop={stop}
                      pageKeys={pageKeys}
                      drafts={drafts}
                      files={files}
                      editingQueued={queued.editingId !== null}
                      onMoveQueuedToStash={queued.drop}
                      draft={shown === null}
                      shortcutContext={(target) => threadShortcutContext(shortcutState, target)}
                      {...(notices ? { notices } : {})}
                      onResume={resumable ? resume : undefined}
                      {...{ question, onAnswer: answer, waits: past }}
                      planChanges={planAsk !== undefined}
                      onFreshSession={freshAvailable ? () => freshArms.arm(key) : undefined}
                      sideChatDisabledReason={sideChat.disabledReason}
                      asks={asks ?? (known?.mark?.works === 'start' ? 'Message the builder' : undefined)}
                    />
                  </div>
                  {isNewChatState && talks && !offer && !today ? <MakersLine makers={makersOf(hostList, newAt)} draftKey={shown === null ? key : queued.draftKey} drafts={drafts} onPicked={() => box.current?.open()} /> : null}
                </ComposerSurface.Shell>
              </div>
            </div>
            <ExpandedImageDialogHost conversation={shown ?? key} />
          </ImageExpandContext>
          </>
        )}
      </div>
      <DeleteConversationDialog open={deleting !== null && deleting === shown} title={title} askedFrom={deleteAskedFrom} onCancel={() => setDeleting(null)} onDelete={() => (deleting === null ? undefined : remove(deleting))} />
    </div>
    </AgentNameCtx>
  );
}
