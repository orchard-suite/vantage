// upstream: t3code thread.keys@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * A send that starts its conversation in the background, from T3's "start
 * in background": the new chat's words begin a conversation the person
 * does not move to. The box empties at once and the new chat stays, ready
 * for the next; the list shows the conversation as it begins. A start the
 * hub refuses puts the words and files back.
 */
import type { ConversationMode, ConversationSummary, Effort, Send, SproutAttachment, SproutPlace } from '../../../../hub/src/sprout/contract.ts';
import type { StartPicks } from '../../../../hub/src/sprout/place-picks.ts';
import type { DraftFile } from '../composer/attachment-store.ts';

export interface BackgroundStartApi {
  start(picks?: StartPicks, place?: SproutPlace): Promise<ConversationSummary>;
  send(id: string, what: Send): Promise<unknown>;
  attach(id: string, file: File): Promise<SproutAttachment>;
}

export interface BackgroundStart {
  readonly text: string;
  readonly files: readonly DraftFile[];
  /** What the new chat picked; a start keeps them for the next one. */
  readonly model: string;
  readonly mode: ConversationMode;
  readonly effort: Effort | undefined;
  /** The persona it follows; empty leaves it to the person's default. */
  readonly persona: string;
  /** Where the person picked to run it (ORC-0077); empty runs where the hub puts a new one. */
  readonly place?: SproutPlace;
}

/** Starts the conversation with every pick, and sends its first message; answers the new conversation. */
export async function startInBackground(api: BackgroundStartApi, start: BackgroundStart): Promise<ConversationSummary> {
  const made = await api.start({ model: start.model || undefined, effort: start.effort, persona: start.persona || undefined }, start.place?.host ? start.place : undefined);
  // A machine's agent keeps its own mode: where it runs is the hub's answer, which may be a host the start never named.
  if (!made.host && start.mode !== 'default') await api.send(made.id, { type: 'mode', mode: start.mode });
  const attachments = await Promise.all(start.files.map((f) => api.attach(made.id, f.file)));
  await api.send(made.id, { type: 'send', text: start.text, zone: Intl.DateTimeFormat().resolvedOptions().timeZone, ...(attachments.length ? { attachments } : {}) });
  return made;
}
