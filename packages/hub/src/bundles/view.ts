/**
 * A bundle's page as the reader may see it (VAN-3049): what it holds, who
 * stewards and reads it, its editions, and for a steward who asked and its
 * public sites (VAN-3089). Pure, so the page in the browser reads it.
 */
import type { BundleStanding } from './cards.ts';

/** One public site of the bundle, its last sends, and whether it is dark. */
export interface BundleSite {
  readonly id: string;
  readonly url: string;
  readonly name: string;
  readonly dark: boolean;
  readonly sends: readonly { readonly id: string; readonly day: string; readonly act: string; readonly documents?: number; readonly back: boolean }[];
  /** Why the last send failed, when it did. */
  readonly failed?: string;
}

export interface BundleView {
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly summary: string;
  readonly standing: BundleStanding;
  readonly following: boolean;
  readonly stewards: readonly string[];
  readonly audience: readonly string[];
  /** What it holds that the reader reads, by address or item key; empty for one outside its audience. */
  readonly documents: readonly { readonly address: string; readonly name: string; readonly href: string }[];
  /** Members that are not documents: queries and the bundles it holds. */
  readonly others: readonly string[];
  /** Its last editions, newest first, each on its calendar day. */
  readonly editions: readonly { readonly edition: number; readonly note: string; readonly day: string }[];
  /** For a steward: who asked to read it. */
  readonly asked: readonly { readonly email: string; readonly note: string }[];
  readonly sites: readonly BundleSite[];
  /** For a steward: what is held off its sites. */
  readonly holds: readonly string[];
}

/** Whether the reader may see what the bundle holds. */
export const opens = (s: BundleStanding): boolean => s !== 'outside' && s !== 'asked';

/** What a bundle act sends: the act, and the site, manifest, address, or note it needs. */
export interface BundleAct {
  readonly act: 'ask' | 'join' | 'follow' | 'leave' | 'dark' | 'back' | 'pull' | 'release';
  readonly site?: string;
  readonly manifest?: string;
  readonly address?: string;
  readonly note?: string;
}
