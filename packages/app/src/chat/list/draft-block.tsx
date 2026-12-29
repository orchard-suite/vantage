// upstream: t3code sidebar.drafts@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * Unsent words in the list. A new chat's draft is a card at the top: its
 * first words, the space it is for, a click that opens it, and a button that
 * discards it, which the undo notice can bring back. A conversation with words in its box not
 * sent yet shows a pen on its row.
 */
import { useSyncExternalStore } from 'react';
import { composerDrafts, NEW_CHAT_DRAFT_KEY, useComposerDraft, type DraftStore } from '../composer/draft-store.ts';
import { cn } from '../ui/cn.ts';
import { CloseIcon, SquarePenIcon } from '../ui/icons.tsx';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { useChatSpace } from '../start/spaces.ts';
import type { UndoStore } from './undo.ts';

/** The first words of a draft on one line. */
export function draftPreview(prompt: string, max = 120): string {
  const line = prompt.replace(/\s+/g, ' ').trim();
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

/** The conversations whose box holds words not sent, the new chat's left out. */
export function useDraftKeys(from: DraftStore = composerDrafts): ReadonlySet<string> {
  const keys = useSyncExternalStore(
    from.subscribe,
    () => from.keys().join('\n'),
    () => '',
  );
  return new Set(keys.split('\n').filter((k) => k !== '' && k !== NEW_CHAT_DRAFT_KEY));
}

/** Discards a draft, and offers to bring it back. */
export function discardDraft(key: string, undo: UndoStore, from: DraftStore = composerDrafts): void {
  const { prompt, space } = from.read(key);
  from.clear(key);
  undo.show('Discarded', [`draft:${key}`], async () => {
    from.setPrompt(key, prompt);
    from.setSpace(key, space ?? null);
  });
}

export function DraftBlock({ open, onOpen, undo, from = composerDrafts }: { readonly open: boolean; readonly onOpen: () => void; readonly undo: UndoStore; readonly from?: DraftStore }) {
  const draft = useComposerDraft(NEW_CHAT_DRAFT_KEY, from);
  const preview = draftPreview(draft.prompt);
  const space = useChatSpace(draft.space);
  if (!preview) return null;
  return (
    <div className={cn('group relative mb-1 shrink-0 rounded-m border border-dashed border-line bg-raise', open && 'border-accent bg-accent-soft')} data-draft-block>
      <button type="button" className="flex w-full min-w-0 cursor-pointer flex-col gap-0.5 border-0 bg-transparent px-2.5 py-1.5 text-left font-sans" aria-label="Unsent draft" onClick={onOpen}>
        <span className="flex items-center gap-1.5 text-muted text-xs">
          <SquarePenIcon className="size-3" />
          <span className="truncate pr-5">{space ? `Unsent draft in ${space.name}` : 'Unsent draft'}</span>
        </span>
        <span className="block truncate pr-5 text-ink text-s">{preview}</span>
      </button>
      <SharedTooltipTrigger
        render={<button type="button" aria-label="Discard draft" className="absolute top-1 right-1 inline-flex size-5 cursor-pointer items-center justify-center rounded-xs border-0 bg-transparent text-muted opacity-0 transition-opacity duration-(--d-1) hover:bg-hover hover:text-ink focus-visible:opacity-100 group-hover:opacity-100" onClick={() => discardDraft(NEW_CHAT_DRAFT_KEY, undo, from)} />}
        label="Discard draft"
      >
        <CloseIcon className="size-3" />
      </SharedTooltipTrigger>
    </div>
  );
}
