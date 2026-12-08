// upstream: t3code apps/web/src/components/chat/ChatComposer.tsx@26b1b48a743ceaf7d83c5de478b10f87448b4bfd
/** The box folded on a phone: the draft on one line, after a chip for its files, which opens the box when tapped, and its send button. */
import type { ReactNode } from 'react';
import { cn } from '../ui/cn.ts';
import { PaperclipIcon } from '../ui/icons.tsx';
import type { ShownFile } from './attachment-strip.tsx';
import { CollapsedComposerPromptPreview } from './prompt-preview.tsx';

export function CollapsedComposerRow({ prompt, placeholder, files = [], onExpand, children }: { readonly prompt: string; readonly placeholder: string; readonly files?: readonly ShownFile[]; readonly onExpand: () => void; readonly children: ReactNode }) {
  const draft = prompt.trim();
  const filed = files.length === 0 ? null : files.length === 1 ? files[0]!.name : `${files.length} files`;
  return (
    <div className="flex items-center justify-between gap-2 px-1 py-0.5" data-chat-composer-collapsed-row="true">
      <button
        type="button"
        data-chat-composer-transition-prompt="true"
        className={cn('flex min-w-0 flex-1 cursor-text items-center gap-2 bg-transparent p-0 px-1 text-start font-sans text-xl focus:outline-none', draft ? 'text-ink' : 'text-faint')}
        onPointerDown={(event) => event.preventDefault()}
        onClick={onExpand}
        aria-label="Expand composer"
      >
        {filed ? (
          <span className="inline-flex max-w-40 shrink-0 items-center gap-1 rounded-s border border-line bg-raise px-1.5 text-muted text-s" data-collapsed-files="true">
            <PaperclipIcon className="size-3.5 shrink-0" />
            <span className="truncate">{filed}</span>
          </span>
        ) : null}
        {draft || !filed ? (
          <span dir="auto" className="block min-w-0 truncate text-start">
            {draft ? <CollapsedComposerPromptPreview prompt={prompt} /> : placeholder}
          </span>
        ) : null}
      </button>
      <div data-chat-composer-transition-actions="true" className="flex shrink-0 items-center">
        {children}
      </div>
    </div>
  );
}
