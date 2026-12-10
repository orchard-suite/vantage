// upstream: t3code apps/web/src/components/chat/useComposerMenuItems.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * What the menu over the box offers. A `/` word lists Sprout's commands;
 * an `@` word searches the hub for a thing to mention: a space, an item, a
 * record, or a document, found as the palette finds it, and the person's own
 * conversations, whose titles match, to add as context. Sprout has no files,
 * skills, pull requests, or second models, so T3's path, `$skill`, `#123`,
 * and model lists are not built here.
 */
import { useEffect, useRef, useState } from 'react';
import type { PaletteAnswer, PaletteHit } from '../../../../hub/src/palette/search.ts';
import { SPROUT_API, type ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { get } from '../../lib/api.ts';
import type { ComposerSlashCommand, ComposerTrigger } from './composer-logic.ts';
import { searchSlashCommandItems, slashCommandItemsForPromptPosition } from './slash-search.ts';

export type SlashCommandItem = { readonly id: string; readonly type: 'slash-command'; readonly command: ComposerSlashCommand; readonly label: string; readonly description: string };
export type MentionItem = { readonly id: string; readonly type: 'mention'; readonly address: string; readonly hit: PaletteHit; readonly label: string; readonly description: string };
export type ConversationItem = { readonly id: string; readonly type: 'conversation'; readonly conversation: ConversationSummary; readonly label: string; readonly description: string };
export type ComposerCommandItem = SlashCommandItem | MentionItem | ConversationItem;

const MENTION_DEBOUNCE_MS = 120;
const NO_ITEMS: readonly ComposerCommandItem[] = [];
/** The most conversations the menu offers at once. */
const CONVERSATIONS_OFFERED = 5;
/** The person's conversations; none when the hub cannot say. */
const ownConversations = (): Promise<readonly ConversationSummary[]> => get<{ readonly conversations?: readonly ConversationSummary[] }>(SPROUT_API).then((a) => a.conversations ?? [], () => []);

/** The conversations whose titles hold the words, newest first, leaving out the one the box is in. */
export function conversationItems(list: readonly ConversationSummary[], query: string, exclude: string | null): ConversationItem[] {
  const q = query.trim().toLowerCase();
  return list
    .filter((c) => c.id !== exclude && c.title.trim() !== '' && c.title.toLowerCase().includes(q))
    .slice(0, CONVERSATIONS_OFFERED)
    .map((c) => ({ id: `conversation:${c.id}`, type: 'conversation', conversation: c, label: c.title.trim(), description: 'Conversation, added as its transcript' }));
}

/** The address a hit is mentioned by: an item's or a record's key, a document's `space/document`, or a space's slug. */
export function mentionAddress(hit: Pick<PaletteHit, 'key' | 'href'>): string | null {
  return hit.key ? hit.key : mentionAddressOfHref(hit.href);
}

/** The address a link to a hub page mentions: a space, a document, an item, a record, or a file in the reader's own store; null for any other page. */
export function mentionAddressOfHref(href: string): string | null {
  const url = new URL(href, 'https://hub.invalid');
  if (url.origin !== 'https://hub.invalid' && (typeof location === 'undefined' || url.origin !== location.origin)) return null;
  const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  if (parts[0] === 'files' && parts.length === 2) return `files/${parts[1]}`;
  if (parts[0] !== 'w' || parts.length < 2) return null;
  if (parts.length === 4 && (parts[2] === 'work' || parts[2] === 'decisions')) return parts[3] ?? null;
  return parts.length > 3 ? null : parts.slice(1).join('/');
}

/** The words that mention an address in the box, quoted when the address holds a space. */
export function mentionSource(address: string): string {
  return /\s/.test(address) ? `@"${address.replace(/["\\]/g, '\\$&')}"` : `@${address}`;
}

export function mentionItems(answer: PaletteAnswer): MentionItem[] {
  const items: MentionItem[] = [];
  for (const hit of [...answer.items, ...answer.records, ...answer.docs, ...answer.spaces]) {
    const address = mentionAddress(hit);
    if (address === null) continue;
    items.push({ id: `mention:${address}`, type: 'mention', address, hit, label: hit.key ?? hit.title, description: hit.key ? hit.title : (hit.where ?? address) });
  }
  return items;
}

export function slashCommandItems(input: { readonly modelAvailable: boolean; readonly freshSessionAvailable: boolean; readonly sideChatDisabledReason: string | null }): SlashCommandItem[] {
  return [
    ...(input.modelAvailable ? [{ id: 'slash:model', type: 'slash-command', command: 'model', label: '/model', description: 'Switch the model for this conversation' } satisfies SlashCommandItem] : []),
    { id: 'slash:side', type: 'slash-command', command: 'side', label: '/side', description: input.sideChatDisabledReason ?? 'Ask a side question in a new side chat' },
    { id: 'slash:btw', type: 'slash-command', command: 'btw', label: '/btw', description: input.sideChatDisabledReason ?? 'Same as /side' },
    ...(input.freshSessionAvailable ? [{ id: 'slash:clear', type: 'slash-command', command: 'clear', label: '/clear', description: 'Start a fresh session; earlier messages stay visible' } satisfies SlashCommandItem] : []),
  ];
}

/** The menu's items for the word at the caret, searching the hub for a mention. */
export function useComposerMenuItems(input: { readonly trigger: ComposerTrigger | null; readonly modelAvailable: boolean; readonly freshSessionAvailable: boolean; readonly sideChatDisabledReason: string | null; readonly conversationId: string | null }): { readonly items: readonly ComposerCommandItem[]; readonly isLoading: boolean } {
  const { trigger, modelAvailable, freshSessionAvailable, sideChatDisabledReason, conversationId } = input;
  const mentionQuery = trigger?.kind === 'mention' ? trigger.query.trim() : null;
  const [found, setFound] = useState<{ readonly q: string; readonly items: readonly ComposerCommandItem[] } | null>(null);
  // Read once for each `@` word, however long the person types after it.
  const listed = useRef<Promise<readonly ConversationSummary[]> | null>(null);
  if (mentionQuery === null) listed.current = null;
  useEffect(() => {
    if (mentionQuery === null || mentionQuery === '') return;
    const stop = new AbortController();
    const wait = setTimeout(() => {
      Promise.all([get<PaletteAnswer>(`/api/v1/palette?q=${encodeURIComponent(mentionQuery)}`, stop.signal), (listed.current ??= ownConversations())])
        .then(([answer, list]) => setFound({ q: mentionQuery, items: [...mentionItems(answer), ...conversationItems(list, mentionQuery, conversationId)] }))
        .catch(() => undefined);
    }, MENTION_DEBOUNCE_MS);
    return () => {
      clearTimeout(wait);
      stop.abort();
    };
  }, [mentionQuery, conversationId]);
  if (!trigger) return { items: NO_ITEMS, isLoading: false };
  if (trigger.kind === 'slash-command') {
    const offered = slashCommandItemsForPromptPosition(slashCommandItems({ modelAvailable, freshSessionAvailable, sideChatDisabledReason }), trigger.rangeStart === 0);
    return { items: searchSlashCommandItems(offered, trigger.query), isLoading: false };
  }
  if (mentionQuery === '' || mentionQuery === null) return { items: NO_ITEMS, isLoading: false };
  return found?.q === mentionQuery ? { items: found.items, isLoading: false } : { items: NO_ITEMS, isLoading: true };
}
