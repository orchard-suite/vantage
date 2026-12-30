/**
 * What the sources of an answer need of the chat they are in (VANW-7618):
 * what a tool call answered, a way to show a source beside the chat, and a
 * way to say something in it. And what the numbers in one reply lead to.
 */
import { createContext, use } from 'react';
import type { ShownSource, TurnCites } from './sources.ts';

/** A source shown beside the chat, at the words a fact rests on. */
export interface Peek {
  readonly turn: string;
  readonly index: number;
  readonly says?: string;
  readonly call?: string;
}

export interface SourceActs {
  readonly conversationId: string | null;
  /** What a call of this chat answered; none while it runs, or when it is not here. */
  readonly output: (call: string) => string | undefined;
  readonly open: (source: ShownSource, at?: { readonly says: string; readonly call?: string }) => void;
  /** Sends words as the person's own; none where nobody may write. */
  readonly say?: (words: string) => void;
}

export const SourceActsCtx = createContext<SourceActs>({ conversationId: null, output: () => undefined, open: () => undefined });
/** The source that shows beside the chat now. */
export const PeekedCtx = createContext<Peek | null>(null);
/** What the numbers in the reply being drawn lead to. */
export const TurnCitesCtx = createContext<TurnCites | undefined>(undefined);

export const useSourceActs = (): SourceActs => use(SourceActsCtx);
export const useTurnCites = (): TurnCites | undefined => use(TurnCitesCtx);
export const usePeeked = (): Peek | null => use(PeekedCtx);
