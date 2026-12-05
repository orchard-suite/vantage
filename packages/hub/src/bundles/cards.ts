/**
 * A bundle as a card (VAN-3049): where the reader stands with it, in
 * words, and its address. Pure, so the Library in the browser says the
 * same thing the hub would.
 */

export type BundleStanding = 'steward' | 'joined' | 'reader' | 'asked' | 'outside';

export interface BundleCard {
  readonly slug: string;
  readonly name: string;
  readonly line: string;
  readonly standing: BundleStanding;
  readonly public: boolean;
}

export const STANDING_WORDS: Record<BundleStanding, string> = { steward: 'You steward it', joined: 'Joined', reader: 'You may read it', asked: 'Asked to join', outside: 'Ask to read it' };

export const bundleHref = (slug: string): string => `/bundles/${encodeURIComponent(slug)}`;
