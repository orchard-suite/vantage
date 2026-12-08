// upstream: t3code apps/web/src/composerHandleContext.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
/** The message box's handle, for a control inside it that gives focus back when it closes. */
import { createContext, use, type RefObject } from 'react';
import type { ChatComposerHandle } from './chat-composer.tsx';

export type ComposerHandleRef = RefObject<ChatComposerHandle | null>;

export const ComposerHandleContext = createContext<ComposerHandleRef | null>(null);

export function useComposerHandleContext(): ComposerHandleRef | null {
  return use(ComposerHandleContext);
}
