// upstream: t3code apps/web/src/components/chat/ThreadFindBar.tsx@6242f8283bcbffb3e0535547093687cd05c75127
/**
 * The find bar over the conversation: the words, the count, next and
 * previous, and close. Enter goes to the next match and Shift and Enter to
 * the one before. A screen reader hears each search's count once. Sprout
 * counts what it draws, so the bar never waits on a search or shows one
 * failing.
 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';
import { ChevronDownIcon, ChevronUpIcon, CloseIcon } from '../ui/icons.tsx';
import { formatThreadFindCount, nextThreadFindAnnouncement, type ThreadFindAnnouncement } from './thread-find.ts';

export interface ThreadFindBarProps {
  readonly open: boolean;
  readonly query: string;
  readonly matchCount: number;
  readonly activeIndex: number;
  /** Bumped by each search or step; a refresh while an answer streams keeps it. */
  readonly navigationId: number;
  /** Whether the count is the outcome of `navigationId`. */
  readonly settled: boolean;
  readonly focusRequestId: number;
  readonly onQueryChange: (query: string) => void;
  readonly onNext: () => void;
  readonly onPrevious: () => void;
  readonly onClose: () => void;
}

export function ThreadFindBar(props: ThreadFindBarProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Each find key bumps the request, so a bar already open takes focus again and selects its words.
  useEffect(() => {
    if (!props.open) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [props.focusRequestId, props.open]);

  const hasQuery = props.query.trim().length > 0;
  const noResults = hasQuery && props.matchCount === 0;
  const label = hasQuery ? formatThreadFindCount(props.activeIndex, props.matchCount) : '';
  const [storedAnnouncement, setAnnouncement] = useState<ThreadFindAnnouncement | null>(null);
  const announcement = nextThreadFindAnnouncement(storedAnnouncement, { navigationId: props.navigationId, text: label, settled: props.settled, provisional: false });
  if (announcement !== storedAnnouncement) setAnnouncement(announcement);

  if (!props.open) return null;

  const navigationDisabled = props.matchCount === 0;
  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      if (event.shiftKey) props.onPrevious();
      else props.onNext();
    }
  };

  return (
    <div data-thread-find-bar className="absolute top-3 right-3 z-40 w-[min(20rem,calc(100%-1.5rem))]">
      <div role="search" aria-label="Find in conversation" onContextMenu={(event) => event.stopPropagation()} className="flex h-9 w-full items-center gap-0.5 rounded-m border border-line bg-raise pr-1 shadow-2 has-focus-visible:border-accent">
        <input
          ref={inputRef}
          type="search"
          value={props.query}
          aria-label="Find in conversation"
          placeholder="Find in conversation"
          maxLength={200}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => props.onQueryChange(event.target.value)}
          onKeyDown={handleKeyDown}
          className="h-full min-w-0 flex-1 border-0 bg-transparent px-3 font-sans text-s text-ink outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:appearance-none"
        />
        <span aria-live="polite" className="sr-only">
          {announcement.text}
        </span>
        <span aria-hidden className={cn('min-w-10 text-center text-xs tabular-nums', noResults ? 'text-bad-ink' : 'text-muted')}>
          {label}
        </span>
        <Button size="icon-xs" variant="ghost" aria-label="Previous match" disabled={navigationDisabled} onClick={props.onPrevious}>
          <ChevronUpIcon />
        </Button>
        <Button size="icon-xs" variant="ghost" aria-label="Next match" disabled={navigationDisabled} onClick={props.onNext}>
          <ChevronDownIcon />
        </Button>
        <Button size="icon-xs" variant="ghost" aria-label="Close find" onClick={props.onClose}>
          <CloseIcon />
        </Button>
      </div>
    </div>
  );
}
