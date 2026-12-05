/**
 * Notifications at /settings/notifications: each kind of notice the hub
 * sends (notify/notify.ts) as one row with its channel, grouped by where it
 * starts: what asks the reader to act reaches their email, news stays on
 * the Desk, and a few start off. A pick saves at once through the API.
 */
import { DEFAULT_CHANNEL, KIND_WORDS, NOTIFICATION_KINDS, type Channel, type NotificationKind } from '../notify/notify.ts';

export interface NotifyKind {
  readonly kind: NotificationKind;
  readonly words: string;
  readonly picked: Channel;
  /** The reader moved it off where it starts. */
  readonly yours: boolean;
}

export interface NotifyModel {
  readonly groups: readonly { readonly start: Channel; readonly title: string; readonly line: string; readonly kinds: readonly NotifyKind[] }[];
  /** Where email goes, or none when the account has no address. */
  readonly email: string | null;
}

const GROUPS: readonly (readonly [Channel, string, string])[] = [
  ['email', 'Asks you to act', 'These reach your email as well as the Desk, so nothing that waits on you is missed.'],
  ['inbox', 'News', 'These wait on the Desk until you look.'],
  ['off', 'Starts off', 'Turn one on to hear it.'],
];

export function notifyModel(channels: Readonly<Record<NotificationKind, Channel>>, email: string | null): NotifyModel {
  return {
    groups: GROUPS.map(([start, title, line]) => ({ start, title, line, kinds: NOTIFICATION_KINDS.filter((k) => DEFAULT_CHANNEL[k] === start).map((k) => ({ kind: k, words: KIND_WORDS[k], picked: channels[k], yours: channels[k] !== DEFAULT_CHANNEL[k] })) })).filter((g) => g.kinds.length),
    email,
  };
}
