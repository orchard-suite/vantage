// upstream: t3code asks.secrets@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * Sprout asks for a secret in a private card: what it is, why, one masked
 * field, Save securely, and Decline. The value goes from the card straight
 * to the hub's sealed store under the name Sprout gave; Sprout and the
 * conversation only ever hold that name. Once answered, or once Sprout no
 * longer waits, the card is one line that says how it ended. T3 Code's
 * reference sources and several fields are not here: the hub's store is
 * the one place a secret goes, and Sprout asks for one value at a time.
 */
import { createContext, use, useId, useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import type { Answer, Ask } from '../../../../hub/src/sprout/contract.ts';
import { Button } from '../ui/button.tsx';
import { CheckIcon, EyeIcon, LockIcon } from '../ui/icons.tsx';
import { Input } from '../ui/input.tsx';
import { WorkLogRow } from './work-log.tsx';
import { useAgentName } from '../state/agent-name.ts';

type SecretAsk = Extract<Ask, { readonly kind: 'secret' }>;

/** The person's answer to a secret ask, taken to the hub: the value to store, or a decline. Each settles when the hub has it, and refuses with its words. */
export interface OnSecret {
  /** The ask Sprout waits on now; any other is no longer asked. */
  readonly waiting: string | undefined;
  readonly save: (ask: string, value: string) => Promise<unknown>;
  readonly decline: (ask: string) => Promise<unknown>;
}

export const SecretAskCtx = createContext<OnSecret | null>(null);

/** How an answered or dropped ask reads in its line. */
export function secretOutcome(answer: Answer | undefined, waiting: boolean): string | null {
  if (answer === undefined) return waiting ? null : 'No longer asked';
  return answer.saved === true ? 'Saved' : 'Declined';
}

export function SecretRequestCard({ id, body, answer }: { readonly id: string; readonly body: SecretAsk; readonly answer: Answer | undefined }) {
  const on = use(SecretAskCtx);
  const outcome = secretOutcome(answer, on?.waiting === id);
  if (outcome !== null || !on) {
    const Icon = answer?.saved === true ? CheckIcon : LockIcon;
    return (
      <div data-row="ask" data-ask-kind="secret">
        <WorkLogRow icon={<Icon className="size-3.5 text-muted" aria-hidden />} label={`${body.label} · ${outcome ?? 'Waiting'}`} />
      </div>
    );
  }
  return <PendingSecretForm id={id} body={body} on={on} />;
}

function PendingSecretForm({ id, body, on }: { readonly id: string; readonly body: SecretAsk; readonly on: OnSecret }) {
  const agent = useAgentName();
  const formId = useId();
  const errorId = useId();
  const privacyId = useId();
  const [value, setValue] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  // Enter and click can both submit before a render.
  const inFlight = useRef(false);
  const describedBy = error !== null ? `${privacyId} ${errorId}` : privacyId;

  const settle = async (go: () => Promise<unknown>, typed: string): Promise<void> => {
    if (inFlight.current) return;
    inFlight.current = true;
    setSubmitting(true);
    setError(null);
    // A password field that leaves the page with text in it can prompt to save a login, so the card empties first; a failure puts the value back.
    setValue('');
    try {
      await go();
    } catch (failure: unknown) {
      setValue(typed);
      setError(failure instanceof Error && failure.message ? failure.message : 'The secret was not saved.');
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  };
  const onSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (!value.trim()) return;
    void settle(() => on.save(id, value), value);
  };
  const toggleRevealed = (): void => {
    const input = field.current;
    const start = input?.selectionStart ?? null;
    const end = input?.selectionEnd ?? null;
    flushSync(() => setRevealed((r) => !r));
    // After a click changes a focused input's type, Chromium moves the caret to the start unless the new type is laid out first.
    input?.getBoundingClientRect();
    input?.setSelectionRange(start, end);
  };

  return (
    <form data-row="ask" data-ask-kind="secret" className="flex min-w-0 flex-col gap-3 rounded-xl border border-line2 bg-raise p-4" onSubmit={onSubmit} autoComplete="off">
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor={formId} className="font-medium text-ink text-s">
          {body.label}
        </label>
        {body.reason.trim() ? <p className="m-0 text-muted text-s wrap-anywhere">{body.reason}</p> : null}
      </div>
      <div className="flex min-w-0 items-center gap-2">
        <Input
          ref={field}
          id={formId}
          nativeInput
          // A masked text field still tells a screen reader its value.
          type={revealed ? 'text' : 'password'}
          font="mono"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          data-1p-ignore
          data-lpignore="true"
          data-bwignore
          value={value}
          disabled={submitting}
          aria-invalid={error !== null || undefined}
          aria-describedby={describedBy}
          onChange={(event) => {
            setValue(event.currentTarget.value);
            setError(null);
          }}
          className="min-w-0 flex-1"
        />
        <Button type="button" size="icon-xs" variant="ghost" aria-label={`Show ${body.label}`} aria-pressed={revealed} disabled={submitting} onMouseDown={(event) => event.preventDefault()} onClick={toggleRevealed}>
          <EyeIcon aria-hidden />
        </Button>
        <Button type="submit" size="sm" disabled={submitting || !value.trim()}>
          Save securely
        </Button>
      </div>
      {error !== null ? (
        <p id={errorId} role="alert" className="m-0 text-bad-ink text-xs">
          {error}
        </p>
      ) : null}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <p id={privacyId} className="m-0 flex min-w-0 grow basis-52 items-center gap-1.5 text-muted text-xs">
          <LockIcon className="size-3.5 shrink-0" aria-hidden />
          {body.replaces ? `Replaces the secret stored as ${body.name}. ${agent} never sees the value.` : `Stored in the hub's sealed store as ${body.name}. ${agent} never sees the value.`}
        </p>
        <Button type="button" size="xs" variant="ghost-muted" className="ms-auto" disabled={submitting} onClick={() => void settle(() => on.decline(id), value)}>
          Decline
        </Button>
      </div>
    </form>
  );
}
