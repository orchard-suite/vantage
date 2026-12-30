/**
 * The person's thumb under an answer (ORC-4024): Good answer, Bad answer,
 * and a second press takes it back. It asks nothing and opens nothing, and
 * Sprout never reads it. A thumb once pressed stays in view.
 */
import { createContext, use } from 'react';
import type { Rating } from '../../../../hub/src/sprout/contract.ts';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';
import { ThumbDownIcon, ThumbUpIcon } from '../ui/icons.tsx';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';

/** Keeps the thumb on the turn's answer, or takes it back. */
export type OnRate = (turn: string, rating: Rating | null) => void;

export const RateCtx = createContext<OnRate | null>(null);

const THUMBS = [
  { rating: 'up', label: 'Good answer', Glyph: ThumbUpIcon },
  { rating: 'down', label: 'Bad answer', Glyph: ThumbDownIcon },
] as const;

export function RateAnswerButtons({ turn, rating }: { readonly turn: string; readonly rating: Rating | undefined }) {
  const rate = use(RateCtx);
  if (!rate) return null;
  return THUMBS.map(({ rating: mine, label, Glyph }) => {
    const on = rating === mine;
    return (
      <SharedTooltipTrigger key={mine} render={<Button type="button" size="xs" variant="ghost-muted" aria-label={label} aria-pressed={on} onClick={() => rate(turn, on ? null : mine)} />} label={on ? 'Take it back' : label}>
        <Glyph className={cn('size-3', on && 'text-accent-ink')} />
      </SharedTooltipTrigger>
    );
  });
}
