/**
 * The turn a limit cut short, held over the message box until its person
 * goes on with it or puts it away (VAN-5094). It stays through
 * whatever is said after it, names the message it worked on once that is
 * out of sight, and Keep going goes on with that turn and no other. It says
 * what happened and what to press, never what the turn cost (VAN-5106). A
 * builder has none: the hub starts it again by itself. T3 Code's recovery
 * notice shows only while the limited turn is the last.
 */
import { useEffect, useMemo, useState } from 'react';
import { dayOf, dayText, minuteText, whenText } from '../../../../hub/src/day.ts';
import type { CutTurn } from '../../../../hub/src/sprout/cut.ts';
import { plainWords } from '../../../../hub/src/sprout/chat-links.ts';
import { cutAsk, rests, type Conversation } from '../state/conversation.ts';
import { Button } from '../ui/button.tsx';
import { PauseIcon } from '../ui/icons.tsx';
import { askForMore } from '../thread/ask-more.ts';
import type { ComposerBannerStackItem } from './banner.tsx';

/** What the person can do about the turn. */
interface LimitActs {
  readonly resume: () => void;
  /** Has the hub resume it once the limit resets, or takes that back. */
  readonly later: (on: boolean) => void;
  readonly drop: () => void;
}

interface LimitCardInput {
  readonly cut: CutTurn;
  /** The message it worked on, once something was said after it. */
  readonly ask?: string | undefined;
  /** Sprout works on something else, or a message waits: the turn can go on after it. */
  readonly busy: boolean;
  /** A press of Resume is on its way. */
  readonly resuming: boolean;
  /** The limit it reached has not reset yet. */
  readonly holds: boolean;
  readonly acts: LimitActs;
  /** What the agent goes by here. */
  readonly agent: string;
}

/** Whether the limit starts over as today ends, so it is the day's. */
const endsToday = (at: string): boolean => ['today', 'tomorrow'].includes(dayText(dayOf(at)));

/** When more comes, short: the minute alone for tonight's. */
const resetText = (at: string): string => (endsToday(at) ? minuteText(at) : whenText(at));

/** What happened, and what is there to press, after the message it names. */
function limitWords({ cut, busy, holds, agent }: Pick<LimitCardInput, 'cut' | 'busy' | 'holds' | 'agent'>): string {
  if (cut.resumesAt && holds) return `${agent} goes on by itself at ${resetText(cut.resumesAt)}. Your work is kept.`;
  if (cut.resetsAt && holds) return `You get more at ${resetText(cut.resetsAt)}. Your work is kept.`;
  return `This was a long one. Nothing is lost.${busy ? ` You can go on with it once ${agent} is done here.` : ''}`;
}

const limitTitle = ({ cut, holds, agent }: Pick<LimitCardInput, 'cut' | 'holds' | 'agent'>): string =>
  cut.resetsAt && holds ? `You've used ${endsToday(cut.resetsAt) ? "today's" : "this month's"} ${agent}` : `${agent} paused part way`;

/** Whether a time is still ahead, true until it passes while the page stands open. */
function useAhead(at: string | undefined): boolean {
  const [looks, again] = useState(0);
  const ahead = at !== undefined && Date.parse(at) > Date.now();
  useEffect(() => {
    if (!at || !ahead) return;
    // A timer holds no more than some 24 days; one that runs out early looks again.
    const timer = setTimeout(() => again((n) => n + 1), Math.min(Date.parse(at) - Date.now(), 2_000_000_000));
    return () => clearTimeout(timer);
  }, [at, ahead, looks]);
  return ahead;
}

function limitCardItem(input: LimitCardInput): ComposerBannerStackItem {
  const { cut, ask, acts } = input;
  return {
    id: 'limit',
    variant: 'warning',
    icon: <PauseIcon />,
    title: limitTitle(input),
    description: (
      <>
        {ask ? <>It was working on “{ask}”. </> : null}
        {limitWords(input)}
      </>
    ),
    wraps: true,
    actions: <LimitActions {...input} />,
    dismissLabel: 'Put this turn away',
    onDismiss: acts.drop,
  };
}

const ASK_MAX = 80;
const short = (text: string): string => {
  const line = plainWords(text).replace(/\s+/g, ' ').trim();
  return line.length > ASK_MAX ? `${line.slice(0, ASK_MAX - 1).trimEnd()}…` : line;
};

/** The acts of the conversation shown that the card offers (use-conversation-acts.ts). */
export interface CutActs {
  readonly resuming: boolean;
  readonly resumeTurn: (turn: string) => void;
  readonly resumeLater: (turn: string, on: boolean) => void;
  readonly dropCut: (turn: string) => void;
}

/** The card of the conversation's cut turn; none while no turn waits, and none for a builder's conversation. */
export function useLimitCard(conversation: Conversation | undefined, builds: boolean, { resuming, resumeTurn, resumeLater, dropCut }: CutActs, agent: string): ComposerBannerStackItem | undefined {
  const cut = builds ? undefined : conversation?.cut;
  const holds = useAhead(cut?.resetsAt);
  const said = conversation && cutAsk(conversation);
  const ask = said && short(said);
  const busy = conversation !== undefined && !rests(conversation);
  return useMemo(() => (cut ? limitCardItem({ cut, ask, busy, resuming, holds, agent, acts: { resume: () => resumeTurn(cut.turn), later: (on) => resumeLater(cut.turn, on), drop: () => dropCut(cut.turn) } }) : undefined), [cut, ask, busy, resuming, holds, agent, resumeTurn, resumeLater, dropCut]);
}

function LimitActions({ cut, busy, resuming, holds, acts }: LimitCardInput) {
  const [asked, setAsked] = useState(false);
  if (holds && cut.resetsAt)
    return (
      <>
        {cut.mayAsk ? (
          <Button
            size="xs"
            variant="outline"
            disabled={asked}
            onClick={() => {
              setAsked(true);
              void askForMore().then((sent) => setAsked(sent));
            }}
          >
            {asked ? 'Asked' : 'Ask for more'}
          </Button>
        ) : null}
        {cut.resumesAt ? (
          <Button size="xs" variant="outline" onClick={() => acts.later(false)}>
            Do not go on
          </Button>
        ) : (
          <Button size="xs" onClick={() => acts.later(true)}>
            {endsToday(cut.resetsAt) ? 'Go on tomorrow' : 'Go on then'}
          </Button>
        )}
      </>
    );
  return (
    <Button size="xs" disabled={busy || resuming} onClick={acts.resume}>
      {resuming ? 'Going on...' : 'Keep going'}
    </Button>
  );
}
