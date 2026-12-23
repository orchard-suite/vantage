// upstream: t3code timeline.status@67bcb9f534a8b47e70216b15a085c615296f94b3
/**
 * What the conversation is doing now, as the lines at its end say it: what
 * waits for the person, and what still runs behind the conversation. The
 * rows above say what happened; these say what is true this minute.
 */
import type { QueueWait, TurnLimit } from '../../../../hub/src/sprout/contract.ts';
import { SHARED_PLACE } from '../../../../hub/src/sprout/place-picks.ts';
import { lastLimit, type Conversation } from '../state/conversation.ts';
import type { StreamStatus } from '../state/store.ts';
import { isSubagentCall, subagentOf, type Subagent } from './subagents.ts';

/** One line's words. */
export interface NowLine {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
}

export interface ThreadNowLines {
  /** Something that waits for the person. */
  readonly attention: NowLine | null;
  /** Work that runs behind the conversation, whether or not a turn is running. */
  readonly work: NowLine | null;
  /** A message that waits in line for its turn to start, and why. */
  readonly line: NowLine | null;
  /** The last turn ended at a limit, and nothing has been sent since. */
  readonly limit: NowLine | null;
  /** The subagents that run behind the conversation, which the work line's Details opens. */
  readonly background: readonly Subagent[];
}

const NOTHING: ThreadNowLines = { attention: null, work: null, line: null, limit: null, background: [] };

const LIMITS: Readonly<Record<TurnLimit, NowLine>> = {
  steps: { id: 'limit:steps', title: 'Sprout stopped at the step limit for one turn', description: 'Send a message to go on.' },
  cost: { id: 'limit:cost', title: 'Sprout stopped at the cost limit for one turn', description: 'Send a message to go on.' },
  allowance: { id: 'limit:allowance', title: 'Sprout stopped at the spending limit for the model', description: 'You can go on when the limit resets.' },
};

const WAITS: Readonly<Record<QueueWait, NowLine>> = {
  slots: { id: 'line:slots', title: 'Sprout is busy', description: 'Your message is in line and starts when a place opens.' },
  person: { id: 'line:person', title: 'Your other conversations are running', description: 'This one starts when one of them ends.' },
  hosted: { id: 'line:hosted', title: 'You have as many conversations open as one person may', description: 'This one starts when one of them goes quiet. To run more at once, run them on your own machine.' },
};

/** The conversation runs on a machine of its person's own, and the hub cannot reach the machine now. */
const waitsOnMachine = (machine: string): NowLine => ({ id: 'line:host', title: `Waiting on ${machine}`, description: 'This conversation runs there. It goes on when the machine is awake and online.' });

/** The conversation opens on its host, and its agent has not begun: a sandbox can take minutes to set up the first time. */
const opensOn = (on: string): NowLine =>
  on === SHARED_PLACE ? { id: 'line:opening', title: 'Setting up the sandbox', description: 'Sprout starts once it is ready. The first time can take a few minutes.' } : { id: 'line:opening', title: `Starting on ${on}`, description: 'This conversation runs there. It goes on once its agent is up.' };

export function deriveThreadNow(conversation: Conversation | undefined): ThreadNowLines {
  if (!conversation) return NOTHING;
  const asked = conversation.state === 'waiting' && conversation.entries.some((entry) => entry.kind === 'ask' && entry.answer === undefined);
  const held = conversation.entries.filter((entry) => entry.kind === 'act' && entry.settled === undefined).length;
  const running = conversation.tasks.filter((task) => task.background && task.ended === undefined);
  const newest = running[running.length - 1];
  const waits = conversation.queue.find((queued) => queued.waits !== undefined)?.waits;
  const limit = conversation.queue.length === 0 ? lastLimit(conversation) : undefined;
  const background = running.flatMap((task) => {
    const call = conversation.entries.find((entry) => entry.id === task.call);
    return isSubagentCall(call) ? [subagentOf(call, conversation, conversation.state === 'working')] : [];
  });
  return {
    background,
    line: conversation.waitsOn !== undefined ? waitsOnMachine(conversation.waitsOn) : conversation.opening !== undefined ? opensOn(conversation.opening) : waits === undefined ? null : WAITS[waits],
    limit: limit === undefined ? null : LIMITS[limit],
    attention: asked ? { id: 'attention:ask', title: 'Sprout is waiting for your answer' } : held > 0 ? { id: 'attention:act', title: held === 1 ? 'One act waits for your Send' : `${held} acts wait for your Send` } : null,
    work: newest === undefined ? null : running.length === 1 ? { id: 'background-work', title: `Running · ${newest.description}` } : { id: 'background-work', title: `${running.length} tasks running in the background`, description: newest.description },
  };
}

/** How the page's link to the hub stands, when that is worth a line. */
export type SyncPhase = 'reconnecting';

export function syncPhase(stream: StreamStatus | undefined): SyncPhase | null {
  return stream === 'lost' ? 'reconnecting' : null;
}

export const SYNC_LABEL: Readonly<Record<SyncPhase, string>> = { reconnecting: 'The connection dropped. Trying again.' };
