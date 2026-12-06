// upstream: t3code composer.stop@e970d685347be2ea6cf8ab5715f292b8d9cbd909
/**
 * The button at the message box's trailing edge: it sends, queues, or sends
 * now, and while Sprout answers and the box holds nothing to send it is
 * Stop. A Stop that has not landed stays put, disabled, for ten seconds,
 * then can be pressed again; once the answer ends, whatever takes Stop's
 * place ignores clicks for a moment, so a second click meant for Stop never
 * sends.
 */
import { memo, useEffect, useState, type MouseEvent, type PointerEventHandler, type ReactNode } from 'react';
import { CheckIcon, PlayIcon, QueueIcon, SendNowIcon } from '../ui/icons.tsx';
import { cn } from '../ui/cn.ts';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { Button } from '../ui/button.tsx';
import { Spinner } from '../ui/spinner.tsx';
import { Tooltip, TooltipPopup, TooltipTrigger } from '../ui/tooltip.tsx';
import { alternateComposerDispatchAction, isMac, resolveComposerDispatchMode, type ActiveTurnComposerAction } from './dispatch.ts';
import { useAlternateModifier } from './use-alternate-modifier.ts';

export const STOP_PENDING_MAX_MS = 10_000;
// The action that takes Stop's place ignores clicks this long, so repeat Stop clicks can't send.
export const STOP_LANDED_CLICK_GUARD_MS = 500;

/** Where the person stands in the questions Sprout waits on. */
export interface PendingActionState {
  readonly questionIndex: number;
  readonly isLastQuestion: boolean;
  readonly canAdvance: boolean;
  readonly isResponding: boolean;
  readonly isComplete: boolean;
}

export interface ComposerPrimaryActionsProps {
  /** Controls that always sit right before the primary button. */
  readonly children?: ReactNode;
  readonly canOperateThread: boolean;
  readonly isRunning: boolean;
  readonly canInterrupt: boolean;
  /** Sprout waits on answers: the button goes to the next question, or submits them. */
  readonly pendingAction?: PendingActionState | null;
  readonly onPreviousPendingQuestion?: () => void;
  /** Sprout waits on a yes to its plan: words in the box send it back with them as the change asked for. */
  readonly planChanges?: boolean;
  /** The turn a Stop is for: a pending Stop resets when another turn starts. */
  readonly runId?: string | null;
  readonly followUpBehavior?: ActiveTurnComposerAction;
  readonly isSendBusy: boolean;
  readonly sendDisabledReason: string | null;
  readonly hasSendableContent: boolean;
  readonly preserveComposerFocusOnPointerDown?: boolean;
  readonly isEditingQueuedMessage?: boolean;
  /** The last turn was cut short and can go on: an empty box offers Resume in place of Send. */
  readonly canResume?: boolean;
  readonly onResume?: () => void;
  /** The click, and whether it asked for the other way. */
  readonly onSubmitMessage?: (event: MouseEvent<HTMLButtonElement>, alternate: boolean) => void;
  readonly onInterrupt: () => void;
}

export function pendingPrimaryActionLabel(input: { readonly isLastQuestion: boolean; readonly isResponding: boolean; readonly questionIndex: number }): string {
  if (input.isResponding) return 'Submitting...';
  if (!input.isLastQuestion) return 'Next question';
  return input.questionIndex > 0 ? 'Submit answers' : 'Submit answer';
}

const preventPointerFocus: PointerEventHandler<HTMLElement> = (event) => {
  event.preventDefault();
};

type StopPhase = 'pending' | 'timedOut' | 'landed' | null;

export function useStopPhase(input: { runId: string | null; canInterrupt: boolean; canOperateThread: boolean }) {
  const { runId, canInterrupt, canOperateThread } = input;
  const [stopPhase, setStopPhase] = useState<StopPhase>(null);
  const [stopRunId, setStopRunId] = useState(runId);
  if (runId !== null && stopRunId !== runId) {
    setStopRunId(runId);
    setStopPhase(null);
  } else if (canOperateThread) {
    // Losing permission also clears canInterrupt; it does not acknowledge the stop.
    if ((stopPhase === 'pending' || stopPhase === 'timedOut') && !canInterrupt) setStopPhase('landed');
    else if (stopPhase === 'landed' && canInterrupt) setStopPhase(null);
  }
  // Timers that re-enable an unsettled Stop and end the landed click guard.
  useEffect(() => {
    if (stopPhase === 'pending') {
      const timeout = setTimeout(() => setStopPhase('timedOut'), STOP_PENDING_MAX_MS);
      return () => clearTimeout(timeout);
    }
    if (stopPhase === 'landed') {
      const timeout = setTimeout(() => setStopPhase(null), STOP_LANDED_CLICK_GUARD_MS);
      return () => clearTimeout(timeout);
    }
    return undefined;
  }, [stopPhase]);
  return [stopPhase, setStopPhase] as const;
}

function StopGenerationButton({ stopPhase, canOperateThread, preserveComposerFocusOnPointerDown, onStopRequested, onInterrupt }: { stopPhase: StopPhase; canOperateThread: boolean; preserveComposerFocusOnPointerDown: boolean; onStopRequested: () => void; onInterrupt: () => void }) {
  const isStopDisabled = stopPhase === 'pending';
  return (
    <SharedTooltipTrigger
      render={
        <button
          type="button"
          className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-pill bg-bad-ink text-bad-bg shadow-1 transition-colors duration-150 hover:opacity-90 disabled:cursor-default disabled:opacity-64 [&_svg]:pointer-events-none"
          onPointerDown={preserveComposerFocusOnPointerDown ? preventPointerFocus : undefined}
          disabled={!canOperateThread || isStopDisabled}
          onClick={() => {
            if (!canOperateThread || isStopDisabled) return;
            onStopRequested();
            onInterrupt();
          }}
          aria-label={stopPhase === 'pending' ? 'Stopping' : 'Stop generation'}
        />
      }
      label={stopPhase === 'pending' ? 'Stopping…' : 'Interrupt'}
    >
      <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
        <rect x="2" y="2" width="8" height="8" rx="1.5" />
      </svg>
    </SharedTooltipTrigger>
  );
}

export const ComposerPrimaryActions = memo(function ComposerPrimaryActions({
  children,
  canOperateThread,
  isRunning,
  canInterrupt,
  pendingAction = null,
  onPreviousPendingQuestion,
  planChanges = false,
  runId = null,
  followUpBehavior = 'queue',
  isSendBusy,
  sendDisabledReason,
  hasSendableContent,
  preserveComposerFocusOnPointerDown = false,
  isEditingQueuedMessage = false,
  canResume = false,
  onResume,
  onSubmitMessage,
  onInterrupt,
}: ComposerPrimaryActionsProps) {
  const [stopPhase, setStopPhase] = useStopPhase({ runId, canInterrupt, canOperateThread });
  const pointerFocusProps = preserveComposerFocusOnPointerDown ? { onPointerDown: preventPointerFocus } : undefined;
  const alternateHeld = useAlternateModifier();
  const mode = isEditingQueuedMessage ? 'auto' : resolveComposerDispatchMode({ running: isRunning, activeTurnDefault: followUpBehavior, alternateModifier: alternateHeld });
  const alternateAction = alternateComposerDispatchAction(followUpBehavior);
  const isSendDisabled = !canOperateThread || sendDisabledReason !== null;

  const renderStopGenerationButton = () => <StopGenerationButton key="interrupt" stopPhase={stopPhase} canOperateThread={canOperateThread} preserveComposerFocusOnPointerDown={preserveComposerFocusOnPointerDown} onStopRequested={() => setStopPhase('pending')} onInterrupt={onInterrupt} />;

  if (pendingAction) {
    return (
      <div className="flex items-center justify-end gap-2">
        {pendingAction.questionIndex > 0 ? (
          <Button size="sm" variant="outline" {...pointerFocusProps} onClick={onPreviousPendingQuestion} disabled={pendingAction.isResponding}>
            Previous
          </Button>
        ) : null}
        {children}
        <button
          type="button"
          className="h-8 cursor-pointer rounded-pill bg-accent px-4 font-medium text-on-accent text-s shadow-bevel transition-colors duration-150 hover:bg-accent-hover disabled:pointer-events-none disabled:bg-hover disabled:text-faint disabled:shadow-none sm:h-7"
          {...pointerFocusProps}
          onClick={(event) => {
            if (stopPhase === 'landed') {
              event.preventDefault();
              return;
            }
            onSubmitMessage?.(event, false);
          }}
          disabled={!canOperateThread || pendingAction.isResponding || (pendingAction.isLastQuestion ? !pendingAction.isComplete : !pendingAction.canAdvance)}
        >
          {pendingPrimaryActionLabel(pendingAction)}
        </button>
        {canInterrupt || stopPhase === 'pending' || stopPhase === 'timedOut' ? renderStopGenerationButton() : null}
      </div>
    );
  }

  if ((canInterrupt || stopPhase === 'pending' || stopPhase === 'timedOut') && !hasSendableContent && !isEditingQueuedMessage) {
    return (
      <>
        {children}
        {renderStopGenerationButton()}
      </>
    );
  }

  const showResume = canResume && !hasSendableContent && !isEditingQueuedMessage;
  const submitLabel = showResume ? 'Resume conversation' : planChanges && hasSendableContent ? 'Request changes to the plan' : isEditingQueuedMessage ? 'Update queued message' : mode === 'queue' ? 'Queue message' : mode === 'now' ? 'Send now' : 'Submit message';
  const submitStatus = sendDisabledReason ?? (isSendBusy ? (isEditingQueuedMessage ? 'Updating queued message' : 'Submitting message') : null);
  const modifier = isMac() ? '⌘' : 'Ctrl';
  const dispatchTooltip = alternateAction === 'queue' ? `Click to send now, ${modifier}-click to queue` : `Click to queue, ${modifier}-click to send now`;
  const submitTooltip = submitStatus ?? (isRunning && !isEditingQueuedMessage ? dispatchTooltip : submitLabel);

  const sendButton = (
    <button
      type="button"
      className="flex size-8 items-center justify-center rounded-pill bg-accent text-on-accent shadow-bevel transition-colors duration-150 enabled:cursor-pointer hover:bg-accent-hover disabled:pointer-events-none disabled:bg-hover disabled:text-faint disabled:shadow-none [&_svg]:pointer-events-none"
      {...pointerFocusProps}
      onClick={(event) => {
        if (stopPhase === 'landed') {
          event.preventDefault();
          return;
        }
        if (showResume) onResume?.();
        else onSubmitMessage?.(event, isMac() ? event.metaKey : event.ctrlKey);
      }}
      disabled={isSendBusy || isSendDisabled || (!hasSendableContent && !showResume)}
      aria-label={submitStatus ?? submitLabel}
      aria-busy={isSendBusy || undefined}
    >
      {isSendBusy ? (
        <Spinner size="sm" aria-hidden="true" />
      ) : showResume ? (
        <PlayIcon className="size-4" />
      ) : isEditingQueuedMessage ? (
        <CheckIcon className="size-4" />
      ) : mode === 'queue' ? (
        <QueueIcon className="size-4" />
      ) : mode === 'now' ? (
        <SendNowIcon className="size-4" />
      ) : (
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
          <path d="M7 11.5V2.5M7 2.5L3 6.5M7 2.5L11 6.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </button>
  );

  return (
    <>
      {children}
      <Tooltip key="submit">
        <TooltipTrigger render={<span className={cn('inline-flex')} />}>{sendButton}</TooltipTrigger>
        <TooltipPopup>{submitTooltip}</TooltipPopup>
      </Tooltip>
      {stopPhase === 'pending' || stopPhase === 'timedOut' ? renderStopGenerationButton() : null}
    </>
  );
});
