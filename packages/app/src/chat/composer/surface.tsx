// upstream: t3code apps/web/src/components/chat/ComposerSurface.tsx@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * The message box's frame: the shell that sets its width, the card that
 * holds the words and controls, and a row under the card for context. The
 * hub's tokens give it its colors; it has no glass of its own.
 */
import type { ComponentProps } from 'react';
import { cn } from '../ui/cn.ts';

function Shell({ contextRow = false, className, ...props }: ComponentProps<'div'> & { contextRow?: boolean }) {
  return <div data-slot="composer-shell" data-context-row={contextRow || undefined} className={cn('group/composer-surface relative isolate mx-auto w-full max-w-(--chat-content-max-width)', className)} {...props} />;
}

function Host({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="composer-host" className={cn('relative z-10 flex w-full flex-col gap-2 rounded-xl border border-line2 bg-raise p-2 shadow-2 focus-within:border-accent data-mention-drop:border-accent data-mention-drop:bg-accent-soft data-file-drop:border-accent data-file-drop:bg-accent-soft', className)} {...props} />;
}

/** A row under the card, for what the next message carries along. */
function ContextStrip({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="composer-context-strip" className={cn('relative flex w-full items-center gap-2 overflow-x-clip px-2 pt-2 text-faint', className)} {...props} />;
}

export const ComposerSurface = { Shell, Host, ContextStrip };
