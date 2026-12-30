// upstream: t3code composer.context@d162d2b47b5fcc405cb5aea78ade8af5dca27faf
/**
 * A chat's link carried in a message's own words (VAN-5100): the chat's
 * address on the hub, bare, or as a Markdown link with the chat's title,
 * `[The winter price list](https://hub.example.com/sprout/cnv_...)`. The
 * chat draws it as the chat's title; the hub hands it to the agent as an
 * address it can read (linkedChats in chat-text.ts); and a place that has
 * words alone, such as a chat's title, reads the title.
 */
import { quotesToPlainText } from './quotes.ts';

const ID = 'cnv_[A-Za-z0-9_-]{22}';
const URL_OF = String.raw`https?:\/\/[^\s/()<>\[\]]+\/sprout\/(${ID})`;
/** The label is what a link's brackets hold: a bracket in a title is written `\[`. */
const LABEL = String.raw`(?:\\.|[^\[\]\\\n])*`;
/** A bare address ends at its id: one that goes on, to a part or another page, is another link. */
const ENDS = String.raw`(?![A-Za-z0-9_-]|[/?#][^\s)])`;
const LINKS = new RegExp(String.raw`(?<!!)\[(${LABEL})\]\((${URL_OF})\)|(${URL_OF})${ENDS}`, 'g');
const ONE = new RegExp(`^${URL_OF}/?$`);

export interface ChatLink {
  readonly source: string;
  readonly start: number;
  readonly end: number;
  readonly url: string;
  readonly id: string;
  /** The title the link carries; a bare address carries none. */
  readonly title?: string;
}

/** The chat an address is of, or undefined for any other address. */
export const chatOfLink = (url: string): string | undefined => ONE.exec(url.trim())?.[1];

/** Every link to a chat in a message, in order. */
export function chatLinks(text: string): ChatLink[] {
  if (!text.includes('/sprout/cnv_')) return [];
  return [...text.matchAll(LINKS)].map((m) => {
    const title = m[1]?.replace(/\\(.)/g, '$1').trim();
    return { source: m[0], start: m.index, end: m.index + m[0].length, url: (m[2] ?? m[4])!, id: (m[3] ?? m[5])!, ...(title ? { title } : {}) };
  });
}

/** The link as a message carries it. */
export function chatLink(url: string, title: string | undefined): string {
  const label = title?.replace(/\s+/g, ' ').trim();
  return label ? `[${label.replace(/[\\[\]]/g, '\\$&')}](${url})` : url;
}

/** The text with each link to a chat written another way. */
export function replaceChatLinks(text: string, as: (link: ChatLink) => string): string {
  let out = '';
  let at = 0;
  for (const link of chatLinks(text)) {
    out += text.slice(at, link.start) + as(link);
    at = link.end;
  }
  return out + text.slice(at);
}

/** A message as plain words: each quote as what it says, and each linked chat as its title. */
export const plainWords = (text: string): string => replaceChatLinks(quotesToPlainText(text), (link) => link.title ?? 'another chat');
