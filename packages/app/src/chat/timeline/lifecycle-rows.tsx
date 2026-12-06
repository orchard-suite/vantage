/** Rules across the conversation where its session changed under it: the engine replaced under a turn, a cut turn resumed, or a session cleared by the person. */
import type { ComponentType } from 'react';
import { EraserIcon, PlayIcon, RefreshIcon } from '../ui/icons.tsx';
import type { TimelineRowOf } from './rows.ts';

function TimelineSystemDivider({ label, icon: Glyph }: { readonly label: string; readonly icon: ComponentType<{ readonly className?: string }> }) {
  return (
    <div role="separator" aria-label={label} className="mx-auto flex w-full max-w-(--chat-content-max-width) items-center gap-3 py-1 text-muted text-s">
      <span className="h-px flex-1 bg-line" />
      <span className="flex min-w-0 items-center gap-1.5">
        <Glyph className="size-3 shrink-0" />
        {label}
      </span>
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}

export function TurnMovedRow({ row }: { readonly row: TimelineRowOf<'turn-moved'> }) {
  return <TimelineSystemDivider label={row.label} icon={RefreshIcon} />;
}

/** Marks where the person pressed Resume on a turn the hub cut short. */
export function ResumedRow() {
  return <TimelineSystemDivider label="Resumed" icon={PlayIcon} />;
}

/** Marks where `/clear` started a new session in this conversation. */
export function FreshSessionRow() {
  return <TimelineSystemDivider label="New session" icon={EraserIcon} />;
}
