// upstream: t3code timeline.copy@67bcb9f534a8b47e70216b15a085c615296f94b3
/**
 * Copies a message's words. It shows a check for a moment once the copy
 * lands, and says why beside itself when the browser refuses.
 */
import { memo, useRef } from 'react';
import { useCopy } from '../lib/use-copy.ts';
import { Button } from '../ui/button.tsx';
import { CheckIcon, CopyIcon } from '../ui/icons.tsx';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { ANCHORED_COPY_TOAST_TIMEOUT_MS, showAnchoredCopyErrorToast } from '../ui/toast-helpers.ts';

export interface MessageCopyButtonProps {
  readonly text: string;
  readonly label?: string;
  readonly size?: 'xs' | 'icon-xs';
  readonly variant?: 'outline' | 'ghost';
  readonly className?: string;
}

export const MessageCopyButton = memo(function MessageCopyButton({ text, label = 'Copy message', size = 'xs', variant = 'outline', className }: MessageCopyButtonProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const { copy, copied } = useCopy((error) => showAnchoredCopyErrorToast(ref, error), ANCHORED_COPY_TOAST_TIMEOUT_MS);
  return (
    <SharedTooltipTrigger
      render={<Button aria-label={label} disabled={copied} onClick={() => copy(text)} ref={ref} type="button" size={size} variant={variant === 'ghost' ? 'ghost-muted' : variant} {...(className ? { className } : {})} />}
      label={label}
    >
      {copied ? <CheckIcon className="size-3 text-accent-ink" /> : <CopyIcon className="size-3" />}
    </SharedTooltipTrigger>
  );
});
