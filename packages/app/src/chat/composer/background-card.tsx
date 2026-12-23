/**
 * The card that sends the next message to the background (ORC-0071 point
 * 6): the person sets the most its turn may spend and the most steps it may
 * take, each up to what the hub allows, and the next message they send
 * carries both. Its turn runs with them away: it never waits on them, and
 * ends when it is done, when either is spent, or when it needs them. The
 * card shows where the conversation's place can do it, and goes once its
 * message is sent.
 */
import { useCallback, useRef, useState } from 'react';
import type { Background } from '../../../../hub/src/sprout/contract.ts';
import { dollars } from '../timeline/away.ts';
import { Button } from '../ui/button.tsx';
import { BackgroundIcon } from '../ui/icons.tsx';
import { Input } from '../ui/input.tsx';
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from '../ui/popover.tsx';
import { useComposerMenuProps } from './event-scope.ts';

export interface BackgroundCardProps {
  /** The most the hub lets a turn in the background take. */
  readonly most: Background;
  /** The card the next message carries; none sends it as every message goes. */
  readonly card: Background | undefined;
  readonly onCard: (card: Background | undefined) => void;
}

/** The card's numbers as the person typed them, held to what the hub allows; none when either is not a number above zero. */
export function cardOf(most: Background, usd: string, steps: string): Background | undefined {
  const [u, s] = [Number(usd), Math.floor(Number(steps))];
  if (!(u > 0) || !(s > 0)) return undefined;
  return { usd: Math.min(u, most.usd), steps: Math.min(s, most.steps) };
}

/** The card each draft holds until its message goes: the new chat's, and each conversation's. */
export function useBackgroundCards(): { readonly of: (key: string) => Background | undefined; readonly set: (key: string, card: Background | undefined) => void; readonly take: (key: string) => Background | undefined } {
  const cards = useRef(new Map<string, Background>());
  const [, redraw] = useState(0);
  const set = useCallback((key: string, card: Background | undefined) => {
    if (card) cards.current.set(key, card);
    else cards.current.delete(key);
    redraw((n) => n + 1);
  }, []);
  const take = useCallback(
    (key: string) => {
      const card = cards.current.get(key);
      if (card) set(key, undefined);
      return card;
    },
    [set],
  );
  const of = useCallback((key: string) => cards.current.get(key), []);
  return { of, set, take };
}

export function BackgroundCard({ most, card, onCard, hidden }: BackgroundCardProps & { readonly hidden: boolean }) {
  const [open, setOpen] = useState(false);
  const layer = useComposerMenuProps();
  const [usd, setUsd] = useState(String(card?.usd ?? most.usd));
  const [steps, setSteps] = useState(String(card?.steps ?? most.steps));
  const set = cardOf(most, usd, steps);
  return (
    <Popover open={open && !hidden} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button size="xs" variant={card ? 'secondary' : 'ghost-muted'} aria-label={card ? `The next message runs in the background, up to ${dollars(card.usd)} and ${card.steps} steps` : 'Send the next message to the background'} data-chat-background-card />}>
        <BackgroundIcon className="size-3.5" />
        <span className="min-w-0 max-w-48 truncate" data-composer-control-label>
          {card ? `${dollars(card.usd)} · ${card.steps} steps` : 'Background'}
        </span>
      </PopoverTrigger>
      <PopoverPopup side="top" align="start" width="sm" finalFocus={layer.finalFocus} aria-label="Send the next message to the background">
        <div className="flex flex-col gap-3">
          <PopoverTitle>Run the next message in the background</PopoverTitle>
          <p className="m-0 text-muted text-s leading-relaxed">Sprout works on while you are away. It stops when it is done, when it spends either limit, or when it needs you, and says why.</p>
          <label className="flex flex-col gap-1 text-s">
            <span>Most it may spend, in US dollars (up to {dollars(most.usd)})</span>
            <Input size="compact" type="number" min={0.01} max={most.usd} step={0.01} value={usd} onValueChange={(v: string) => setUsd(v)} aria-label="Most it may spend, in US dollars" />
          </label>
          <label className="flex flex-col gap-1 text-s">
            <span>Most steps it may take (up to {most.steps})</span>
            <Input size="compact" type="number" min={1} max={most.steps} step={1} value={steps} onValueChange={(v: string) => setSteps(v)} aria-label="Most steps it may take" />
          </label>
          <div className="flex justify-end gap-2">
            {card ? (
              <Button
                size="xs"
                variant="ghost-muted"
                onClick={() => {
                  onCard(undefined);
                  setOpen(false);
                }}
              >
                Send as usual
              </Button>
            ) : null}
            <Button
              size="xs"
              disabled={set === undefined}
              onClick={() => {
                onCard(set);
                setOpen(false);
              }}
            >
              {card ? 'Keep these limits' : 'Send it to the background'}
            </Button>
          </div>
        </div>
      </PopoverPopup>
    </Popover>
  );
}
