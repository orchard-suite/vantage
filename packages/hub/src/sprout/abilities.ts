/**
 * What a place a conversation runs in can do (ORC-0077, "How the contract
 * grows"). The shared host's sandbox and a person's machine each name their
 * abilities in their hello; the hub runs its own conversations, which can do
 * all of them. A conversation can do what its place named and the hub
 * carries to a host: a person asking for anything else is told so, in plain
 * words. A conversation takes its picks before its first message, in the
 * start that makes it, and keeps them from then on: the chat shows them, and
 * changes none.
 */
import { ABILITIES, type Ability } from '@vantage/host/contract';
import type { Effort } from './contract.ts';

export type { Ability } from '@vantage/host/contract';

/** The shared host's name, as a conversation on it names its host. */
export const SHARED_PLACE = 'sandbox';

/** What the hub carries to a host of what a host may name: each other ability waits on the hub to carry it. */
export const CARRIED: readonly Ability[] = ['files', 'limits', 'rewind', 'fork', 'background', 'secrets', 'model', 'effort', 'persona', 'worktree'];

/** What a conversation in the hub can do: all of it, in the hub's own engine. */
export const HUB_PLACE: readonly Ability[] = ABILITIES;

/** What a conversation on a host can do, of all its hello named. */
export const carried = (named: readonly string[]): Ability[] => CARRIED.filter((a) => named.includes(a));

/** What each place can do, as the hub tells the chat: each machine its person named, and the shared host. */
export interface PlacesCan {
  readonly hosts: readonly { readonly machine: string; readonly can?: readonly Ability[] | undefined }[];
  readonly shared?: { readonly can: readonly Ability[] } | undefined;
}

/** What a conversation on `host` can do: empty is the hub, `SHARED_PLACE` the shared host, any other a machine of the person's own. A place the hub has not heard from can do nothing beyond the contract's verbs. */
export function placeCan(places: PlacesCan, host: string | null | undefined): readonly Ability[] {
  if (!host) return HUB_PLACE;
  if (host === SHARED_PLACE) return places.shared?.can ?? [];
  return places.hosts.find((h) => h.machine === host)?.can ?? [];
}

/** The picks a new conversation starts with; none takes the person's defaults. */
export interface StartPicks {
  readonly model?: string | undefined;
  readonly effort?: Effort | undefined;
  readonly persona?: string | undefined;
}

/** The picks a start keeps for a place that can do `can`: only those it takes, and none left empty. */
export function picksFor(can: readonly Ability[], picks: StartPicks): StartPicks {
  return { ...(can.includes('model') && picks.model ? { model: picks.model } : {}), ...(can.includes('effort') && picks.effort ? { effort: picks.effort } : {}), ...(can.includes('persona') && picks.persona ? { persona: picks.persona } : {}) };
}

/** What a person asked for that needs an ability, in their words. */
const ASKED: Readonly<Record<Ability, string>> = {
  files: 'take files',
  limits: 'hold a turn to a limit',
  rewind: 'go back to an earlier message, or go on with a turn cut short',
  fork: 'open a side chat',
  background: 'run a turn in the background',
  secrets: 'ask for a secret on a card',
  model: 'change its model',
  effort: 'change how hard its model thinks',
  persona: 'change its persona',
  worktree: 'build in a worktree of its own',
};

/** Why a conversation on `where` does not do what was asked, as its person reads it. */
export const cannot = (where: string, a: Ability): string => `This chat runs ${where === SHARED_PLACE ? "in Sprout's sandbox" : `on ${where}`}, which cannot ${ASKED[a]} yet.`;

/** Why a pick is refused once the conversation began. */
export const PICKED_AT_START = 'the model, its level of thought, and the persona are set when the chat begins, and stay as they were';
