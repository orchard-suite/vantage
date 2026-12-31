/**
 * A pick in the box that cannot change: a conversation's persona once
 * its first message went, its model where its place cannot change one then
 * (abilities.ts), or the one persona open to a person. It shows the pick, and a locked
 * one says it was set when the chat began.
 */
import type { ReactNode } from 'react';
import { LockIcon } from '../ui/icons.tsx';

/** What a locked pick says of itself. */
export const SET_AT_START = 'set when the chat began';

export function SetChip({ what, mark, label, detail, locked }: { readonly what: string; /** A picture of the pick, before its name. */ readonly mark?: ReactNode; readonly label: string; readonly detail?: string | undefined; readonly locked: boolean }) {
  const said = `${what}: ${label}${detail ? `, ${detail}` : ''}${locked ? `, ${SET_AT_START}` : ''}`;
  return (
    <span role="note" aria-label={said} title={locked ? `${label}${detail ? `, ${detail}` : ''}: ${SET_AT_START}` : undefined} className="inline-flex h-6 min-w-0 shrink-0 items-center gap-1 px-1.5 text-xs text-muted-foreground" data-chat-set-pick={what.toLowerCase()}>
      {locked ? <LockIcon className="size-3 shrink-0" /> : null}
      {mark}
      <span className="min-w-0 max-w-48 truncate" data-composer-control-label>
        {label}
      </span>
      {detail ? <span className="shrink-0 text-muted">{detail}</span> : null}
    </span>
  );
}
