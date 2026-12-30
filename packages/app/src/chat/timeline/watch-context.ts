/** How a card in a chat opens the conversation of the run it shows: beside the chat, where the chat has a panel; with none, the card opens it where every page does, in the dock. */
import { createContext } from 'react';

export const WatchCtx = createContext<((conversation: string, item: string) => void) | null>(null);
