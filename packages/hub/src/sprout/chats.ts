/**
 * Where a conversation's message, its person's stop, and their answers go:
 * to the host that runs it (ORC-0063, ORC-0077). Vantage runs no chat of its
 * own: every conversation runs in a sandbox on the shared host, or on a
 * machine of its person's. A host's agent takes a stop and its person's
 * answers; its model and its mode are read back at its next start.
 */
import type { AppContext } from '../context.ts';
import type { Answer } from './contract.ts';
import { advance, answerHosted, interruptHosted } from './hosted.ts';

/** What reaches a running conversation. A stop with `unless` spares the turn that works on that message: it is the one sent now. */
export type Control = { readonly kind: 'stop'; readonly unless?: string } | { readonly kind: 'answer'; readonly ask: string; readonly answer: Answer };

export interface SproutChats {
  /** A message of this conversation waits: its host hears of it now. */
  wake(conversationId: string): Promise<void>;
  /** Hands a stop or an answer to the host that runs the conversation. */
  control(conversationId: string, c: Control): Promise<void>;
}

export function hostedChats(ctx: AppContext): SproutChats {
  return {
    wake: (id) => advance(ctx, id),
    control: (id, c) => (c.kind === 'stop' ? interruptHosted(ctx, id, c.unless) : answerHosted(ctx, id, c.ask, c.answer)),
  };
}
