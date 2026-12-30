// upstream: t3code composer.context@d162d2b47b5fcc405cb5aea78ade8af5dca27faf
/**
 * A chat's link on this hub: what Copy link puts on the clipboard, and what
 * a message box reads back from it. The copy is the chat's web address,
 * with its title beside it for a place that takes a link with words, such
 * as an email or another message box.
 */
import { chatLink, chatLinks, chatOfLink, type ChatLink } from '../../../../hub/src/sprout/chat-links.ts';
import { SPROUT_PAGE } from '../../../../hub/src/sprout/contract.ts';
import { toastManager } from '../ui/toast.tsx';
import { writeTextToClipboard } from './use-copy.ts';

/** What a chat with no title yet is called where its link is drawn. */
export const UNTITLED = 'New conversation';

const here = (): string => (typeof location === 'undefined' ? '' : location.origin);

/** A chat's page. */
export const chatPath = (id: string): string => `${SPROUT_PAGE}/${encodeURIComponent(id)}`;

/** A chat's web address. */
export const chatUrl = (id: string): string => `${here()}${chatPath(id)}`;

/** A chat's link as a message carries it. */
export const chatSource = (chat: { readonly id: string; readonly title: string }): string => chatLink(chatUrl(chat.id), chat.title);

/** The links to this hub's chats in a message. A chat on another hub is a plain link: nothing here knows its name. */
export const chatLinksHere = (text: string): ChatLink[] => chatLinks(text).filter((link) => new URL(link.url).origin === here());

const inHtml = (text: string): string => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Copies a chat's link, and says so. */
export async function copyChatLink(chat: { readonly id: string; readonly title: string }): Promise<void> {
  const url = chatUrl(chat.id);
  try {
    await writeTextToClipboard(url, { 'text/html': `<a href="${inHtml(url)}">${inHtml(chat.title.trim() || UNTITLED)}</a>` });
    toastManager.add({ type: 'success', title: 'Link copied' });
  } catch {
    toastManager.add({ type: 'error', title: 'The link was not copied', description: 'The browser kept the clipboard closed.' });
  }
}

/** A pasted chat link with the title it was copied with, or undefined when the paste is anything else. */
export function pastedChatLink(plain: string, html: string): string | undefined {
  const url = plain.trim();
  if (!html || chatOfLink(url) === undefined) return undefined;
  const template = document.createElement('template');
  template.innerHTML = html;
  const [link, ...more] = template.content.querySelectorAll('a[href]');
  const title = link?.textContent?.trim();
  if (!link || more.length || !title || title === url || link.getAttribute('href') !== url) return undefined;
  return chatLink(url, title);
}
