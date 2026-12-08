// upstream: t3code apps/web/src/components/chat/ChatComposer.tsx@5860bfcc94085d5f1496f85ad251960f8606aa6e
/** The box folded on a phone: the draft on one line, which opens the box when tapped, and its send button. */
import type { ReactNode } from 'react';
import { cn } from '../ui/cn.ts';
import { CollapsedComposerPromptPreview } from './prompt-preview.tsx';

export function CollapsedComposerRow({ prompt, placeholder, onExpand, children }: { readonly prompt: string; readonly placeholder: string; readonly onExpand: () => void; readonly children: ReactNode }) {
  const draft = prompt.trim();
  return (
    <div className="flex items-center justify-between gap-2 px-1 py-0.5" data-chat-composer-collapsed-row="true">
      <button
        type="button"
        data-chat-composer-transition-prompt="true"
        className={cn('min-w-0 flex-1 cursor-text truncate bg-transparent p-0 px-1 text-start font-sans text-xl focus:outline-none', draft ? 'text-ink' : 'text-faint')}
        onPointerDown={(event) => event.preventDefault()}
        onClick={onExpand}
        aria-label="Expand composer"
      >
        <span dir="auto" className="block truncate text-start">
          {draft ? <CollapsedComposerPromptPreview prompt={prompt} /> : placeholder}
        </span>
      </button>
      <div data-chat-composer-transition-actions="true" className="flex shrink-0 items-center">
        {children}
      </div>
    </div>
  );
}
