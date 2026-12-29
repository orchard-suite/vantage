/** Whether a prompt drawn here is the block with its buttons: true in the hub's own pages, false in a pane of another app, where nothing answers them. */
import { createContext, use } from 'react';

export const PromptsContext = createContext(false);
export const usePromptsHere = (): boolean => use(PromptsContext);
