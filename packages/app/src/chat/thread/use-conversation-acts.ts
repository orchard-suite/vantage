/**
 * What the chat asks the hub to do to the conversation shown, besides a
 * message: stop its turn, work its queue, change its mode, model, level, or persona,
 * answer a held act or a secret, and resume a turn the hub cut short. Each
 * act on the new chat changes only what its first message will start with.
 * A refusal is told as a notice.
 */
import { useState } from 'react';
import type { ConversationMode, Effort, Send } from '../../../../hub/src/sprout/contract.ts';
import { useStableCallback } from '../lib/use-stable-callback.ts';
import { canResume, type Conversation } from '../state/conversation.ts';
import { toastManager } from '../ui/toast.tsx';

interface ActsApi {
  send(id: string, what: Send): Promise<unknown>;
  secret(id: string, ask: string, value: string): Promise<unknown>;
}

/** What the new chat's first message starts its conversation with. */
export interface NewChatChoices {
  readonly setMode: (mode: ConversationMode) => void;
  readonly setModel: (model: string) => void;
  readonly setEffort: (effort: Effort | undefined) => void;
  readonly setPersona: (persona: string) => void;
}

const words = (error: unknown): string => (error instanceof Error && error.message ? error.message : 'Something went wrong.');

export function useConversationActs(input: { readonly shown: string | null; readonly conversation: Conversation | undefined; readonly api: ActsApi; readonly newChat: NewChatChoices }) {
  const { shown, api, newChat } = input;
  const tell = (title: string) => (error: unknown) => toastManager.add({ type: 'error', title, description: words(error) });
  const on = <T>(what: (id: string) => Promise<T>): Promise<T | undefined> => (shown === null ? Promise.resolve(undefined) : what(shown));

  const stop = useStableCallback((): void => void on((id) => api.send(id, { type: 'stop' })).catch(tell('The turn did not stop')));
  const forceStop = useStableCallback((): Promise<unknown> => on((id) => api.send(id, { type: 'stop', force: true })).catch(tell('The turn did not stop')));
  const queueAct = (what: 'queue.now' | 'queue.drop', id: string): Promise<unknown> => on((c) => api.send(c, { type: what, id })).catch(tell(what === 'queue.now' ? 'Could not send queued message' : 'Could not remove queued message'));
  const sendQueuedNow = useStableCallback((id: string) => queueAct('queue.now', id));
  const removeQueued = useStableCallback((id: string) => queueAct('queue.drop', id));

  const changeMode = useStableCallback((next: ConversationMode): void => {
    if (shown === null) return newChat.setMode(next);
    api.send(shown, { type: 'mode', mode: next }).catch(tell('The mode did not change'));
  });
  const changeModel = useStableCallback((next: string): void => {
    if (shown === null) return newChat.setModel(next);
    api.send(shown, { type: 'model', model: next }).catch(tell('The model did not change'));
  });
  const changeEffort = useStableCallback((next: Effort | null): void => {
    if (shown === null) return newChat.setEffort(next ?? undefined);
    api.send(shown, { type: 'effort', effort: next }).catch(tell('The level did not change'));
  });

  const changePersona = useStableCallback((next: string): void => {
    if (shown === null) return newChat.setPersona(next);
    api.send(shown, { type: 'persona', persona: next }).catch(tell('The persona did not change'));
  });

  // A click on a held act's card: the hub makes or drops that one act, and the card shows what it answers.
  const act = useStableCallback((id: string, go: boolean): Promise<unknown> => on((c) => api.send(c, { type: 'act', act: id, send: go })));
  const saveAsked = useStableCallback((ask: string, value: string): Promise<unknown> => on((c) => api.secret(c, ask, value)));
  const declineAsked = useStableCallback((ask: string): Promise<unknown> => on((c) => api.send(c, { type: 'answer', ask, answer: {} })));

  // A Resume on its way is not offered again, so a second press sends nothing.
  const [resuming, setResuming] = useState<string | null>(null);
  const resumable = shown !== null && canResume(input.conversation) && resuming !== shown;
  const resume = useStableCallback((): void => {
    if (shown === null) return;
    const from = shown;
    setResuming(from);
    api.send(from, { type: 'resume' }).then(
      () => setResuming((r) => (r === from ? null : r)),
      (error: unknown) => {
        setResuming((r) => (r === from ? null : r));
        tell('Could not resume the conversation')(error);
      },
    );
  });

  return { stop, forceStop, sendQueuedNow, removeQueued, changeMode, changeModel, changeEffort, changePersona, act, saveAsked, declineAsked, resumable, resume };
}
