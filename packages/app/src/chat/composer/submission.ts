// upstream: t3code composer.send@26b1b48a743ceaf7d83c5de478b10f87448b4bfd
/**
 * The last check before a draft is sent: a message longer than the hub
 * takes stays in the box with a line that says by how much, and a send the
 * page refuses leaves the draft where it was.
 */
import { MESSAGE_MAX_CHARS } from '../../../../hub/src/sprout/contract.ts';

type ComposerSubmitEvent = { preventDefault: () => void };

interface ComposerSubmissionInput {
  readonly prompt: string;
  /** What the draft answers: a new message to Sprout, or a question Sprout asked. */
  readonly submissionTarget: 'turn' | 'pending-user-input';
}

export function getComposerPromptLengthValidationMessage(prompt: string, locale?: string): string | null {
  const excessCharacters = prompt.trim().length - MESSAGE_MAX_CHARS;
  if (excessCharacters <= 0) return null;
  const excess = excessCharacters.toLocaleString(locale);
  const limit = MESSAGE_MAX_CHARS.toLocaleString(locale);
  return `Message is ${excess} ${excessCharacters === 1 ? 'character' : 'characters'} over the ${limit}-character limit. Shorten or split it before sending.`;
}

export function getComposerSubmissionValidationMessage(options: ComposerSubmissionInput, locale?: string): string | null {
  return options.submissionTarget === 'turn' ? getComposerPromptLengthValidationMessage(options.prompt, locale) : null;
}

// Answering a question responds to what Sprout asked instead of starting a turn, so what
// blocks a send must not block it. Its own connection still does.
export function isComposerSubmissionBlocked(input: { readonly submissionTarget: ComposerSubmissionInput['submissionTarget']; readonly sendDisabledReason: string | null; readonly unavailable: boolean }): boolean {
  return input.submissionTarget === 'pending-user-input' ? input.unavailable : input.sendDisabledReason !== null;
}

export function submitComposerDraft(
  options: ComposerSubmissionInput & {
    readonly event: ComposerSubmitEvent | undefined;
    readonly onSend: (event?: ComposerSubmitEvent) => boolean | void;
    readonly locale?: string;
  },
): { validationMessage: string | null; didDispatch: boolean } {
  const validationMessage = getComposerSubmissionValidationMessage(options, options.locale);
  if (validationMessage) {
    options.event?.preventDefault();
    return { validationMessage, didDispatch: false };
  }

  if (options.onSend(options.event) === false) {
    options.event?.preventDefault();
    return { validationMessage: null, didDispatch: false };
  }
  return { validationMessage: null, didDispatch: true };
}
