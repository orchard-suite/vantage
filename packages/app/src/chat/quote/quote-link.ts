// upstream: t3code apps/web/src/lib/assistantCitationNavigation.ts@2d4fe89052d351bc99153ba25b3adf5bd1ad082e
/**
 * Where a quote leads: its conversation's address with the quote in the
 * hash, base64url so the address keeps the quote's whitespace and ids as
 * they are. Each click is a new activation, so the same link shows its
 * source again after the reader dismissed it.
 */
import { useSyncExternalStore } from 'react';
import { SPROUT_PAGE } from '../../../../hub/src/sprout/contract.ts';
import { formatQuoteHref, isPageQuote, MAX_QUOTE_HREF_LENGTH, parseQuoteHref, type Quote } from '../../../../hub/src/sprout/quotes.ts';
import { navigate, useHash } from '../../lib/router.ts';

const QUOTE_HASH_PREFIX = 'assistant-citation=';
/** A hash longer than the longest quote's link can hold is not read: its link in base64url, which takes four characters for each three. */
const QUOTE_HASH_MAX_LENGTH = QUOTE_HASH_PREFIX.length + Math.ceil(MAX_QUOTE_HREF_LENGTH / 3) * 4;

function encodeBase64Url(text: string): string {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeBase64Url(text: string): string {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
}

/** The hash that opens a quote's source. */
export function quoteHash(quote: Quote): string {
  return `${QUOTE_HASH_PREFIX}${encodeBase64Url(formatQuoteHref(quote))}`;
}

/** The address of a quote's source: its conversation, or the page it was quoted from, with the quote in the hash. */
export function quoteAddress(quote: Quote): string {
  if (isPageQuote(quote)) return `${quote.page}#${quoteHash(quote)}`;
  return `${SPROUT_PAGE}/${encodeURIComponent(quote.conversationId)}#${quoteHash(quote)}`;
}

/** The quote an address's hash names, or null. */
export function quoteFromLocation(href: string): Quote | null {
  const hashIndex = href.indexOf('#');
  if (hashIndex === -1) return null;
  const hash = href.slice(hashIndex + 1);
  if (!hash.startsWith(QUOTE_HASH_PREFIX) || hash.length > QUOTE_HASH_MAX_LENGTH) return null;
  try {
    return parseQuoteHref(decodeBase64Url(hash.slice(QUOTE_HASH_PREFIX.length)));
  } catch {
    return null;
  }
}

/** An address without its quote, so going back does not show the source again. */
export function withoutQuoteHash(href: string): string {
  const hashIndex = href.indexOf('#');
  return hashIndex !== -1 && href.startsWith(QUOTE_HASH_PREFIX, hashIndex + 1) ? href.slice(0, hashIndex) : href;
}

let activation = 0;
const listeners = new Set<() => void>();

/** Goes to a quote's source, as a new activation even when the address is the same. */
export function openQuote(quote: Quote): void {
  activation += 1;
  for (const listener of listeners) listener();
  navigate(quoteAddress(quote));
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** One request to show a quote's source. */
export interface QuoteRequest {
  readonly quote: Quote;
  /** Changes with each activation: a reload's is its hash alone. */
  readonly key: string;
}

const changed = new Set<string>();
const changeHeard = new Set<() => void>();

/** The quoted words are gone from where they were: the quote's chips say so from now on. */
export function markQuoteChanged(quote: Quote): void {
  const key = formatQuoteHref(quote);
  if (changed.has(key)) return;
  changed.add(key);
  for (const listener of changeHeard) listener();
}

const hearChanges = (listener: () => void): (() => void) => {
  changeHeard.add(listener);
  return () => changeHeard.delete(listener);
};

/** Whether the quote's words were found gone the last time its source was shown. */
export function useQuoteChanged(quote: Quote): boolean {
  const key = formatQuoteHref(quote);
  return useSyncExternalStore(hearChanges, () => changed.has(key), () => false);
}

/** The quote the address asks to show, with the activation that asked. */
export function useQuoteRequest(): QuoteRequest | null {
  const hash = useHash();
  const count = useSyncExternalStore(subscribe, () => activation, () => 0);
  const quote = quoteFromLocation(hash);
  return quote ? { quote, key: `${count}:${hash}` } : null;
}
