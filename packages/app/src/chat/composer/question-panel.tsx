// upstream: t3code asks.questions@0aa73de7a841c1bdd6dc64141f893f20e37b956a
/**
 * The question Sprout waits on, in a card above the message box: its
 * header, the question, and its choices, one question at a time. A choice
 * picked from a single choice moves to the next question by itself; the
 * box below takes the person's own words instead. Digits 1 to 9 pick a
 * choice while the focus is not in a field; in the message box, where a
 * bare digit types, Option or Alt with the digit picks it, and the badges
 * say so.
 */
import { memo, useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react';
import { isMac } from './dispatch.ts';
import { ChatMarkdown } from '../markdown/chat-markdown.tsx';
import { useStableCallback } from '../lib/use-stable-callback.ts';
import { cn } from '../ui/cn.ts';
import { CheckIcon, ChevronDownIcon } from '../ui/icons.tsx';
import { Collapsible, CollapsiblePanel, CollapsibleTrigger, Kbd } from '../ui/small.tsx';
import { derivePendingUserInputProgress, type PendingQuestion } from './pending-questions.ts';
import type { PendingUserInputDraftAnswer } from './pending-user-input.ts';

export interface QuestionPanelProps {
  readonly questions: readonly PendingQuestion[];
  readonly answers: Record<string, PendingUserInputDraftAnswer>;
  readonly questionIndex: number;
  readonly responding: boolean;
  /** False when the choice could not be taken; the panel then neither picks it nor moves on. */
  readonly onToggleOption: (questionId: string, optionValue: string) => boolean;
  readonly onAdvance: () => void;
}

/** How long a picked single choice shows before the next question. */
const ADVANCE_MS = 200;

/** Whether the focus is in this conversation's message box, not a side chat's. */
function isAnswerBox(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[data-side-chat-pane]') === null && target.closest('[data-testid="composer-editor"]') !== null;
}

function subscribeToFocus(onChange: () => void): () => void {
  document.addEventListener('focusin', onChange);
  document.addEventListener('focusout', onChange);
  return () => {
    document.removeEventListener('focusin', onChange);
    document.removeEventListener('focusout', onChange);
  };
}

const answerBoxFocused = (): boolean => isAnswerBox(document.activeElement);

/**
 * The digit a key picks from the message box: Option or Alt with it, and
 * Control with it on a Mac, read from the key's place so a layout's own
 * character does not matter. The number pad is left out, since Alt with
 * it types a character on Windows; on a Mac, Option with a digit that
 * types a printable character keeps typing it.
 */
export function answerBoxShortcutDigit(event: Pick<KeyboardEvent, 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'key' | 'code'>, mac: boolean): number {
  if (event.metaKey || event.shiftKey) return Number.NaN;
  const optionDigit = event.altKey && !event.ctrlKey;
  const controlDigit = event.ctrlKey && !event.altKey && mac;
  if (!optionDigit && !controlDigit) return Number.NaN;
  if (optionDigit && mac && /^[!-/:-~]$/.test(event.key)) return Number.NaN;
  const match = /^Digit([1-9])$/.exec(event.code);
  return match ? Number(match[1]) : Number.NaN;
}

function isEditable(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select, [contenteditable="true"]') !== null);
}

export const QuestionPanel = memo(function QuestionPanel({ questions, answers, questionIndex, responding, onToggleOption, onAdvance }: QuestionPanelProps) {
  const advanceTimer = useRef<number | null>(null);
  const advance = useStableCallback(onAdvance);
  const [optimistic, setOptimistic] = useState<{ readonly questionId: string; readonly optionValue: string } | null>(null);
  const [collapsedId, setCollapsedId] = useState<string | null>(null);
  const progress = derivePendingUserInputProgress(questions, answers, questionIndex);
  const active = progress.activeQuestion;
  const typed = progress.customAnswer.trim().length > 0;
  const picked = active?.options.map((option) => !typed && progress.selectedOptionValues.includes(option.label));
  const collapsed = collapsedId !== null && collapsedId === active?.id;

  if (optimistic && active && !active.multiSelect && (optimistic.questionId !== active.id || (!typed && progress.selectedOptionValues.includes(optimistic.optionValue)))) setOptimistic(null);

  // A pending move to the next question ends when the question changes, the answer goes, or the card closes.
  useEffect(() => {
    const clear = (): void => {
      if (advanceTimer.current !== null) window.clearTimeout(advanceTimer.current);
      advanceTimer.current = null;
    };
    if (responding || active?.id === undefined) clear();
    return clear;
  }, [active?.id, responding]);

  const choose = (questionId: string, optionValue: string): void => {
    if (responding) return;
    if (active?.multiSelect) {
      onToggleOption(questionId, optionValue);
      return;
    }
    if (!onToggleOption(questionId, optionValue)) return;
    setOptimistic({ questionId, optionValue });
    if (advanceTimer.current !== null) window.clearTimeout(advanceTimer.current);
    advanceTimer.current = window.setTimeout(() => {
      advanceTimer.current = null;
      advance();
    }, ADVANCE_MS);
  };
  const chooseByDigit = useEffectEvent(choose);

  // How many options a digit answers now; the message box leaves those digits to the question (data-pending-user-input-options).
  const shortcutOptionCount = active && !responding && !collapsed ? Math.min(active.options.length, 9) : 0;
  const inAnswerBox = useSyncExternalStore(subscribeToFocus, answerBoxFocused, () => false);
  const badgePrefix = shortcutOptionCount > 0 && inAnswerBox ? (isMac() ? '⌥' : 'Alt+') : '';

  useEffect(() => {
    if (!active || shortcutOptionCount === 0) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented) return;
      let digit: number;
      if (isAnswerBox(event.target)) digit = answerBoxShortcutDigit(event, isMac());
      else {
        if (event.metaKey || event.ctrlKey || event.altKey || isEditable(event.target)) return;
        if (event.target instanceof HTMLElement && event.target.closest('[role="dialog"], [aria-modal="true"], [role="menu"], [role="combobox"], [data-slot$="popup"]')) return;
        digit = Number.parseInt(event.key, 10);
      }
      const option = Number.isNaN(digit) || digit < 1 || digit > 9 ? undefined : active.options[digit - 1];
      if (!option) return;
      event.preventDefault();
      if (!event.repeat) chooseByDigit(active.id, option.label);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active, shortcutOptionCount]);

  if (!active) return null;
  return (
    <div data-composer-banner-stack="true" className="mx-3 -mb-3 flex flex-col">
      <Collapsible open={!collapsed} onOpenChange={(open) => setCollapsedId(open ? null : active.id)} className="rounded-t-xl border border-b-0 border-line2 bg-raise pb-3 text-s" data-pending-question={active.id}
        data-pending-user-input-options={shortcutOptionCount > 0 ? shortcutOptionCount : undefined}
      >
        <CollapsibleTrigger
          render={<button type="button" />}
          title={collapsed ? 'Show the question and its options' : 'Hide the question and its options'}
          className="flex w-full min-w-0 cursor-pointer items-center gap-2 px-4 py-1.5 text-left outline-none focus-visible:ring-1 focus-visible:ring-focus"
        >
          <span className={cn('min-w-0 text-muted', collapsed ? 'max-w-1/2 truncate' : 'wrap-anywhere')}>{active.header}</span>
          {collapsed ? <span className="min-w-0 flex-1 truncate text-ink">{active.question || active.header}</span> : <span className="flex-1" />}
          {questions.length > 1 ? (
            <span className="text-faint tabular-nums">
              {progress.questionIndex + 1}/{questions.length}
            </span>
          ) : null}
          <ChevronDownIcon className={cn('size-3.5 text-muted transition-transform duration-150', collapsed ? '' : 'rotate-180')} />
        </CollapsibleTrigger>
        <CollapsiblePanel>
          <div className="max-h-[40vh] overflow-y-auto ps-5.5 pe-4 pb-1 wrap-anywhere">
            {active.question ? <ChatMarkdown text={active.question} lineBreaks className="pt-0.5 text-ink" /> : null}
            <div role="group" aria-label={active.question || active.header} className="-ms-1.5 mt-1.5">
              {active.options.map((option, index) => {
                const value = option.label;
                const on = (optimistic?.questionId === active.id && optimistic.optionValue === value) || picked?.[index] === true;
                return (
                  <button
                    key={`${active.id}:${value}`}
                    type="button"
                    aria-pressed={on}
                    disabled={responding}
                    onClick={() => choose(active.id, value)}
                    className={cn(
                      'group flex w-full items-start gap-2.5 rounded-md bg-transparent py-1.5 ps-1.5 text-left outline-none transition-colors duration-150 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-focus',
                      on ? 'text-ink' : 'text-muted hover:bg-hover',
                      responding ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
                    )}
                  >
                    <span className="pointer-events-none flex h-5 shrink-0 items-center">{active.multiSelect ? <CheckMark checked={on} /> : <OptionRadio checked={on} />}</span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="font-medium">{option.label}</span>
                      {option.description && option.description !== option.label ? <span className="text-faint text-xs">{option.description}</span> : null}
                    </span>
                    {index < 9 ? (
                      <span className="flex h-5 min-w-6 shrink-0 items-center justify-end">
                        <Kbd>{`${badgePrefix}${index + 1}`}</Kbd>
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        </CollapsiblePanel>
      </Collapsible>
    </div>
  );
});

// Drawn rather than a radio group's Radio: a group's arrow keys pick choices, and would set off the single choice's move to the next question.
function OptionRadio({ checked }: { readonly checked: boolean }) {
  return <span aria-hidden className={cn('relative inline-flex size-4 shrink-0 items-center justify-center rounded-full border', checked ? 'border-accent bg-accent before:size-1.5 before:rounded-full before:bg-on-accent' : 'border-line2 bg-raise')} />;
}

function CheckMark({ checked }: { readonly checked: boolean }) {
  return <span aria-hidden className={cn('inline-flex size-4 shrink-0 items-center justify-center rounded-sm border', checked ? 'border-accent bg-accent text-on-accent' : 'border-line2 bg-raise')}>{checked ? <CheckIcon className="size-3" /> : null}</span>;
}
