/**
 * What the chat asks the hub to do to the conversation shown, besides a
 * message: stop its turn, work its queue, change its model, level, or persona,
 * answer a held act or a secret, and resume a turn the hub cut short. Each
 * act on the new chat changes only what its first message will start with.
 * A refusal is told as a notice.
 */
import { useMemo, useState } from 'react';
import type { Effort, Rating, Send } from '../../../../hub/src/sprout/contract.ts';
import type { FormMove, FormNow } from '../../../../hub/src/sprout/form-shape.ts';
import type { OfferFacts, OfferPress } from '../../../../hub/src/sprout/offer-shape.ts';
import { useStableCallback } from '../lib/use-stable-callback.ts';
import { canResume, type Conversation } from '../state/conversation.ts';
import { toastManager } from '../ui/toast.tsx';

interface ActsApi {
  send(id: string, what: Send): Promise<unknown>;
  secret(id: string, ask: string, value: string): Promise<unknown>;
  offerFacts(id: string): Promise<OfferFacts>;
  formNow(id: string, form: string): Promise<FormNow>;
}

/** What the new chat's first message starts its conversation with. */
export interface NewChatChoices {
  readonly setModel: (model: string) => void;
  readonly setEffort: (effort: Effort | undefined) => void;
  readonly setPersona: (persona: string) => void;
}

const words = (error: unknown): string => (error instanceof Error && error.message ? error.message : 'Something went wrong.');

export function useConversationActs(input: { readonly shown: string | null; readonly conversation: Conversation | undefined; readonly api: ActsApi; readonly newChat: NewChatChoices; readonly agent: string }) {
  const { shown, api, newChat, agent } = input;
  const tell = (title: string) => (error: unknown) => toastManager.add({ type: 'error', title, description: words(error) });
  const on = <T>(what: (id: string) => Promise<T>): Promise<T | undefined> => (shown === null ? Promise.resolve(undefined) : what(shown));

  const tried = (what: (id: string) => Promise<unknown>, title: string): Promise<unknown> => on(what).catch(tell(title));

  const stop = useStableCallback((): void => void on((id) => api.send(id, { type: 'stop' })).catch(tell('The turn did not stop')));
  const queueAct = (what: 'queue.now' | 'queue.drop', id: string): Promise<unknown> => on((c) => api.send(c, { type: what, id })).catch(tell(what === 'queue.now' ? 'Could not send queued message' : 'Could not remove queued message'));
  const sendQueuedNow = useStableCallback((id: string) => queueAct('queue.now', id));
  const removeQueued = useStableCallback((id: string) => queueAct('queue.drop', id));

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
  // Start on a card that offers work, or putting it away, and what would hold a start now.
  const answerOffer = useStableCallback((id: string, start: OfferPress | null): Promise<unknown> => on((c) => api.send(c, { type: 'offer', offer: id, start })));
  const offerFacts = useStableCallback(() => on((c) => api.offerFacts(c)));
  const offer = useMemo(() => ({ answer: answerOffer, facts: offerFacts }), [answerOffer, offerFacts]);
  // A form of Orrery's in the chat: as they left it, and each change of it.
  const readForm = useStableCallback((form: string) => on((c) => api.formNow(c, form)));
  const moveForm = useStableCallback((form: string, move: FormMove): Promise<unknown> => on((c) => api.send(c, { type: 'form', form, move })));
  const form = useMemo(() => ({ read: readForm, move: moveForm }), [readForm, moveForm]);
  const rate = useStableCallback((turn: string, rating: Rating | null): void => void tried((id) => api.send(id, { type: 'rate', turn, rating }), 'The thumb was not kept'));
  // Another voice for a held draft, and a card of theirs put back: the row that asked shows a refusal.
  const voice = useStableCallback((id: string, to: string): Promise<unknown> => on((c) => api.send(c, { type: 'voice', act: id, to })));
  const undo = useStableCallback((version: number): Promise<unknown> => on((c) => api.send(c, { type: 'tuned.undo', version })));
  const tune = useMemo(() => ({ voice, undo }), [voice, undo]);
  const saveAsked = useStableCallback((ask: string, value: string): Promise<unknown> => on((c) => api.secret(c, ask, value)));
  const declineAsked = useStableCallback((ask: string): Promise<unknown> => on((c) => api.send(c, { type: 'answer', ask, answer: {} })));

  // A Resume on its way is not offered again, so a second press sends nothing.
  const [resuming, setResuming] = useState<string | null>(null);
  const onItsWay = shown !== null && resuming === shown;
  const resumable = shown !== null && canResume(input.conversation) && !onItsWay;
  const resumeTurn = useStableCallback((turn?: string): void => {
    if (shown === null) return;
    const from = shown;
    setResuming(from);
    api.send(from, { type: 'resume', ...(turn ? { turn } : {}) }).then(
      () => setResuming((r) => (r === from ? null : r)),
      (error: unknown) => {
        setResuming((r) => (r === from ? null : r));
        tell('Could not resume the conversation')(error);
      },
    );
  });

  const resume = useStableCallback((): void => resumeTurn());

  // What the person does about the turn a limit cut short (limit-card.tsx).
  const resumeLater = useStableCallback((turn: string, on: boolean): void => void tried((id) => api.send(id, { type: 'resume.later', turn, on }), on ? `${agent} will not resume by itself` : `${agent} still resumes by itself`));
  const dropCut = useStableCallback((turn: string): void => void tried((id) => api.send(id, { type: 'resume.drop', turn }), 'The turn was not put away'));

  return { rate, stop, sendQueuedNow, removeQueued, changeModel, changeEffort, changePersona, act, offer, form, tune, saveAsked, declineAsked, resumable, resume, resuming: onItsWay, resumeTurn, resumeLater, dropCut };
}
