// upstream: t3code composer.stop@e970d685347be2ea6cf8ab5715f292b8d9cbd909
/**
 * A Stop that has not ended the answer says so above the box. When the
 * answer is still running ten seconds after Stop, Sprout is not answering
 * it, and Force stop lets its session go: the turn ends as stopped, and the
 * next message starts the session again.
 */
import { useEffect, useState } from 'react';
import { Button } from '../ui/button.tsx';
import { WarningIcon } from '../ui/icons.tsx';
import { Spinner } from '../ui/spinner.tsx';
import type { ComposerBannerStackItem } from './banner.tsx';
import { STOP_PENDING_MAX_MS } from './primary-actions.tsx';

export interface StopRequest {
  /** Whether a Stop waits on the answer under way. */
  readonly asked: boolean;
  /** The answer has not ended long after Stop. */
  readonly unresponsive: boolean;
  /** The person pressed Stop. */
  readonly ask: () => void;
}

/** A Stop the person pressed, until the turn it was for ends or another starts. */
export function useStopRequest(turn: string | null, running: boolean): StopRequest {
  const [asked, setAsked] = useState<{ readonly turn: string | null; readonly late: boolean } | null>(null);
  const current = asked !== null && running && asked.turn === turn ? asked : null;
  if (asked !== null && current === null) setAsked(null);
  const waiting = current !== null && !current.late;
  useEffect(() => {
    if (!waiting) return;
    const timeout = setTimeout(() => setAsked((a) => (a === null ? a : { ...a, late: true })), STOP_PENDING_MAX_MS);
    return () => clearTimeout(timeout);
  }, [waiting]);
  return { asked: current !== null, unresponsive: current?.late ?? false, ask: () => setAsked({ turn, late: false }) };
}

export function runStopItem(input: { readonly id: string; readonly unresponsive: boolean; readonly forcing: boolean; readonly onForceStop: () => void }): ComposerBannerStackItem {
  return {
    id: `run-stop:${input.id}`,
    variant: input.unresponsive ? 'warning' : 'default',
    icon: input.unresponsive ? <WarningIcon /> : <Spinner size="xs" aria-hidden="true" />,
    title: input.unresponsive ? 'Sprout is not answering Stop' : 'Stopping',
    ...(input.unresponsive
      ? {
          description: 'Force stop lets its session go. The next message starts it again.',
          actions: (
            <Button size="xs" variant="outline" disabled={input.forcing} onClick={input.onForceStop}>
              {input.forcing ? 'Force stopping…' : 'Force stop'}
            </Button>
          ),
        }
      : {}),
  };
}
