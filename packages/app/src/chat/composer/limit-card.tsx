/**
 * The turn a limit cut short, held over the message box until its person
 * goes on with it or puts it away (VAN-5094). It stays through
 * whatever is said after it, names the message it worked on once that is
 * out of sight, and Resume goes on with that turn and no other. T3 Code's
 * recovery notice shows only while the limited turn is the last.
 */
import { useEffect, useMemo, useState } from 'react';
import { whenText } from '../../../../hub/src/day.ts';
import type { CutTurn } from '../../../../hub/src/sprout/cut.ts';
import type { TurnLimit } from '../../../../hub/src/sprout/contract.ts';
import { quotesToPlainText } from '../../../../hub/src/sprout/quotes.ts';
import { cutAsk, rests, type Conversation } from '../state/conversation.ts';
import { CustomSnoozeDialog, resolveSnoozePresets, SnoozeMenuItems } from '../list/snooze-menu.tsx';
import { Button } from '../ui/button.tsx';
import { PauseIcon } from '../ui/icons.tsx';
import { Menu, MenuItem, MenuItemDetail, MenuPopup, MenuTrigger } from '../ui/menu.tsx';
import type { ComposerBannerStackItem } from './banner.tsx';

const TITLES: Readonly<Record<TurnLimit, string>> = {
  steps: 'Step limit reached',
  cost: 'Cost limit reached',
  allowance: 'Spending limit reached',
  budget: 'It spent what you gave it',
};

/** What the person can do about the turn. */
interface LimitActs {
  readonly resume: () => void;
  /** Has the hub resume it once the limit resets, or takes that back. */
  readonly later: (on: boolean) => void;
  readonly drop: () => void;
  readonly snooze: (until: string) => void;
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

/** What the card tells the person to do, after the message it names. */
function limitWords({ cut, busy, holds, agent }: Pick<LimitCardInput, 'cut' | 'busy' | 'holds' | 'agent'>): string {
  if (cut.resumesAt && holds) return `The limit resets ${whenText(cut.resumesAt)}. ${agent} goes on by itself then.`;
  if (cut.resetsAt && holds) return `It resets ${whenText(cut.resetsAt)}. Resume it then, or have ${agent} go on by itself.`;
  if (cut.limit === 'budget') return 'It is not done. Press Resume to let it spend the same again, or put it away.';
  if (busy) return `You can resume it once ${agent} is done here.`;
  return `Press Resume, or tell ${agent} to keep going.`;
}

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
    title: TITLES[cut.limit],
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
  const line = quotesToPlainText(text).replace(/\s+/g, ' ').trim();
  return line.length > ASK_MAX ? `${line.slice(0, ASK_MAX - 1).trimEnd()}…` : line;
};

/** The acts of the conversation shown that the card offers (use-conversation-acts.ts). */
export interface CutActs {
  readonly resuming: boolean;
  readonly resumeTurn: (turn: string) => void;
  readonly resumeLater: (turn: string, on: boolean) => void;
  readonly dropCut: (turn: string) => void;
  readonly snooze: (until: string) => void;
}

/** The card of the conversation's cut turn; none while no turn waits. */
export function useLimitCard(conversation: Conversation | undefined, { resuming, resumeTurn, resumeLater, dropCut, snooze }: CutActs, agent: string): ComposerBannerStackItem | undefined {
  const cut = conversation?.cut;
  const holds = useAhead(cut?.resetsAt);
  const said = conversation && cutAsk(conversation);
  const ask = said && short(said);
  const busy = conversation !== undefined && !rests(conversation);
  return useMemo(() => (cut ? limitCardItem({ cut, ask, busy, resuming, holds, agent, acts: { resume: () => resumeTurn(cut.turn), later: (on) => resumeLater(cut.turn, on), drop: () => dropCut(cut.turn), snooze } }) : undefined), [cut, ask, busy, resuming, holds, agent, resumeTurn, resumeLater, dropCut, snooze]);
}

function LimitActions({ cut, busy, resuming, holds, acts }: LimitCardInput) {
  const waits = holds && cut.resumesAt !== undefined;
  return (
    <>
      <SnoozeAct until={holds ? cut.resetsAt : undefined} onSnooze={acts.snooze} />
      {waits ? (
        <Button size="xs" variant="outline" onClick={() => acts.later(false)}>
          Do not resume
        </Button>
      ) : holds ? (
        <Button size="xs" variant="outline" onClick={() => acts.later(true)}>
          Resume at reset
        </Button>
      ) : null}
      <Button size="xs" disabled={busy || resuming} onClick={acts.resume}>
        {resuming ? 'Resuming...' : holds ? 'Resume now' : 'Resume'}
      </Button>
    </>
  );
}

/** Snoozes the conversation: until the limit resets, when it does, or any time the list offers. */
function SnoozeAct({ until, onSnooze }: { readonly until: string | undefined; readonly onSnooze: (until: string) => void }) {
  const [presets, setPresets] = useState(() => resolveSnoozePresets(new Date()));
  const [custom, setCustom] = useState(false);
  return (
    <>
      <Menu onOpenChange={(open) => open && setPresets(resolveSnoozePresets(new Date()))}>
        <MenuTrigger render={<Button size="xs" variant="ghost" />}>Snooze</MenuTrigger>
        <MenuPopup align="end">
          {until ? (
            <MenuItem onClick={() => onSnooze(until)}>
              <span className="flex-1">Until it resets</span>
              <MenuItemDetail>{whenText(until)}</MenuItemDetail>
            </MenuItem>
          ) : null}
          <SnoozeMenuItems presets={presets} onPick={onSnooze} onCustom={() => setCustom(true)} />
        </MenuPopup>
      </Menu>
      <CustomSnoozeDialog open={custom} onOpenChange={setCustom} count={1} onSnooze={onSnooze} />
    </>
  );
}
