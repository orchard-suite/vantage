/**
 * Notifications at /settings/notifications: each kind of notice the hub
 * sends (notify/notify.ts) as one row with its channel, grouped by where it
 * starts: a request's steps (VAN-3155) and what an admin must handle reach
 * their email, the rest stays on the Desk, and a few start off (VAN-6007). A pick saves at once through the API. A
 * job's row says that email for it is the reader's opt in (VAN-6006).
 */
import type { Prefs } from '../prefs/model.ts';
import { DEFAULT_CHANNEL, KIND_WORDS, NOTIFICATION_KINDS, type Channel, type NotificationKind } from '../notify/notify.ts';

export interface NotifyKind {
  readonly kind: NotificationKind;
  readonly words: string;
  readonly picked: Channel;
  /** The reader moved it off where it starts. */
  readonly yours: boolean;
  /** What the pick means beyond the kind's words, for a kind whose pick reaches further. */
  readonly note?: string;
}

export interface NotifyModel {
  readonly groups: readonly { readonly start: Channel; readonly title: string; readonly line: string; readonly kinds: readonly NotifyKind[] }[];
  /** Where email goes, or none when the account has no address. */
  readonly email: string | null;
  /** How the reader hears of new badges, while badges are on (VAN-5102). */
  readonly badges?: Prefs['badges.show'];
}

const GROUPS: readonly (readonly [Channel, string, string])[] = [
  ['email', 'In your email', 'These reach your email as well as the Inbox: news of a request you follow, and what an admin must handle.'],
  ['inbox', 'In your Inbox', 'These wait in the Inbox until you look, what asks you to act among them. Pick email for any you want mailed.'],
  ['off', 'Starts off', 'Turn one on to hear it.'],
];

const NOTES: Partial<Record<NotificationKind, string>> = {
  request: 'You follow a request you asked for from the start. To stop one alone, press Stop watching on it, or the stop link in its email.',
  job: 'Email here is your opt in to email from your jobs: what they did, and anything they ask of you. Until you pick it, a job never emails you.',
};

export function notifyModel(channels: Readonly<Record<NotificationKind, Channel>>, email: string | null): NotifyModel {
  return {
    groups: GROUPS.map(([start, title, line]) => ({ start, title, line, kinds: NOTIFICATION_KINDS.filter((k) => DEFAULT_CHANNEL[k] === start).map((k) => ({ kind: k, words: KIND_WORDS[k], picked: channels[k], yours: channels[k] !== DEFAULT_CHANNEL[k], ...(NOTES[k] ? { note: NOTES[k] } : {}) })) })).filter((g) => g.kinds.length),
    email,
  };
}
