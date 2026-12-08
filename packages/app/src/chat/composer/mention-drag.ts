// upstream: t3code composer.mentions@5860bfcc94085d5f1496f85ad251960f8606aa6e
// upstream: t3code apps/web/src/components/chat/composerMentionDrag.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * A hub thing dragged onto the message box lands as a mention at the end
 * of the draft. A link to a hub page in the chat carries its mention under
 * its own drag type, the way T3's file tree carries a path, so the editor
 * never takes the drop as a pasted link. Sprout has no files or pull
 * requests, so T3's pull request payload is not read here.
 */
import { useEffect, useState, type DragEvent as ReactDragEvent } from 'react';
import { mentionAddressOfHref, mentionSource } from './menu-items.ts';

export const COMPOSER_MENTION_DRAG_TYPE = 'application/x-vantage-composer-mention';

/** The words a drag of this link mentions, or null when the link is to no hub thing. */
export function composerMentionFromHref(href: string): string | null {
  const address = mentionAddressOfHref(href);
  return address === null ? null : mentionSource(address);
}

export function dataTransferHasComposerMention(types: ReadonlyArray<string>): boolean {
  return types.includes(COMPOSER_MENTION_DRAG_TYPE);
}

interface ComposerMentionDragTransfer {
  readonly types: ReadonlyArray<string>;
  getData(format: string): string;
  dropEffect: string;
}

interface ComposerMentionDragEvent {
  readonly dataTransfer: ComposerMentionDragTransfer;
  readonly nativeEvent: { stopPropagation(): void };
  preventDefault(): void;
  stopPropagation(): void;
}

export interface ComposerMentionDropHost {
  insertMentionAtEnd(text: string): boolean;
  setDragActive(active: boolean): void;
  onInsertRejected(): void;
}

interface ComposerMentionDragHandlers {
  onDragEnter(event: ComposerMentionDragEvent): void;
  onDragOver(event: ComposerMentionDragEvent): void;
  onDrop(event: ComposerMentionDragEvent): void;
}

export function makeComposerMentionDragHandlers(host: ComposerMentionDropHost): ComposerMentionDragHandlers {
  // Stop native propagation so the editor cannot process claimed drags.
  const claim = (event: ComposerMentionDragEvent): boolean => {
    if (!dataTransferHasComposerMention(event.dataTransfer.types)) return false;
    event.preventDefault();
    event.stopPropagation();
    event.nativeEvent.stopPropagation();
    return true;
  };
  return {
    onDragEnter(event) {
      if (claim(event)) host.setDragActive(true);
    },
    onDragOver(event) {
      if (!claim(event)) return;
      // A link drag allows "link" and "copy"; any effect it does not allow cancels the drop.
      event.dataTransfer.dropEffect = 'copy';
      host.setDragActive(true);
    },
    onDrop(event) {
      if (!claim(event)) return;
      host.setDragActive(false);
      const mention = event.dataTransfer.getData(COMPOSER_MENTION_DRAG_TYPE);
      if (mention.length === 0) return;
      if (!host.insertMentionAtEnd(`${mention} `)) host.onInsertRejected();
    },
  };
}

/** The box's drop target for a mention: the capture handlers for its card, and whether a drag is over it now. */
export function useComposerMentionDrop(insertMentionAtEnd: (text: string) => boolean): {
  readonly active: boolean;
  readonly props: {
    readonly onDragEnterCapture: (event: ReactDragEvent<HTMLElement>) => void;
    readonly onDragOverCapture: (event: ReactDragEvent<HTMLElement>) => void;
    readonly onDragLeaveCapture: (event: ReactDragEvent<HTMLElement>) => void;
    readonly onDropCapture: (event: ReactDragEvent<HTMLElement>) => void;
  };
} {
  const [active, setActive] = useState(false);
  const handlers = makeComposerMentionDragHandlers({ insertMentionAtEnd, setDragActive: setActive, onInsertRejected: () => undefined });
  // Escape can cancel a drag with no dragleave; the window's dragend clears the highlight.
  useEffect(() => {
    if (!active) return;
    const end = () => setActive(false);
    window.addEventListener('dragend', end);
    window.addEventListener('drop', end);
    return () => {
      window.removeEventListener('dragend', end);
      window.removeEventListener('drop', end);
    };
  }, [active]);
  return {
    active,
    props: {
      onDragEnterCapture: (event) => handlers.onDragEnter(event),
      onDragOverCapture: (event) => handlers.onDragOver(event),
      onDragLeaveCapture: (event) => {
        if (!dataTransferHasComposerMention(event.dataTransfer.types)) return;
        event.stopPropagation();
        const next = event.relatedTarget;
        if (next instanceof Node && event.currentTarget.contains(next)) return;
        setActive(false);
      },
      onDropCapture: (event) => handlers.onDrop(event),
    },
  };
}
