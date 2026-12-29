/**
 * A turn that turned out to be a big job (ORC-0063 point 6): it neared the
 * limits every turn starts on, still got somewhere, and went on with a
 * bigger budget. While it works, one line over the message box says so,
 * with what it had spent by then, what it may spend, and a Stop.
 */
import { useMemo } from 'react';
import { rests, type Conversation } from '../state/conversation.ts';
import { Button } from '../ui/button.tsx';
import { BackgroundIcon } from '../ui/icons.tsx';
import type { ComposerBannerStackItem } from './banner.tsx';

const dollars = (n: number): string => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The line for the big job under way; none while no turn works, or the one that does is no big job. */
export function useGrownCard(conversation: Conversation | undefined, stop: () => void, agent: string): ComposerBannerStackItem | undefined {
  const last = conversation && !rests(conversation) ? conversation.turns.at(-1) : undefined;
  const grew = last?.ended ? undefined : last?.grew;
  return useMemo(
    () =>
      grew && {
        id: 'grown',
        variant: 'info',
        icon: <BackgroundIcon />,
        title: `This is a bigger job. ${agent} is still working.`,
        description: `${grew.costUsd === undefined ? 'It' : `It has passed ${dollars(grew.costUsd)}, and it`} may spend up to ${dollars(grew.usd)}.`,
        wraps: true,
        actions: (
          <Button size="xs" variant="outline" onClick={stop}>
            Stop
          </Button>
        ),
      },
    [grew, stop, agent],
  );
}
