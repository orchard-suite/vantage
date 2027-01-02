/**
 * The pages a reader meets before the app: sign in, a guest link's
 * passcode, approving an agent's device or connecting an app, a mail's stop and answer links, and
 * short messages (a link that no longer works, a sign-in that failed). They are brand surfaces: the
 * blueprint field with the logo's shapes on one side, the task on the
 * other. On a phone only the task shows.
 */
import { escapeHtml, page } from './html.ts';
import { BRAND_BASE, LOCKUP, MARK } from './look.ts';
import { ico } from './icons.ts';
import { STARS } from '../tracking/rating-shape.ts';


function frame(title: string, task: string, nonce: string): string {
  const three = [
    ['Intent', 'Decisions and the work they drive, with proof from what shipped.'],
    ['Hierarchy', 'Areas, programs, and spaces, and who rules each one.'],
    ['Exceptions', 'Where a team departs from a standard, with a reason and an end.'],
  ].map(([b, t]) => `<li><i></i><span><b>${b}</b>${t}</span></li>`).join('');
  const art = `<aside class="auth-art" aria-hidden="true"><img src="${BRAND_BASE}vantage-lockup-color-paper.svg" alt=""><div><h2>The source of truth for intent, hierarchy, and exceptions.</h2><ul class="auth-three">${three}</ul></div><p class="auth-fine">People and agents keep it true together. Agents sign in from their own machines.</p></aside>`;
  return page(title, `<div class="auth">${art}<main class="auth-task"><div class="auth-box"><a class="brand auth-small" href="/">${LOCKUP}</a>${task}</div></main></div>`, nonce);
}

const alert = (text: string): string => `<div class="banner bad" role="alert">${ico('error')}<span>${escapeHtml(text)}</span></div>`;

/** Sign in with the organization's identity provider; `returnTo` is where the reader was going. */
export function signInHtml(nonce: string, returnTo: string, error?: string): string {
  const href = `/auth/login${returnTo !== '/' ? `?return=${encodeURIComponent(returnTo)}` : ''}`;
  return frame('Sign in', `<div><h1>Sign in to Vantage</h1><p class="lede">With your work account, to see what your team decided and what waits on you.</p></div>
${error ? alert(error) : ''}
<a class="btn primary lg" href="${escapeHtml(href)}">${ico('out')}Continue with single sign-on</a>
<p class="auth-note">Connecting an agent? It signs in from its own machine, once, and shows up under your Tokens page. Got a guest link? Open it directly; no account needed.</p>`, nonce);
}

/** `wait` is how long until the next try, in words, once too many were wrong. The box is text drawn as dots, never a password box, so a browser does not offer to save the passcode. */
export function passcodeHtml(action: string, nonce: string, wrong: boolean, wait?: string): string {
  if (wait) {
    return frame('Passcode', `<span class="auth-tile" aria-hidden="true">${MARK}</span>
<div><h1>Too many wrong passcodes</h1><p class="lede">This link takes no more tries for ${wait}. Check the passcode with the person who shared it, then try again.</p></div>
<a class="btn lg" href="${escapeHtml(action)}">Back to the link</a>`, nonce);
  }
  return frame('Passcode', `<span class="auth-tile" aria-hidden="true">${MARK}</span>
<div><h1>Someone shared a diagram with you</h1><p class="lede">This link asks for a passcode. The person who shared it should have sent it separately.</p></div>
<form method="post" action="${escapeHtml(action)}"><label for="passcode">Passcode</label><input class="field code" id="passcode" type="text" data-secret="masked" name="passcode" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" data-1p-ignore data-lpignore="true" data-bwignore autofocus required${wrong ? ' aria-invalid="true" aria-describedby="pc-error"' : ''}>${wrong ? `<span class="f-error" id="pc-error" role="alert">${ico('error', 13)}That passcode did not match. Check for a typo and try again.</span>` : ''}<button class="btn primary lg">Open the diagram</button></form>
<p class="auth-note">You can look and walk through. Editing needs an account.</p>`, nonce);
}

/** What a device says about itself; the hub cannot check it, so the page says whose word it is. */
export interface AskingDevice {
  readonly name: string;
  readonly client: string | null;
  readonly host: string | null;
}

export type DevicePage = { readonly state: 'form' | 'unknown' | 'approved' } | { readonly state: 'asks'; readonly code: string; readonly device: AskingDevice } | { readonly state: 'wait'; readonly wait: string };

export function deviceApproveHtml(nonce: string, p: DevicePage): string {
  if (p.state === 'approved') {
    return frame('Approved', `<span class="auth-tile" aria-hidden="true">${MARK}</span><div><h1>Device approved</h1><p class="lede">You can close this tab. The device gets its token the next time it checks in.</p></div>`, nonce);
  }
  if (p.state === 'wait') {
    return frame('Too many codes', `<div><h1>Too many wrong codes</h1><p class="lede">Wait ${p.wait}, start again on the device, and enter the new code.</p></div><a class="btn lg" href="/">Go to your Inbox</a>`, nonce);
  }
  if (p.state === 'asks') {
    const who = p.device.client ?? p.device.name;
    return frame('Approve a device', `<div><h1>Let ${escapeHtml(who)} act as you?</h1><p class="lede">It says it is <b>${escapeHtml(p.device.name)}</b>${p.device.host ? ` on <b>${escapeHtml(p.device.host)}</b>` : ''}. It can read and change everything you can, until you disconnect it under <a href="/settings/tokens">Preferences, Tokens</a>.</p></div>
<p class="auth-note">Only approve it if you started this just now and it shows the code <b>${escapeHtml(p.code)}</b>. If someone sent you this link, close the page.</p>
<form method="post" action="/auth/device/approve"><input type="hidden" name="code" value="${escapeHtml(p.code)}"><button class="btn primary lg">Approve</button></form>`, nonce);
  }
  return frame('Approve a device', `<div><h1>Approve a device</h1><p class="lede">Enter the code the device shows. You see what asks before you approve it.</p></div>
${p.state === 'unknown' ? alert('That code is unknown or expired. Start again on the device.') : ''}
<form method="get" action="/auth/device/approve"><label for="code">Code</label><input class="field code" id="code" name="code" autocomplete="off" autofocus required><button class="btn primary lg">Continue</button></form>`, nonce);
}

/** An agent asks to act as the reader: who it is, where the answer goes, and what it may do. Allow and Deny post the request back. */
export function oauthApproveHtml(nonce: string, a: { clientName: string; redirectHost: string; fields: Record<string, string> }): string {
  const hidden = Object.entries(a.fields).map(([k, v]) => `<input type="hidden" name="${escapeHtml(k)}" value="${escapeHtml(v)}">`).join('');
  return frame('Connect an app', `<span class="auth-tile" aria-hidden="true">${MARK}</span>
<div><h1>Connect ${escapeHtml(a.clientName)}?</h1><p class="lede">It asks to use Vantage as you. It can read and change everything you can, until you disconnect it under <a href="/settings/tokens">Preferences, Tokens</a>.</p></div>
<p class="auth-note">Your answer goes to <b>${escapeHtml(a.redirectHost)}</b>. Only allow it if you started this from that app just now.</p>
<form method="post" action="/oauth/authorize">${hidden}<button class="btn primary lg" name="decision" value="allow">Allow</button><button class="btn lg" name="decision" value="deny">Deny</button></form>`, nonce);
}

/** One message on a page of its own; `to` is the page it sends its reader to, in place of the Inbox. */
export function messageHtml(title: string, text: string, nonce: string, to: { readonly label: string; readonly href: string } = { label: 'Go to your Inbox', href: '/' }): string {
  return frame(title, `<div><h1>${escapeHtml(title)}</h1><p class="lede">${escapeHtml(text)}</p></div><a class="btn lg" href="${escapeHtml(to.href)}">${escapeHtml(to.label)}</a>`, nonce);
}

/** A mail's stop link as it opens: it presses itself, so one press in the mail is enough, and a mail scanner that only fetches the link stops nothing. */
export function unfollowHtml(nonce: string): string {
  return frame('Stop hearing about a request', `<div><h1>Stop hearing about this request?</h1><p class="lede">You get no more email or Inbox notices about it. The request itself goes on.</p></div>
<form method="post" id="stop"><button class="btn primary lg">Stop these notices</button></form><script nonce="${nonce}">document.getElementById('stop').submit()</script>`, nonce);
}

/** A mail's answer link as it opens. A yes presses itself, as a stop link does; a no asks what is still wrong, and goes without it. */
export function solvedHtml(said: 'yes' | 'no', nonce: string): string {
  if (said === 'yes') return frame('It is solved', `<div><h1>Did this solve it?</h1><p class="lede">Your answer goes to the team that helped you.</p></div>
<form method="post" id="solved"><button class="btn primary lg">Yes, it did</button></form><script nonce="${nonce}">document.getElementById('solved').submit()</script>`, nonce);
  return frame('It is not solved yet', `<div><h1>What is still wrong?</h1><p class="lede">It opens again, and the team reads what you write.</p></div>
<form method="post"><label for="words">In your own words</label><textarea class="field" id="words" name="words" rows="4" autofocus></textarea><button class="btn primary lg">Send it back to the team</button></form>`, nonce);
}

/** What a yes leads to on a desk that asks how it went: one number, and words when there are some. */
export function rateHtml(token: string, nonce: string, wrong?: string): string {
  const picks = STARS.map((says, i) => `<label><input type="radio" name="stars" value="${i + 1}" required aria-label="${i + 1}, ${says}"><span>${i + 1}</span></label>`).join('');
  return frame('How did it go?', `<div><h1>Good. How did it go?</h1><p class="lede">It stays solved. One number, if you have a moment.</p></div>
${wrong ? alert(wrong) : ''}
<form method="post" action="/solved/rate/${escapeHtml(token)}"><fieldset class="rate"><legend class="sr-only">How did it go, from 1 to ${STARS.length}?</legend>${picks}<small>${STARS[0]}</small><small>${STARS.at(-1)}</small></fieldset><label for="words">Anything to add?</label><textarea class="field" id="words" name="words" rows="3"></textarea><button class="btn primary lg">Send</button></form>`, nonce);
}
