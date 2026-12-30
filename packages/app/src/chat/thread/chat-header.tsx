// upstream: t3code thread.header@9133a6ed9d5a6e6481f7f9ede2f1505c2a3272b6
/**
 * The chat's header: the conversation's title and what a person can do with
 * the conversation. A click on the title opens its menu; a double click
 * renames it in place. The new chat has a plain heading and no menu.
 */
import { useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { copyChatLink } from '../lib/chat-link.ts';
import { ChevronDownIcon } from '../ui/icons.tsx';
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from '../ui/menu.tsx';
import { toastManager } from '../ui/toast.tsx';

/** What a rename came to: a new title to save, an empty one to refuse, or nothing to do. */
export function resolveRenameCommit(input: { readonly title: string; readonly originalTitle: string }): { readonly action: 'commit'; readonly title: string } | { readonly action: 'reject-empty' } | { readonly action: 'noop' } {
  const trimmed = input.title.trim();
  if (trimmed.length === 0) return { action: 'reject-empty' };
  if (trimmed === input.originalTitle) return { action: 'noop' };
  return { action: 'commit', title: trimmed };
}

export interface ChatHeaderProps {
  /** The conversation shown; none is the new chat. */
  readonly conversationId: string | null;
  readonly title: string;
  /** Saves a new title; a refusal rejects with the hub's words. */
  readonly onRename: (title: string) => Promise<unknown>;
  readonly onNew: () => void;
  /** Asks to delete; the asker hands focus back to `from` when it is done asking. */
  readonly onDelete: (from: HTMLElement | null) => void;
  /** The page's controls at the header's end, such as the panel's toggle. */
  readonly controls?: ReactNode;
}

const TITLE = 'm-0 min-w-0 truncate font-sans text-m leading-5 font-medium text-ink';

export function ChatHeader({ conversationId, title, onRename, onNew, onDelete, controls }: ChatHeaderProps) {
  const [renaming, setRenaming] = useState<{ readonly conversation: string; readonly title: string } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const renameCommitted = useRef(false);
  const titleButton = useRef<HTMLButtonElement>(null);
  const renameInput = useRef<HTMLInputElement>(null);
  // Set when a menu row opens something that takes focus itself, so the closing menu leaves focus alone.
  const handedOff = useRef(false);

  // A rename belongs to the conversation it started on.
  if (renaming !== null && renaming.conversation !== conversationId) setRenaming(null);
  const renamingTitle = renaming !== null && renaming.conversation === conversationId ? renaming.title : null;

  const startRename = (): void => {
    if (conversationId === null) return;
    renameCommitted.current = false;
    setRenaming({ conversation: conversationId, title });
  };
  const closeRename = (): void => {
    flushSync(() => setRenaming(null));
    titleButton.current?.focus({ preventScroll: true });
  };
  const commitRename = (next: string): void => {
    setRenaming(null);
    const resolution = resolveRenameCommit({ title: next, originalTitle: renamingTitle ?? title });
    if (resolution.action === 'reject-empty') {
      toastManager.add({ type: 'warning', title: 'A conversation needs a title' });
      return;
    }
    if (resolution.action === 'noop') return;
    onRename(resolution.title).catch((error: unknown) => {
      toastManager.add({ type: 'error', title: 'The title was not saved', description: error instanceof Error ? error.message : 'Something went wrong.' });
    });
  };
  const titleDoubleClick = (event: MouseEvent): void => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if ((event.target as HTMLElement).closest('[data-title-chevron]') !== null) return;
    setMenuOpen(false);
    startRename();
  };
  const renameKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      renameCommitted.current = true;
      commitRename(event.currentTarget.value);
      closeRename();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      renameCommitted.current = true;
      closeRename();
    }
  };

  return (
    <header className="flex h-11 shrink-0 items-center gap-2 border-line border-b ps-[calc(env(safe-area-inset-left)+0.75rem)] pe-[calc(env(safe-area-inset-right)+0.75rem)] sm:ps-5 sm:pe-5" data-chat-header="true">
      {renamingTitle !== null ? (
        <input
          ref={renameInput}
          autoFocus
          dir="auto"
          aria-label="Conversation title"
          className="-mx-1.5 h-7 min-w-0 flex-1 rounded-s border border-line2 bg-transparent px-1.5 font-sans text-m font-medium text-ink outline-none focus-visible:border-accent focus-visible:shadow-none!"
          defaultValue={renamingTitle}
          onBlur={(event) => {
            if (renameCommitted.current) return;
            if (event.relatedTarget instanceof HTMLElement && event.relatedTarget.closest('button')) {
              setRenaming(null);
              return;
            }
            commitRename(event.currentTarget.value);
          }}
          onFocus={(event) => event.currentTarget.select()}
          onKeyDown={renameKeyDown}
        />
      ) : conversationId === null ? (
        <h2 className={TITLE}>{title}</h2>
      ) : (
        <Menu
          open={menuOpen}
          onOpenChange={(open, details) => {
            // The second click of a double click renames; it never closes or reopens the menu.
            if (details.event instanceof globalThis.MouseEvent && details.event.detail > 1) return;
            setMenuOpen(open);
          }}
        >
          <MenuTrigger
            ref={titleButton}
            aria-label={`Conversation actions for ${title}`}
            title={title}
            onDoubleClick={titleDoubleClick}
            className="group/title inline-flex min-w-0 max-w-full cursor-pointer -mx-1.5 items-center gap-1 rounded-s border-0 bg-transparent px-1.5 py-1 text-left"
          >
            <h2 className={TITLE} dir="auto">
              {title}
            </h2>
            <span aria-hidden data-title-chevron className="inline-flex shrink-0 text-muted opacity-0 transition-opacity group-hover/title:opacity-100 group-focus-visible/title:opacity-100 group-aria-expanded/title:opacity-100">
              <ChevronDownIcon className="size-3.5" />
            </span>
          </MenuTrigger>
          <MenuPopup
            align="start"
            finalFocus={() => {
              if (handedOff.current) {
                handedOff.current = false;
                return false;
              }
              return renameInput.current ?? true;
            }}
          >
            <MenuItem onClick={startRename}>Rename</MenuItem>
            <MenuItem onClick={() => void copyChatLink({ id: conversationId, title })}>Copy link</MenuItem>
            <MenuItem onClick={onNew}>New conversation</MenuItem>
            <MenuSeparator />
            <MenuItem
              variant="destructive"
              onClick={() => {
                handedOff.current = true;
                onDelete(titleButton.current);
              }}
            >
              Delete
            </MenuItem>
          </MenuPopup>
        </Menu>
      )}
      {controls ? <div className="ms-auto flex shrink-0 items-center gap-1">{controls}</div> : null}
    </header>
  );
}
