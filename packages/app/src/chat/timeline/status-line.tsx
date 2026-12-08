// upstream: t3code timeline.status@67bcb9f534a8b47e70216b15a085c615296f94b3
/**
 * The small lines that say what the conversation is doing now. Every one
 * is the same family: an icon, a few words, a quieter detail, and then
 * what the person can do about it.
 */
import type { ReactNode } from 'react';
import { cn } from '../ui/cn.ts';
import { BackgroundIcon, BellIcon, PauseIcon, RefreshIcon } from '../ui/icons.tsx';
import { BackgroundWorkDetails } from './background-work-details.tsx';
import { SYNC_LABEL, type NowLine, type SyncPhase, type ThreadNowLines } from './status-line.logic.ts';

const LINE = cn(
  'mx-auto flex w-full min-w-0 max-w-(--chat-content-max-width) items-center gap-1.5 px-1 pb-2 font-sans text-muted text-s [&_svg]:size-3.5 [&_svg]:shrink-0',
  // Inline actions keep their text size but get a finger-sized hit area on touch.
  'pointer-coarse:[&_[data-slot=inline-button]]:relative pointer-coarse:[&_[data-slot=inline-button]]:after:absolute pointer-coarse:[&_[data-slot=inline-button]]:after:-inset-x-1.5 pointer-coarse:[&_[data-slot=inline-button]]:after:-inset-y-3.5',
  'transition-opacity duration-(--d-2) ease-out starting:opacity-0 motion-reduce:transition-none',
);

export interface StatusLineProps {
  readonly icon: ReactNode;
  readonly line: NowLine;
  /** What the person can do about it, as inline buttons. */
  readonly actions?: ReactNode;
  /** Says the line aloud when it appears; only for something that needs the person. */
  readonly announce?: boolean;
}

/** One line of state: icon, title, detail, then actions. */
export function StatusLine({ icon, line, actions, announce = false }: StatusLineProps) {
  return (
    <div role={announce ? 'alert' : undefined} className={cn(LINE, 'items-baseline')} data-chat-thread-status-line="true" data-thread-now-line={line.id}>
      <span aria-hidden className="flex size-3.5 shrink-0 items-center justify-center self-center">
        {icon}
      </span>
      <span className="min-w-0 truncate">
        {line.title}
        {line.description === undefined ? null : <span className="ms-1.5 text-faint">{line.description}</span>}
      </span>
      {actions ? <span className="ms-1.5 flex shrink-0 items-baseline gap-2.5">{actions}</span> : null}
    </div>
  );
}

/** What the conversation is doing now, at its end: what needs the person, the limit its last turn stopped at, the line a message waits in, then the work behind it. */
export function ThreadNow({ attention, work, line, limit, background }: ThreadNowLines) {
  return (
    <>
      {attention ? <StatusLine icon={<BellIcon />} line={attention} announce /> : null}
      {limit ? <StatusLine icon={<PauseIcon />} line={limit} announce /> : null}
      {line ? <StatusLine icon={<PauseIcon />} line={line} /> : null}
      {work ? <StatusLine icon={<BackgroundIcon />} line={work} actions={background.length > 0 ? <BackgroundWorkDetails agents={background} /> : undefined} /> : null}
    </>
  );
}

/** How the page's link to the hub stands, over the message box. */
export function ThreadSyncStatus({ phase }: { readonly phase: SyncPhase }) {
  return (
    <div className={cn(LINE, 'pb-1.5')} role="status" data-composer-sync-status={phase}>
      <RefreshIcon />
      <span className="truncate">{SYNC_LABEL[phase]}</span>
    </div>
  );
}
