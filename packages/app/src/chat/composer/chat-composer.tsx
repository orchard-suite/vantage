// upstream: t3code composer.send@e970d685347be2ea6cf8ab5715f292b8d9cbd909
/**
 * The message box: the words, kept as a draft for each conversation, and
 * the controls around them. Enter sends; while Sprout answers it queues,
 * and Command or Control with Enter sends now. Arrow Up on the first line
 * of an empty box brings back earlier messages. Notices about the next send
 * and a Stop under way sit above the box. On a hub with no model, a bar
 * that says so stands in the box's place.
 */
import { useImperativeHandle, useMemo, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { trimMessageText, type ConversationMode } from '../../../../hub/src/sprout/contract.ts';
import { useStableCallback } from '../lib/use-stable-callback.ts';
import { openTurn, type Conversation } from '../state/conversation.ts';
import { LockIcon, WarningIcon } from '../ui/icons.tsx';
import { ComposerBannerStack, type ComposerBannerStackItem } from './banner.tsx';
import { alternateModifierHeld, resolveComposerDispatchMode } from './dispatch.ts';
import { composerDrafts, useComposerDraft, type DraftStore } from './draft-store.ts';
import { ConversationModeToggle } from './mode.tsx';
import { ComposerPrimaryActions } from './primary-actions.tsx';
import { PromptEditor, type PageScrollKeys, type PromptCommandKey, type PromptEditorHandle } from './prompt-editor.tsx';
import { buildComposerPromptHistoryEntries, stepComposerPromptHistory, type ComposerPromptHistoryPosition } from './prompt-history.ts';
import { ReadOnlyComposerBar, ReadOnlyComposerLead, ReadOnlyComposerStatus } from './read-only-bar.tsx';
import { runStopItem, useStopRequest } from './stop-notice.tsx';
import { submitComposerDraft } from './submission.ts';

export interface ChatComposerHandle {
  focus(): void;
}

export interface ChatComposerProps {
  readonly ref?: Ref<ChatComposerHandle>;
  /** Whose draft the box holds: a conversation's id, or the new chat's key. */
  readonly draftKey: string;
  readonly conversation: Conversation | undefined;
  /** Whether the hub holds a model credential; with none, the box is a bar that says so. */
  readonly configured: boolean;
  /** The new chat's box is taller. */
  readonly roomy: boolean;
  readonly mode: ConversationMode;
  readonly onMode: (mode: ConversationMode) => void;
  /**
   * Sends the words; `now` stops the answer under way and sends them next. The owner clears the
   * draft as it takes the words, so the box empties in the same draw that shows them sent. False when nothing was sent.
   */
  readonly onSend: (text: string, now: boolean) => boolean | void;
  readonly onStop: () => void;
  readonly onForceStop: () => Promise<unknown>;
  readonly pageKeys?: PageScrollKeys | undefined;
  readonly drafts?: DraftStore;
  /** The box holds a queued message open for editing: a send saves it over the queued one. */
  readonly editingQueued?: boolean;
  /** Command or Control with Shift and Enter: sends the first queued message now. True when the queue took the key. */
  readonly onSteerQueued?: (repeat: boolean) => boolean;
  /** Alt and Arrow Up at the start of the box: opens the last queued message. True when the queue took the key. */
  readonly onEditLatestQueued?: (repeat: boolean) => boolean;
  /** The owner's notices about the next send, above the box's own. */
  readonly notices?: readonly ComposerBannerStackItem[];
  /** Goes on with the last turn, which the hub cut short; offered from an empty box when present. */
  readonly onResume?: (() => void) | undefined;
}

export const NOT_CONFIGURED = 'Sprout has no model to talk to yet';
const NO_NOTICES: readonly ComposerBannerStackItem[] = [];
const NOT_CONFIGURED_STATUS = 'Whoever runs this hub can set one up.';

export function ChatComposer({ ref, draftKey, conversation, configured, roomy, mode, onMode, onSend, onStop, onForceStop, pageKeys, drafts = composerDrafts, editingQueued = false, onSteerQueued, onEditLatestQueued, notices: given = NO_NOTICES, onResume }: ChatComposerProps) {
  const prompt = useComposerDraft(draftKey, drafts).prompt;
  const editor = useRef<PromptEditorHandle>(null);
  useImperativeHandle(ref, () => ({ focus: () => editor.current?.focus() }), []);
  const [history, setHistory] = useState<{ readonly key: string; readonly position: ComposerPromptHistoryPosition | null }>({ key: draftKey, position: null });
  const position = history.key === draftKey ? history.position : null;
  const [invalid, setInvalid] = useState<{ readonly key: string; readonly prompt: string; readonly message: string } | null>(null);
  const [forcing, setForcing] = useState(false);

  const running = conversation?.state === 'working';
  const turn = (conversation && openTurn(conversation)?.id) ?? null;
  const stopRequest = useStopRequest(turn, running);
  const entries = useMemo(() => buildComposerPromptHistoryEntries((conversation?.entries ?? []).flatMap((e) => (e.kind === 'message' && !e.resumes ? [{ id: e.id, text: e.text }] : []))), [conversation?.entries]);
  const hasSendableContent = prompt.trim().length > 0;

  const submit = useStableCallback((alternate: boolean, event?: { preventDefault: () => void }): void => {
    if (!configured || !hasSendableContent) return;
    const now = resolveComposerDispatchMode({ running, alternateModifier: alternate }) === 'now';
    const result = submitComposerDraft({ prompt, submissionTarget: 'turn', event, onSend: () => onSend(trimMessageText(prompt), now) });
    if (result.validationMessage) {
      setInvalid({ key: draftKey, prompt, message: result.validationMessage });
      return;
    }
    setInvalid(null);
    if (!result.didDispatch) return;
    setHistory({ key: draftKey, position: null });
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

  const commandKey = (key: PromptCommandKey, event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (key === 'enter') {
      if (event.shiftKey) return (event.metaKey || event.ctrlKey) && onSteerQueued !== undefined && onSteerQueued(event.repeat);
      // An empty box has nothing to send: Enter does what Resume does.
      if (onResume && !hasSendableContent && !editingQueued && !event.repeat) {
        onResume();
        return true;
      }
      const alternate = alternateModifierHeld(event);
      // The other way of sending, from an empty box while Sprout answers, sends the first queued message now.
      if (alternate && running && !editingQueued && !hasSendableContent && onSteerQueued?.(event.repeat)) return true;
      submit(alternate, event);
      return true;
    }
    if (key === 'arrow-up' && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) return editor.current?.readSnapshot().cursor === 0 && onEditLatestQueued !== undefined && onEditLatestQueued(event.repeat);
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
    const edge = key === 'arrow-up' ? 'start' : 'end';
    if (editingQueued || !editor.current?.isCaretOnVisualEdge(edge)) return false;
    return walk(key === 'arrow-up' ? 'backward' : 'forward');
  };

  const forceStop = (): void => {
    setForcing(true);
    void onForceStop().finally(() => setForcing(false));
  };

  if (!configured) {
    return (
      <div className="pb-[calc(env(safe-area-inset-bottom)+0.75rem)]" data-chat-message-box="true">
        <ReadOnlyComposerBar>
          <ReadOnlyComposerLead>
            <LockIcon />
            <span className="truncate">{NOT_CONFIGURED}</span>
          </ReadOnlyComposerLead>
          <ReadOnlyComposerStatus>{NOT_CONFIGURED_STATUS}</ReadOnlyComposerStatus>
        </ReadOnlyComposerBar>
      </div>
    );
  }

  const notices: ComposerBannerStackItem[] = [...given];
  if (invalid !== null && invalid.key === draftKey && invalid.prompt === prompt) notices.push({ id: 'too-long', variant: 'warning', icon: <WarningIcon />, title: invalid.message });
  if (stopRequest.asked) notices.push(runStopItem({ id: turn ?? draftKey, unresponsive: stopRequest.unresponsive, forcing, onForceStop: forceStop }));

  return (
    <div className="pb-[calc(env(safe-area-inset-bottom)+0.75rem)]" data-chat-message-box="true">
      <ComposerBannerStack items={notices} />
      <div className="relative flex flex-col gap-2 rounded-xl border border-line2 bg-raise p-2 shadow-2 focus-within:border-accent">
        <PromptEditor
          ref={editor}
          value={prompt}
          onChange={(value) => drafts.setPrompt(draftKey, value)}
          onCommandKeyDown={commandKey}
          placeholder={running ? 'Ask a follow-up' : 'Ask Sprout anything'}
          roomy={roomy}
          pageKeys={pageKeys}
        />
        <div className="flex items-center gap-2">
          <ConversationModeToggle mode={mode} onChange={onMode} />
          <div className="ms-auto flex items-center gap-2">
            <ComposerPrimaryActions
              canOperateThread
              isRunning={running}
              canInterrupt={running}
              runId={turn}
              isEditingQueuedMessage={editingQueued}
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
          </div>
        </div>
      </div>
    </div>
  );
}
