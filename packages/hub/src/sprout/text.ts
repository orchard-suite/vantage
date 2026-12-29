/**
 * Every address that shapes Sprout (VAN-5002, VAN-5042 points 14 to 19), read
 * and changed with the five verbs like every other thing, and routed here so
 * the hub's text layer knows one kind for all of them:
 *
 * - `sprout`: the estate's settings for Sprout (settings.ts).
 * - `instructions`, `instructions/<workspace>`, `instructions/@me`: the
 *   instruction layers (layers-text.ts).
 * - `skills`, `skills/<plugin>/<name>`: the skill catalog and each skill
 *   (skills/text.ts).
 * - `voice`, and what is under it: writing voices (voice/text.ts, VAN-5097).
 * - `comments`, `comments/<batch>`: the person's own comments on pages, and
 *   each batch they sent Sprout with what came of each comment
 *   (page-comments/text.ts).
 * - `chats`, `chats/<id>`: the person's own open chats, and what was said in
 *   one (chat-text.ts); a write sends that chat a message (chat-send.ts).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { ChangeResult } from '../text/change.ts';
import { COMMENTS_ROOT } from '../page-comments/contract.ts';
import { commentsThing, writeComments } from '../page-comments/text.ts';
import { VOICE, voiceThing, writeVoice } from '../voice/text.ts';
import { sendToChat } from './chat-send.ts';
import { CHATS, chatsThing } from './chat-text.ts';
import { INSTRUCTIONS, instructionsThing, writeInstructions } from './layers-text.ts';
import { SPROUT, sproutSettingsThing, writeSproutSettings } from './settings.ts';
import { SKILLS, skillsThing, writeSkill } from './skills/text.ts';

/** The root an address is under, and what follows it. */
function split(path: string): { root: string; rest: string | undefined } {
  const at = path.indexOf('/');
  return at < 0 ? { root: path, rest: undefined } : { root: path.slice(0, at), rest: path.slice(at + 1) || undefined };
}

export async function sproutThing(ctx: AppContext, p: Principal, path: string): Promise<{ address: string; version: string; text: string }> {
  const { root, rest } = split(path);
  if (root === INSTRUCTIONS) return instructionsThing(ctx, p, rest);
  if (root === SKILLS) return skillsThing(ctx, p, rest);
  if (root === VOICE) return voiceThing(ctx, p, rest);
  if (root === COMMENTS_ROOT) return commentsThing(ctx, p, rest);
  if (root === CHATS) return chatsThing(ctx, p, rest);
  return sproutSettingsThing(ctx, p);
}

export async function writeSproutThing(ctx: AppContext, p: Principal, path: string, text: string): Promise<ChangeResult> {
  const { root, rest } = split(path);
  if (root === INSTRUCTIONS) return writeInstructions(ctx, p, rest, text);
  if (root === SKILLS) return writeSkill(ctx, p, rest, text);
  if (root === VOICE) return writeVoice(ctx, p, rest, text);
  if (root === COMMENTS_ROOT) return writeComments(ctx, p, rest, text);
  if (root === CHATS) return sendToChat(ctx, p, rest, text);
  return writeSproutSettings(ctx, p, text);
}
