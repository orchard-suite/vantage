/** The addresses of Sprout's full-screen view, and the conversation each one names. */
import { SPROUT_PAGE } from '../../../hub/src/sprout/contract.ts';
import { NEW_CHAT } from './dock-store.ts';
import { chatAbout } from './thing-chat.ts';

/** The conversation an address names; the new chat's address names none. */
export function conversationAt(href: string): string | null {
  const path = href.split(/[?#]/, 1)[0] ?? '';
  if (!path.startsWith(`${SPROUT_PAGE}/`)) return null;
  const id = path.slice(SPROUT_PAGE.length + 1);
  return id ? decodeURIComponent(id) : null;
}

/** The address of the chat that stands for today, before its first message. */
export const TODAY_PAGE = `${SPROUT_PAGE}?today`;
const queryOf = (href: string): URLSearchParams => new URLSearchParams(href.split('#', 1)[0]!.split('?')[1] ?? '');
export const atTodayPage = (href: string): boolean => conversationAt(href) === null && queryOf(href).has('today');

/** The address of the chat on a thing, before its first message. */
export const aboutPage = (address: string): string => `${SPROUT_PAGE}?about=${encodeURIComponent(address)}`;
export const aboutAt = (href: string): string | undefined => (conversationAt(href) === null ? (queryOf(href).get('about') ?? undefined) : undefined);

/** The full-screen address as the dock names its conversation: null is today's, `NEW_CHAT` a new one-off, `chatAbout` the one on a thing. */
export function dockedAs(href: string, today: string | undefined): string | null {
  const id = conversationAt(href);
  const about = aboutAt(href);
  if (about !== undefined) return chatAbout(about);
  if (id === null) return atTodayPage(href) ? null : NEW_CHAT;
  return id === today ? null : id;
}
