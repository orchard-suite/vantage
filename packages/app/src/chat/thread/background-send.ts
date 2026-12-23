// upstream: t3code thread.keys@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * A send that starts its conversation in the background, from T3's "start
 * in background": the new chat's words begin a conversation the person
 * does not move to. The box empties at once and the new chat stays, ready
 * for the next; the list shows the conversation as it begins. A start the
 * hub refuses puts the words and files back.
 */
import type { ConversationMode, ConversationSummary, Effort, Send, SproutAttachment, SproutPlace } from '../../../../hub/src/sprout/contract.ts';
import type { DraftFile } from '../composer/attachment-store.ts';

export interface BackgroundStartApi {
  start(model?: string, place?: SproutPlace): Promise<ConversationSummary>;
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
  /** The machine of the person's own it runs on (ORC-0077); empty runs in the hub, with the picks above. */
  readonly place?: SproutPlace;
}

/** Starts the conversation and sends its first message; answers the new conversation. */
export async function startInBackground(api: BackgroundStartApi, start: BackgroundStart): Promise<ConversationSummary> {
  const made = await (start.place?.host ? api.start(undefined, start.place) : api.start(start.model || undefined));
  // A machine's agent keeps its own mode, level, and voice: where it runs is the hub's answer, which may be a host the start never named.
  if (made.host) start = { ...start, mode: 'default', effort: undefined, persona: '' };
  if (start.mode !== 'default') await api.send(made.id, { type: 'mode', mode: start.mode });
  if (start.effort !== undefined) await api.send(made.id, { type: 'effort', effort: start.effort });
  if (start.persona) await api.send(made.id, { type: 'persona', persona: start.persona });
  const attachments = await Promise.all(start.files.map((f) => api.attach(made.id, f.file)));
  await api.send(made.id, { type: 'send', text: start.text, zone: Intl.DateTimeFormat().resolvedOptions().timeZone, ...(attachments.length ? { attachments } : {}) });
  return made;
}
