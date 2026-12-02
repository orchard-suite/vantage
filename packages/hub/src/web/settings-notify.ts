/**
 * Notifications at /settings/notifications: each kind of notice the hub
 * sends (notify/notify.ts) as one row with its channel, grouped by where it
 * starts: what asks the reader to act reaches their email, news stays on
 * the Desk, and a few start off. A pick saves at once through the API.
 */
import { DEFAULT_CHANNEL, KIND_WORDS, NOTIFICATION_KINDS, type Channel, type NotificationKind } from '../notify/notify.ts';
import { escapeHtml } from './html.ts';
import { pageHeader, segmented } from './grammar.ts';
import { settingsPage, type SettingsFrame } from './settings-nav.ts';

export interface NotifyModel extends SettingsFrame {
  /** Each kind's channel for this person. */
  readonly channels: Readonly<Record<NotificationKind, Channel>>;
}

const CHANNEL_WORDS: readonly (readonly [Channel, string])[] = [
  ['email', 'Desk and email'],
  ['inbox', 'Desk only'],
  ['off', 'Off'],
];

const GROUPS: readonly (readonly [Channel, string, string])[] = [
  ['email', 'Asks you to act', 'These reach your email as well as the Desk, so nothing that waits on you is missed.'],
  ['inbox', 'News', 'These wait on the Desk until you look.'],
  ['off', 'Starts off', 'Turn one on to hear it.'],
];

function kindRow(k: NotificationKind, picked: Channel): string {
  const changed = picked !== DEFAULT_CHANNEL[k];
  const control = `<span class="st-pick" data-channel="${k}">${segmented(KIND_WORDS[k], CHANNEL_WORDS.map(([value, label]) => ({ label, value, pressed: value === picked })))}</span>`;
  return `<div class="st-row"><div class="st-lab"><b>${escapeHtml(KIND_WORDS[k])}${changed ? '<span class="st-yours">yours</span>' : ''}</b></div><div class="st-ctl">${control}</div></div>`;
}

const SCRIPT = `document.addEventListener('vt-pick',function(e){var el=e.target.closest('[data-channel]');if(!el)return;var c={};c[el.getAttribute('data-channel')]=e.detail.value;
vtSend('PUT','/api/v1/me/notifications',{channels:c}).then(function(){vtSay('Saved.')}).catch(function(x){vtSay(x.message||'That did not save. Try again.')})});`;

export function notifyHtml(m: NotifyModel): string {
  const groups = GROUPS.map(([start, title, line]) => {
    const kinds = NOTIFICATION_KINDS.filter((k) => DEFAULT_CHANNEL[k] === start);
    if (!kinds.length) return '';
    const id = `n-${start}`;
    return `<section class="st-sec st-anchor" id="${id}" aria-labelledby="h-${id}"><div class="st-h"><h2 id="h-${id}">${title}</h2><span class="n">${kinds.length}</span><p>${line}</p></div>${kinds.map((k) => kindRow(k, m.channels[k])).join('')}</section>`;
  });
  const where = `<section class="st-sec" aria-labelledby="h-where"><div class="st-h"><h2 id="h-where">Where each one goes</h2></div>
<div class="st-row"><div class="st-lab"><b>Desk</b><small>Every notice lands on your Desk, whatever you pick here, unless you turn it off.</small></div><div class="st-ctl"><a class="btn" href="/">Open the Desk</a></div></div>
<div class="st-row"><div class="st-lab"><b>Email</b><small>${m.user.email ? `To ${escapeHtml(m.user.email)}, your sign-in address, through the estate's Dispatch.` : 'Your account has no email address, so nothing is emailed.'}</small></div><div class="st-ctl"></div></div>
<div class="st-row"><div class="st-lab"><b>Your own agents</b><small>What your agents do never notifies you, unless they ask you something or wait for your review.</small></div><div class="st-ctl"></div></div></section>`;
  const body = `${pageHeader({ tile: { form: 'icon', icon: 'bell' }, title: 'Notifications', sub: ['The Desk holds everything. This says what else reaches you.'] })}${groups.join('')}${where}`;
  return settingsPage(m, { title: 'Notifications', on: { account: 'notifications' }, body, script: SCRIPT });
}
