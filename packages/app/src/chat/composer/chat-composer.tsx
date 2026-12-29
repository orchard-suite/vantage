// upstream: t3code composer.send@26b1b48a743ceaf7d83c5de478b10f87448b4bfd
/**
 * The message box: the words, kept as a draft for each conversation, and
 * the controls around them. Enter sends; while Sprout answers it queues,
 * and Command or Control with Enter sends now. Arrow Up on the first line
 * of an empty box brings back earlier messages. Notices about the next send
 * and a Stop under way sit above the box. On a hub with no model, a bar
 * that says so stands in the box's place.
 */
import { commentsIn } from '../../../../hub/src/page-comments/contract.ts';
import { useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import { trimMessageText, type Answer, type AskedQuestion, type Question } from '../../../../hub/src/sprout/contract.ts';
import { useStableCallback } from '../lib/use-stable-callback.ts';
import { openTurn, type Conversation } from '../state/conversation.ts';
import { LockIcon, PaperclipIcon } from '../ui/icons.tsx';
import { ComposerBannerStack, type ComposerBannerStackItem } from './banner.tsx';
import { resolveComposerDispatchMode } from './dispatch.ts';
import { composerSubmissionIntentForKey, type ComposerSubmissionIntent } from '../keys/intent.ts';
import type { ShortcutContext } from '../keys/shortcut.ts';
import { composerDrafts, useComposerDraft, type DraftStore } from './draft-store.ts';
import type { ModelPickerProps } from '../model/model-picker.tsx';
import type { PersonaPickerProps } from './persona-picker.tsx';
import { canHere, RunsOn, type RunsOnProps } from './runs-on.tsx';
import { ComposerControlsBar } from './controls-bar.tsx';
import { useRestingComposerControlsLayout } from './use-resting-layout.ts';
import { useComposerRestingTransition } from './use-resting-transition.ts';
import { layoutMotion } from '../lib/layout-motion.ts';
import { derivePendingUserInputProgress, pendingQuestions, sproutAnswer } from './pending-questions.ts';
import { setPendingUserInputCustomAnswer, togglePendingUserInputOptionSelection, type PendingUserInputDraftAnswer } from './pending-user-input.ts';
import { ComposerPrimaryActions } from './primary-actions.tsx';
import { QuestionPanel } from './question-panel.tsx';
import { PromptEditor, type PageScrollKeys, type PromptCommandKey, type PromptEditorHandle } from './prompt-editor.tsx';
import { buildComposerPromptHistoryEntries, stepComposerPromptHistory, type ComposerPromptHistoryPosition } from './prompt-history.ts';
import { ReadOnlyComposerBar, ReadOnlyComposerLead, ReadOnlyComposerStatus } from './read-only-bar.tsx';
import { runStopItem, useStopRequest } from './stop-notice.tsx';
import { submitComposerDraft } from './submission.ts';
import { useComposerTypingGuard } from './use-typing-guard.ts';
import type { RedirectTarget } from './use-redirect-to-composer.ts';
import { promptSuggestionToAccept, usePromptSuggestion } from './prompt-suggestion.ts';
import { Kbd } from '../ui/small.tsx';
import { cn } from '../ui/cn.ts';
import { usageLimitsItem } from './usage-limits.tsx';
import { CollapsedComposerRow } from './collapsed-row.tsx';
import { ComposerSurface } from './surface.tsx';
import { ComposerHandleContext } from './handle-context.ts';
import { ComposerPromptLengthValidation } from './prompt-length-validation.tsx';
import { getComposerPromptLengthValidationMessage } from './submission.ts';
import { useMobileComposerCollapse } from './use-mobile-collapse.ts';
import { ComposerCommandMenu } from './command-menu.tsx';
import { DeferredComposerCommandMenuLayer } from './command-menu-layer.tsx';
import { useComposerMenu } from './use-composer-menu.ts';
import { openComposerControl, type ComposerControlCommand } from './shortcuts.ts';
import { effortOn, stepEffort } from '../model/effort.ts';
import { modelOf } from '../model/use-models.ts';
import { flushSync } from 'react-dom';
import { useComposerMentionDrop } from './mention-drag.ts';
import { ComposerStashBadge, ComposerStashMenu } from './stash-menu.tsx';
import { stashShortcutLabel, useComposerStash } from './use-stash.ts';
import { draftFiles, shownDraftFiles, useDraftFiles, type AttachmentStore } from './attachment-store.ts';
import { AttachmentTiles } from './attachment-strip.tsx';
import { useComposerAttachmentIntake } from './use-attachment-intake.ts';
import { useConversationContext } from './conversation-context.ts';
import type { Quote } from '../../../../hub/src/sprout/quotes.ts';
import type { QuoteSourceAnchor } from '../quote/text-selection.ts';
import { SIDE_CHAT_REASONS } from '../panel/side-chat.ts';
import { Button } from '../ui/button.tsx';
import { WaitsStrip } from './waits-strip.tsx';
import { useAgentName } from '../state/agent-name.ts';

export interface ChatComposerHandle extends RedirectTarget {
  focus(): void;
  focusAtEnd(): void;
  /** Opens a box folded to one row, with the caret at the end. */
  open(): void;
  /** Opens or presses the control a chord names. */
  openControl(command: ComposerControlCommand): void;
  /** Steps the thinking level up or down the model's levels. */
  stepEffort(direction: 1 | -1): void;
  /** Whether the caret sits at the very start of the words. */
  isCaretAtStart(): boolean;
  /** Cites a passage of an answer at the caret, with its comment editor open; false when the box cannot take it. */
  citeQuote(quote: Quote, sourceAnchor: QuoteSourceAnchor): boolean;
}

export interface ChatComposerProps {
  readonly ref?: Ref<ChatComposerHandle>;
  /** Whose draft the box holds: a conversation's id, or the new chat's key. */
  readonly draftKey: string;
  readonly conversation: Conversation | undefined;
  /** Whether Sprout can chat here: the hub runs it, and this chat has a place; with none, the box is a bar that says Sprout is off. */
  readonly configured: boolean;
  /** Why Sprout is off for the person, and whom to ask, as the hub said. */
  readonly off?: string | undefined;
  /** The new chat's box is taller. */
  readonly roomy: boolean;
  /** The model and its level, picked under the box; none shows no picker. */
  readonly modelPicker?: ModelPickerProps;
  readonly personaPicker?: PersonaPickerProps;
  /** Where the conversation runs, on the line under the box, and what that place can do. */
  readonly runsOn?: RunsOnProps;
  /**
   * Sends the words; `now` stops the answer under way and sends them next, and `intent` says
   * where the page goes after: it stays, starts in the background, or moves on. The owner clears
   * the draft as it takes the words, so the box empties in the same draw that shows them sent.
   * False when nothing was sent.
   */
  readonly onSend: (text: string, now: boolean, intent: ComposerSubmissionIntent) => boolean | void;
  /** The box belongs to the new chat, where a send can start in the background. */
  readonly draft?: boolean;
  /** The page's state the key bindings read, so Enter reads a press as the page's keys do. */
  readonly shortcutContext?: ((target: EventTarget | null) => ShortcutContext) | undefined;
  /** The files in each draft; the owner takes them out on a send. */
  readonly files?: AttachmentStore;
  readonly onStop: () => void;
  readonly pageKeys?: PageScrollKeys | undefined;
  readonly drafts?: DraftStore;
  /** The box holds a queued message open for editing: a send saves it over the queued one. */
  readonly editingQueued?: boolean;
  /** While a queued message is open in the box: takes it out of the queue, as a stash of it does. False when it stays queued. */
  readonly onMoveQueuedToStash?: () => Promise<boolean>;
  /** The owner's notices about the next send, above the box's own. */
  readonly notices?: readonly ComposerBannerStackItem[];
  /** The questions that wait on the person from earlier in the talk, over the box; a question Sprout stops on comes first. */
  readonly waits?: readonly AskedQuestion[];
  /** Goes on with the last turn, which the hub cut short; offered from an empty box when present. */
  readonly onResume?: (() => void) | undefined;
  /** The questions Sprout waits on: a card above the box shows them, and the box takes the person's own answer. */
  readonly question?: { readonly ask: string; readonly questions: readonly Question[] } | undefined;
  /** Sends the answers; the card stays, disabled, until the hub has them. */
  readonly onAnswer?: (ask: string, answer: Answer) => Promise<unknown>;
  /** Sprout waits on a yes to its plan: words in the box go back as the change asked for. */
  readonly planChanges?: boolean;
  /** `/clear` from the menu: the next message begins a fresh session. None where there is no session to clear. */
  readonly onFreshSession?: (() => void) | undefined;
  /** Why `/side` starts no side chat here; null when it does. */
  readonly sideChatDisabledReason?: string | null;
}


interface QuestionDrafts {
  readonly ask: string;
  readonly index: number;
  readonly answers: Record<string, PendingUserInputDraftAnswer>;
}

export const NOT_CONFIGURED = 'Sprout is off';
const NO_NOTICES: readonly ComposerBannerStackItem[] = [];
const NO_WAITS: readonly AskedQuestion[] = [];
const NO_ASKS: readonly string[] = [];
const NOT_CONFIGURED_STATUS = 'Ask an admin of this hub to turn it on.';

export function ChatComposer({ ref, draftKey, conversation, configured, off, roomy, modelPicker, personaPicker, runsOn, onSend, onStop, pageKeys, drafts = composerDrafts, files: fileStore = draftFiles, editingQueued = false, onMoveQueuedToStash, draft = false, shortcutContext, notices: given = NO_NOTICES, waits = NO_WAITS, onResume, question: incoming, onAnswer, planChanges = false, onFreshSession, sideChatDisabledReason = SIDE_CHAT_REASONS.first }: ChatComposerProps) {
  const prompt = useComposerDraft(draftKey, drafts).prompt;
  const editor = useRef<PromptEditorHandle>(null);
  const handle = useRef<ChatComposerHandle | null>(null);
  const surface = useRef<HTMLDivElement>(null);
  const handleOf = (): ChatComposerHandle => ({ focus: () => editor.current?.focus(), focusAtEnd: () => editor.current?.focusAtEnd(), open: () => collapse.expand(), insertTextAtEnd: (text) => editor.current?.insertTextAtEnd(text) ?? false, pasteTextAtEnd: (data) => editor.current?.pasteAtEnd(data) ?? false, openControl: (command) => openControlNow(command), stepEffort: (direction) => stepEffortNow(direction), isCaretAtStart: () => editor.current?.readSnapshot().cursor === 0, citeQuote: (quote, anchor) => citeNow(quote, anchor) });
  useImperativeHandle(ref, handleOf, []);
  useImperativeHandle(handle, handleOf, []);
  const [history, setHistory] = useState<{ readonly key: string; readonly position: ComposerPromptHistoryPosition | null }>({ key: draftKey, position: null });
  const position = history.key === draftKey ? history.position : null;
  // Once a send was refused as too long, the line under the box follows the draft until it fits.
  const [invalidKey, setInvalidKey] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  // Where the caret goes once the draft takes a menu pick; dropped as soon as the draft moves on.
  const [caret, setCaret] = useState<{ readonly prompt: string; readonly cursor: number } | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());

  const running = conversation?.state === 'working';
  const turn = (conversation && openTurn(conversation)?.id) ?? null;
  const agent = useAgentName();
  const stopRequest = useStopRequest(turn, running);
  const entries = useMemo(() => buildComposerPromptHistoryEntries((conversation?.entries ?? []).flatMap((e) => (e.kind === 'message' && !e.resumes && !e.hub && !commentsIn(e.text) ? [{ id: e.id, text: e.text }] : []))), [conversation?.entries]);
  const attached = useDraftFiles(draftKey, fileStore);
  const shownFiles = useMemo(() => shownDraftFiles(attached), [attached]);
  const hasSendableContent = prompt.trim().length > 0 || attached.length > 0;

  // A question that arrives while the person types waits until they pause, so a key meant for the draft never answers it.
  const guard = useComposerTypingGuard(draftKey, incoming ? [incoming.ask] : NO_ASKS);
  const question = incoming && !guard.heldRequestIds.has(incoming.ask) ? incoming : undefined;
  // The questions Sprout waits on, and the person's answers so far, kept while the card is open.
  const questions = useMemo(() => (question ? pendingQuestions(question.questions) : []), [question]);
  const [held, setQuestionDrafts] = useState<QuestionDrafts | null>(null);
  const [responding, setResponding] = useState<string | null>(null);
  const asked = question && held?.ask === question.ask ? held : question ? { ask: question.ask, index: 0, answers: {} } : null;
  const progress = asked ? derivePendingUserInputProgress(questions, asked.answers, asked.index) : null;
  const answering = asked !== null && progress?.activeQuestion !== null && progress !== null;
  // Offered only where the plain placeholder would show, so it never hides a question or a plan change.
  const offered = usePromptSuggestion(draftKey, conversation);
  const suggestion = !running && !answering && !planChanges && !editingQueued ? offered.suggestion : null;
  const acceptSuggestion = (): boolean => {
    const accepted = promptSuggestionToAccept(suggestion, prompt);
    if (accepted === null) return false;
    drafts.setPrompt(draftKey, accepted);
    requestAnimationFrame(() => editor.current?.focusAtEnd());
    return true;
  };
  const menu = useComposerMenu({
    prompt,
    setPrompt: (next, cursor) => {
      setCaret({ prompt: next, cursor });
      drafts.setPrompt(draftKey, next);
    },
    disabled: answering,
    modelAvailable: modelPicker !== undefined,
    freshSessionAvailable: onFreshSession !== undefined,
    sideChatDisabledReason,
    onModel: () => setPickerOpen(true),
    onFreshSession: () => onFreshSession?.(),
    conversationId: conversation ? draftKey : null,
    onConversation: (picked) => void context.add(picked),
  });
  // Files join a message, never an answer to a question or a queued message open for editing.
  // A folded box has no editor; open it before the mention lands.
  const mentionAtEnd = useStableCallback((text: string): boolean => {
    flushSync(() => collapse.onFocus());
    return editor.current?.insertMarkdownAtEnd(text) ?? false;
  });
  // A conversation on a machine takes words: its agent reads the machine's own files (ORC-0077).
  // Files go only to a place that named it takes them.
  const noFiles = answering || editingQueued || !canHere(runsOn).includes('files');
  const intake = useComposerAttachmentIntake({ draftKey, promptLength: prompt.length, disabled: noFiles, store: fileStore, mention: mentionAtEnd });
  const context = useConversationContext({ draftKey, disabled: noFiles, store: fileStore });
  const collapse = useMobileComposerCollapse({ surface, focusAtEnd: () => editor.current?.focusAtEnd(), prompt, holdOpen: question !== undefined || planChanges });
  const stash = useComposerStash({
    prompt,
    clearPrompt: () => drafts.clear(draftKey),
    setPrompt: (next) => {
      setCaret({ prompt: next, cursor: next.length });
      drafts.setPrompt(draftKey, next);
      requestAnimationFrame(() => editor.current?.focusAtEnd());
    },
    composerRef: surface,
    answering,
    composerMenuOpen: menu.open,
    collapsed: collapse.collapsed,
    expand: collapse.expand,
    moveQueuedToStash: editingQueued ? onMoveQueuedToStash : undefined,
  });
  const [restingHost, setRestingHost] = useState<HTMLDivElement | null>(null);
  const resting = useRestingComposerControlsLayout(restingHost);
  const expanded = useRestingComposerControlsLayout(null, true);
  const controlsHidden = collapse.collapsed && !resting.controlsVisible;
  const [motion] = useState(layoutMotion);
  const mainSurface = useComposerRestingTransition(collapse.collapsed, resting.controlsRef, motion.active, motion.durationMs);
  const controls = (
    <ComposerControlsBar
      modelPicker={modelPicker}
      personaPicker={personaPicker}
      runsOn={runsOn}
      pickerOpen={pickerOpen}
      onPickerOpenChange={setPickerOpen}
      hidden={controlsHidden}
    />
  );
  // A folded box shows no controls, so a chord opens the box first.
  const openControlNow = useStableCallback((command: ComposerControlCommand): void => {
    flushSync(() => collapse.onFocus());
    openComposerControl(surface.current?.closest('[data-slot="composer-shell"]') ?? surface.current, command);
  });
  const stepEffortNow = useStableCallback((direction: 1 | -1): void => {
    if (!modelPicker || answering || editingQueued) return;
    const efforts = modelOf(modelPicker.models, modelPicker.model)?.efforts ?? [];
    const next = stepEffort(efforts, effortOn(efforts, modelPicker.effort), direction);
    if (next !== undefined) modelPicker.onEffort(next);
  });
  // A folded box has no editor; open it before the quote lands.
  const citeNow = useStableCallback((quote: Quote, anchor: QuoteSourceAnchor): boolean => {
    if (answering || !configured) return false;
    flushSync(() => collapse.onFocus());
    return editor.current?.insertQuote(quote, anchor) ?? false;
  });
  const mentionDrop = useComposerMentionDrop(mentionAtEnd);
  const isResponding = asked !== null && responding === asked.ask;
  const setAnswers = (f: (answers: Record<string, PendingUserInputDraftAnswer>) => Record<string, PendingUserInputDraftAnswer>, index?: number): void => {
    if (!asked) return;
    setQuestionDrafts({ ask: asked.ask, index: index ?? asked.index, answers: f(asked.answers) });
  };
  const toggleOption = (questionId: string, value: string): boolean => {
    const q = questions.find((x) => x.id === questionId);
    if (!q || isResponding) return false;
    setAnswers((a) => ({ ...a, [questionId]: togglePendingUserInputOptionSelection(q, a[questionId], value) }));
    return true;
  };
  const advanceQuestion = useStableCallback((): void => {
    if (!asked || !progress || isResponding) return;
    if (!progress.isLastQuestion) {
      if (progress.canAdvance) setQuestionDrafts({ ...asked, index: progress.questionIndex + 1 });
      return;
    }
    const answer = sproutAnswer(questions, asked.answers);
    if (!answer || !onAnswer) return;
    setResponding(asked.ask);
    void onAnswer(asked.ask, answer).finally(() => setResponding((r) => (r === asked.ask ? null : r)));
  });

  // A quote's comment editor sends the words the editor holds: its own save has not drawn yet.
  const submit = useStableCallback((alternate: boolean, event?: { preventDefault: () => void }, text: string = prompt, intent: ComposerSubmissionIntent = 'foreground'): boolean => {
    if (answering) {
      event?.preventDefault();
      advanceQuestion();
      return false;
    }
    if (!configured || !(text.trim().length > 0 || attached.length > 0)) return false;
    const now = resolveComposerDispatchMode({ running, alternateModifier: alternate }) === 'now';
    const result = submitComposerDraft({ prompt: text, submissionTarget: 'turn', event, onSend: () => onSend(trimMessageText(text), now, intent) });
    if (result.validationMessage) {
      setInvalidKey(draftKey);
      return false;
    }
    setInvalidKey(null);
    if (!result.didDispatch) return false;
    guard.onSend();
    setHistory({ key: draftKey, position: null });
    return true;
  });

  const walk = (direction: 'backward' | 'forward'): boolean => {
    const step = stepComposerPromptHistory({ direction, entries, position, currentPrompt: prompt });
    if (!step) return false;
    drafts.setPrompt(draftKey, step.prompt);
    setHistory({ key: draftKey, position: step.position });
    // Walking back leaves the caret on the first line, so the next Arrow Up walks on; forward, on the last.
    requestAnimationFrame(() => (direction === 'backward' ? editor.current?.focusAt(0) : editor.current?.focusAtEnd()));
    return true;
  };

  const commandKey = (key: PromptCommandKey, event: KeyboardEvent): boolean => {
    if (menu.onKey(key, event)) return true;
    if (key === 'enter' && answering) {
      if (event.shiftKey || event.repeat) return event.shiftKey ? false : true;
      advanceQuestion();
      return true;
    }
    if (key === 'enter') {
      const intent = composerSubmissionIntentForKey({
        event,
        context: () => ({ ...shortcutContext?.(event.target), composerEmpty: !hasSendableContent && !editingQueued && !answering }),
        isSoftwareKeyboardOpen: false,
        isDraftThread: draft,
        isRunning: running,
      });
      // A key no way of sending is bound to is the box's own, as Shift and Enter's new line is; a held Enter sends once.
      if (intent === null) return event.repeat && !event.shiftKey;
      // An empty box has nothing to send: Enter does what Resume does.
      if (intent === 'foreground' && onResume && !hasSendableContent && !editingQueued) {
        onResume();
        return true;
      }
      submit(intent === 'alternate', event, prompt, intent);
      return true;
    }
    if (key === 'escape' || key === 'tab' || key === 'arrow-right') {
      if (suggestion === null || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return false;
      if (key !== 'escape') return acceptSuggestion();
      if (prompt.length) return false;
      offered.dismiss();
      return true;
    }
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || answering) return false;
    const edge = key === 'arrow-up' ? 'start' : 'end';
    if (editingQueued || !editor.current?.isCaretOnVisualEdge(edge)) return false;
    return walk(key === 'arrow-up' ? 'backward' : 'forward');
  };

  const strip = waits.length ? <WaitsStrip key={draftKey} questions={waits} /> : null;
  if (!configured) {
    return (
      <div className="pb-[calc(var(--dock-inset,env(safe-area-inset-bottom))+0.75rem)]" data-chat-message-box="true">
        {strip}
        <ReadOnlyComposerBar>
          <ReadOnlyComposerLead>
            <LockIcon />
            <span className="truncate">{NOT_CONFIGURED}</span>
          </ReadOnlyComposerLead>
          <ReadOnlyComposerStatus>{off ?? NOT_CONFIGURED_STATUS}</ReadOnlyComposerStatus>
        </ReadOnlyComposerBar>
      </div>
    );
  }

  const notices: ComposerBannerStackItem[] = [...given];
  const limits = usageLimitsItem(conversation, Date.now(), (id) => setDismissed((d) => new Set(d).add(id)));
  if (limits && !dismissed.has(limits.id)) notices.push(limits);
  if (stopRequest.asked) notices.push(runStopItem({ id: turn ?? draftKey, unresponsive: stopRequest.unresponsive, agent }));

  const lengthMessage = invalidKey === draftKey ? getComposerPromptLengthValidationMessage(prompt) : null;
  const placeholder = answering ? 'Type your own answer, or pick a choice above' : planChanges ? 'Say what to change in the plan' : running ? 'Ask a follow-up' : (suggestion ?? `Ask ${agent} anything`);
  const primaryActions = (
    <ComposerPrimaryActions
      canOperateThread
      isRunning={running}
      canInterrupt={running}
      runId={turn}
      isEditingQueuedMessage={editingQueued}
      pendingAction={answering && progress ? { questionIndex: progress.questionIndex, isLastQuestion: progress.isLastQuestion, canAdvance: progress.canAdvance, isComplete: progress.isComplete, isResponding } : null}
      onPreviousPendingQuestion={() => asked && setQuestionDrafts({ ...asked, index: Math.max(0, asked.index - 1) })}
      planChanges={planChanges}
      canResume={onResume !== undefined}
      {...(onResume ? { onResume } : {})}
      isSendBusy={false}
      sendDisabledReason={null}
      hasSendableContent={hasSendableContent}
      preserveComposerFocusOnPointerDown
      onSubmitMessage={(event, alternate) => submit(alternate, event)}
      onInterrupt={() => {
        stopRequest.ask();
        onStop();
      }}
    />
  );

  return (
    <ComposerHandleContext value={handle}>
      <div className="pb-[calc(var(--dock-inset,env(safe-area-inset-bottom))+0.75rem)]" data-chat-message-box="true">
        {answering && asked ? (
          <QuestionPanel questions={questions} answers={asked.answers} questionIndex={asked.index} responding={isResponding} onToggleOption={toggleOption} onAdvance={advanceQuestion} />
        ) : stash.open ? (
          <ComposerStashMenu entries={stash.entries} stashShortcutLabel={stashShortcutLabel()} composerRef={surface} onRestore={stash.restore} onDelete={stash.remove} onClose={stash.close} />
        ) : (
          <>
            {stash.entries.length > 0 ? (
              // The tab tucks under the first notice, or under the box when there is none.
              <div className={cn('mx-3 flex', notices.length > 0 || strip ? '-mb-4' : '-mb-3')}>
                <ComposerStashBadge count={stash.entries.length} menuOpen={false} pulseKey={stash.pulseKey} onToggleMenu={stash.toggleMenu} />
              </div>
            ) : null}
            {strip}
            <ComposerBannerStack items={notices} joined={strip !== null} />
          </>
        )}
        <div ref={mainSurface} data-chat-composer-main-surface="true" data-inline-resting-controls="true">
        <ComposerSurface.Host
          ref={surface}
          onPasteCapture={intake.onPasteCapture}
          onDragEnterCapture={(event) => (intake.dropProps.onDragEnterCapture(event), mentionDrop.props.onDragEnterCapture(event))}
          onDragOverCapture={(event) => (context.dropProps.onDragOverCapture(event), intake.dropProps.onDragOverCapture(event), mentionDrop.props.onDragOverCapture(event))}
          onDragLeaveCapture={(event) => (context.dropProps.onDragLeaveCapture(event), intake.dropProps.onDragLeaveCapture(event), mentionDrop.props.onDragLeaveCapture(event))}
          onDropCapture={(event) => (context.dropProps.onDropCapture(event), intake.dropProps.onDropCapture(event), mentionDrop.props.onDropCapture(event))}
          data-mention-drop={mentionDrop.active || undefined}
          data-file-drop={intake.dragging || context.over || undefined}
          data-chat-composer-surface="true" data-chat-composer-mobile-collapsed={collapse.collapsed ? 'true' : 'false'}>
          {collapse.collapsed ? (
            <CollapsedComposerRow prompt={prompt} placeholder={placeholder} files={answering ? [] : shownFiles} onExpand={collapse.expand}>
              {primaryActions}
            </CollapsedComposerRow>
          ) : null}
          {collapse.collapsed ? (
            <div ref={setRestingHost} className="min-w-0 px-1">
              <div
                ref={resting.attachControls}
                data-chat-composer-resting-controls="true"
                aria-hidden={resting.controlsVisible ? undefined : true}
                inert={resting.controlsVisible ? undefined : true}
                className={cn('relative flex w-max min-w-0 max-w-full items-center gap-1', !resting.controlsVisible && 'invisible')}
              >
                {controls}
              </div>
            </div>
          ) : null}
          <div
            ref={(node) => {
              setMenuAnchor(node);
              const stopObserving = collapse.observeBody(node);
              return () => {
                setMenuAnchor(null);
                stopObserving?.();
              };
            }}
            data-chat-composer-body="true"
            className={collapse.collapsed ? 'hidden' : undefined}
          >
            {answering ? null : <AttachmentTiles files={shownFiles} onRemove={(id) => fileStore.remove(draftKey, id)} onReplace={(id, file) => fileStore.replace(draftKey, id, file)} className="mb-2 px-1 pt-1" />}
            <DeferredComposerCommandMenuLayer open={menu.open} anchor={menuAnchor}>
              <ComposerCommandMenu listId={menu.listId} items={menu.items} isLoading={menu.isLoading} triggerKind={menu.trigger?.kind ?? null} activeItemId={menu.activeItemId} onHighlightedItemChange={menu.highlight} onSelect={menu.select} />
            </DeferredComposerCommandMenuLayer>
            <PromptEditor
              ref={editor}
              draftKey={draftKey}
              answeringQuestion={answering}
              value={answering ? (progress?.customAnswer ?? '') : prompt}
              {...(!answering && caret?.prompt === prompt ? { cursor: caret.cursor } : {})}
              listbox={menu.listbox}
              onQuoteSubmitAndSend={() => submit(false, undefined, editor.current?.readSnapshot().value ?? prompt)}
              onFocus={() => {
                guard.onFocus();
                collapse.onFocus();
              }}
              onBlur={() => {
                guard.onBlur();
                collapse.onBlur();
              }}
              onChange={(change) => {
                menu.onChange(change);
                const { value, textChanged } = change;
                if (!textChanged) return;
                if (!answering) guard.onDraftChange();
                const q = progress?.activeQuestion;
                if (answering && q) setAnswers((a) => ({ ...a, [q.id]: setPendingUserInputCustomAnswer(q, a[q.id], value) }));
                else drafts.setPrompt(draftKey, value);
              }}
              onCommandKeyDown={commandKey}
              placeholder={placeholder}
              roomy={roomy}
              pageKeys={pageKeys}
            />
          </div>
          <ComposerPromptLengthValidation message={lengthMessage} />
          {collapse.collapsed ? null : (
            // Where the controls and the actions do not fit on one line, the actions move under them rather than over them.
            <div className="flex flex-wrap items-center gap-2" data-chat-composer-footer="true">
              <div ref={expanded.attachControls} data-chat-composer-controls="footer" data-chat-composer-footer-controls="true" className="relative flex min-w-0 flex-auto items-center gap-0.5">
                <input {...intake.pickerProps} />
                <Button type="button" variant="ghost-muted" size="icon-sm" aria-label="Attach files" disabled={noFiles} onClick={intake.openPicker} onPointerDown={(event) => event.preventDefault()}>
                  <PaperclipIcon />
                </Button>
                {controls}
              </div>
              {suggestion !== null && !prompt ? (
                // Clicking it keeps the box's focus, as Tab would.
                <button type="button" tabIndex={-1} aria-label="Use suggested prompt" className="inline-flex cursor-pointer rounded" onPointerDown={(event) => event.preventDefault()} onClick={acceptSuggestion}>
                  <Kbd dir="ltr">Tab</Kbd>
                </button>
              ) : null}
              <div data-chat-composer-transition-actions="true" className="ms-auto flex shrink-0 items-center gap-2">{primaryActions}</div>
            </div>
          )}
        </ComposerSurface.Host>
        </div>
        {runsOn ? <RunsOn {...runsOn} /> : null}
      </div>
    </ComposerHandleContext>
  );
}
