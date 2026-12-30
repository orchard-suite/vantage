/**
 * The details card as the chat view holds it: the canvas it measures, the
 * room the chat lane makes for it, the header's toggle, the card, and the
 * key that shows and hides it. A side chat in its pane has none.
 */
import { useState, type CSSProperties, type ReactNode } from 'react';
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { shortcutLabelFor } from '../keys/keys.ts';
import type { ChatShortcutCommands } from '../keys/use-chat-shortcuts.ts';
import type { Conversation } from '../state/conversation.ts';
import { createDetailsHandle, ThreadDetailsToggle, toggleDetails, useDetailsCanvas } from './details-card.tsx';
import { ThreadDetailsPanel } from './details-panel.tsx';

export interface ThreadDetails {
  readonly setCanvas: (canvas: HTMLDivElement | null) => void;
  readonly canvasStyle: CSSProperties | undefined;
  readonly toggle: ReactNode;
  readonly card: ReactNode;
  readonly commands: ChatShortcutCommands;
}

export function useThreadDetails({ shown, conversation, off, onOpen, onShowRun }: { readonly shown: string | null; readonly conversation: Conversation | undefined; readonly off: boolean; readonly onOpen: (summary: ConversationSummary) => void; /** Shows the card of a run this chat started, by its item's page. */ readonly onShowRun: (href: string) => void }): ThreadDetails {
  const [canvas, setCanvas] = useState<HTMLDivElement | null>(null);
  const [handle] = useState(createDetailsHandle);
  const id = off ? null : shown;
  const details = useDetailsCanvas(off ? null : canvas, id);
  return {
    setCanvas,
    canvasStyle: details.laneEndInset > 0 ? ({ '--chat-lane-end-inset': `${details.laneEndInset}px` } as CSSProperties) : undefined,
    toggle: id === null ? null : <ThreadDetailsToggle conversationId={id} mode={details.mode} handle={handle} shortcut={shortcutLabelFor('threadPanel.toggle')} />,
    card: id === null ? null : <ThreadDetailsPanel conversationId={id} conversation={conversation} canvas={details} handle={handle} onOpen={onOpen} onShowRun={onShowRun} />,
    commands: {
      'threadPanel.toggle': ({ event }) => {
        if (id === null) return false;
        if (event.repeat) return;
        toggleDetails(id, details.mode);
      },
    },
  };
}
