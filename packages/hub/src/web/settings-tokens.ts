/**
 * Tokens and connections at /settings/tokens: what may act as the reader
 * on this hub. The agents acting for them (disconnect one; what each may
 * do alone is on its agent page), the tokens that let a script or an agent
 * act as them (make one and see it once, revoke one), the standing
 * delegations they granted or their agents hold (each edited on its agent's
 * page, delegation-editor.ts), the apps they let in
 * by signing in, how to connect an agent, and the ID their sign-in service
 * gave them.
 */
import type { AgentSetup } from '../agents.ts';
import type { TokenRow } from '../auth/tokens.ts';
import type { TokenScope } from '../auth/principal.ts';
import type { GrantRow } from '../auth/oauth.ts';
import { agentLabel, type AgentListed } from '../auth/agents.ts';
import { dayOf } from '../day.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { agentFace, pageHeader, segmented, systemFace } from './grammar.ts';
import { agentBox } from './agent-box.ts';
import { delegationsSection, type DelegationRow } from './account-delegations.ts';
import { plural } from './library.ts';
import { settingsPage, type SettingsFrame } from './settings-nav.ts';

export interface TokensModel extends SettingsFrame {
  /** The ID the sign-in service gave the reader. */
  readonly subject: string;
  readonly setup: AgentSetup;
  /** The reader's own tokens, newest first; revoked ones are left out. */
  readonly tokens: readonly TokenRow[];
  /** Apps the reader connected by signing in through the hub. */
  readonly connections: readonly GrantRow[];
  /** The agents acting for the reader (VAN-2009), newest first. */
  readonly actors: readonly AgentListed[];
  /** The standing delegations the reader granted or their agents hold (VAN-2010). */
  readonly delegations: readonly DelegationRow[];
}

/** What an automation token reaches, in a few words (VAN-2014). */
function reachOf(s: TokenScope): string {
  const where = s.reach === 'estate' ? 'The whole estate' : s.reach === 'maker' ? 'Every workspace' : s.workspaceIds ? plural(s.workspaceIds.length, 'workspace') : 'One workspace';
  return `${where}, ${s.role === 'author' ? 'author' : 'viewer'}`;
}

const used = (at: Date | null): string => (at ? `used ${dayOf(at)}` : 'not used yet');

function tokenRow(t: TokenRow, now: number): string {
  const ended = t.expires_at !== null && t.expires_at.getTime() < now;
  const ends = t.expires_at ? `${ended ? '<span class="pill warn">Ended</span> ' : ''}${escapeHtml(dayOf(t.expires_at))}` : '<span class="pill warn">Never</span>';
  const reach = t.kind === 'automation' ? escapeHtml(reachOf(t.scope)) : 'Everything you can';
  return `<div class="st-tr" data-token="${escapeHtml(t.id)}"><div class="st-td"><span class="st-who"><b>${escapeHtml(t.name)}</b><small>Made ${escapeHtml(dayOf(t.created_at))}, ${used(t.last_used_at)}</small></span></div><div class="st-td" data-l="Reaches">${reach}</div><div class="st-td" data-l="Ends">${ends}</div><div class="st-td end"><button class="btn sm" type="button" data-revoke="${escapeHtml(t.id)}">Revoke</button></div></div>`;
}

function agentRow(a: AgentListed): string {
  const label = agentLabel(a);
  return `<div class="st-tr"><div class="st-td">${agentFace(label, false, 'lg')}<span class="st-who"><b>${escapeHtml(label)}</b><small>Through ${escapeHtml(a.client)}, connected ${escapeHtml(dayOf(a.created_at))}</small></span></div><div class="st-td" data-l="Last">${escapeHtml(used(a.last_used_at).replace(/^u/, 'U'))}</div><div class="st-td end"><button class="btn sm" type="button" data-revoke="${escapeHtml(a.id)}" data-what="agents">Disconnect</button></div></div>`;
}

function appRow(g: GrantRow): string {
  return `<div class="st-tr"><div class="st-td">${systemFace(g.client_name, 'lg')}<span class="st-who"><b>${escapeHtml(g.client_name)}</b><small>Connected ${escapeHtml(dayOf(g.created_at))}</small></span></div><div class="st-td" data-l="Last">${escapeHtml(g.last_used_at ? `Signed in ${dayOf(g.last_used_at)}` : 'Not used yet')}</div><div class="st-td end"><button class="btn sm" type="button" data-revoke="${escapeHtml(g.id)}" data-what="connections">Disconnect</button></div></div>`;
}

/** Makes a token through the API, shows it this once, and adds its row. */
const SCRIPT = `(function(){var f=document.querySelector('form[data-make-token]');if(!f)return;var days='90';
f.addEventListener('vt-pick',function(e){days=e.detail.value});
f.addEventListener('submit',function(e){e.preventDefault();var go=f.querySelector('button[type=submit]'),say=f.querySelector('[role=alert]'),b={name:f.querySelector('input[name=name]').value.trim(),kind:'personal'};if(days!=='0')b.expiresInDays=Number(days);go.disabled=true;say.hidden=true;
vtSend('POST','/api/v1/tokens',b).then(function(j){var o=document.getElementById('st-once');o.querySelector('b').textContent=j.name+' is ready.';o.querySelector('code').textContent=j.token;o.querySelector('[data-copy]').setAttribute('data-copy',j.token);o.hidden=false;
var r=document.createElement('div');r.className='st-tr';var c=document.createElement('div');c.className='st-td';var w=document.createElement('span');w.className='st-who';var n=document.createElement('b');n.textContent=j.name;var s=document.createElement('small');s.textContent='Made just now, not used yet';w.appendChild(n);w.appendChild(s);c.appendChild(w);r.appendChild(c);
var t=document.getElementById('st-tokens');t.hidden=false;t.insertBefore(r,t.children[1]||null);var none=document.getElementById('st-none');if(none)none.hidden=true;f.reset();go.disabled=false})
.catch(function(x){say.textContent=x.message||'That did not work.';say.hidden=false;go.disabled=false})})})();`;

export function tokensHtml(m: TokensModel): string {
  const now = m.now ?? Date.now();
  // A token or a grant that signs in an agent is listed with the agent, and ends with it.
  const live = m.tokens.filter((t) => t.revoked_at === null && t.grant_id === null && t.agent_id === null);
  const apps = m.connections.filter((g) => g.agent_id === null);
  const agents = `<section class="st-sec st-anchor" id="agents" aria-labelledby="h-agents"><div class="st-h"><h2 id="h-agents">Your agents</h2><span class="n">${m.actors.length}</span><span class="sp"></span><a class="btn sm" href="/agents">Open Agents${ico('right', 13)}</a><p>Agents such as Claude Code on your laptop act for you once they sign in. Their work is recorded as theirs, for you. What each may do alone is on its agent page. Disconnect one to end its access now.</p></div>
${m.actors.length ? `<div class="st-tbl" style="--cols:minmax(0,1.6fr) minmax(0,1fr) 112px">${m.actors.map(agentRow).join('')}</div>` : '<p class="st-note st-pad">No agent acts for you yet. Connect one below.</p>'}</section>`;
  const ends = segmented('Ends', [{ label: 'In 30 days', value: '30' }, { label: 'In 90 days', value: '90', pressed: true }, { label: 'In a year', value: '365' }, { label: 'Never', value: '0' }]);
  const tokens = `<section class="st-sec st-anchor" id="tokens" aria-labelledby="h-tokens"><div class="st-h"><h2 id="h-tokens">Tokens</h2><span class="n">${live.length}</span><p>A token lets a script or an agent act as you on this hub. Anyone who holds it can do what it allows, so keep it like a password.</p></div>
<form class="st-make" data-make-token><label class="sr-only" for="tk-name">Token name</label><input class="field" id="tk-name" name="name" maxlength="100" placeholder="What it is for, like the release pipeline" autocomplete="off" required>${ends}<button class="btn primary" type="submit">${ico('plus', 14)}Make the token</button><p class="st-note bad" role="alert" hidden></p></form>
<div class="st-once" id="st-once" role="status" hidden><span>${ico('check', 14)}<b></b> Copy it now: Vantage shows it this once.</span><div class="st-code"><code></code><button class="btn sm" type="button" data-copy="">Copy</button></div></div>
<div class="st-tbl" id="st-tokens"${live.length ? '' : ' hidden'}><div class="st-tr h"><span>Token</span><span>Reaches</span><span>Ends</span><span></span></div>${live.map((t) => tokenRow(t, now)).join('')}</div>${live.length ? '' : '<p class="st-note st-pad" id="st-none">No tokens yet.</p>'}</section>`;
  const connected = apps.length
    ? `<section class="st-sec" aria-labelledby="h-apps"><div class="st-h"><h2 id="h-apps">Connected apps</h2><span class="n">${apps.length}</span><p>Apps you let in by signing in from them. Each acts as you until you disconnect it.</p></div><div class="st-tbl" style="--cols:minmax(0,1.6fr) minmax(0,1fr) 112px">${apps.map(appRow).join('')}</div></section>`
    : '';
  const connect = `<section class="st-sec st-anchor" id="connect" aria-labelledby="h-connect"><div class="st-h"><h2 id="h-connect">Connect an agent</h2><p>Run this on the machine the agent runs on. It opens your browser once to sign in, then shows up under Your agents.</p></div><div class="st-pad">${agentBox(m.setup)}</div></section>`;
  const subject = `<section class="st-sec" aria-labelledby="h-sub"><div class="st-h"><h2 id="h-sub">Sign-in ID</h2><p>The ID your sign-in service gave you. An admin may ask for it to find your account.</p></div><div class="st-pad"><div class="st-code"><code>${escapeHtml(m.subject)}</code><button class="btn sm" type="button" data-copy="${escapeHtml(m.subject)}">Copy</button></div></div></section>`;
  const body = `${pageHeader({ tile: { form: 'icon', icon: 'link' }, title: 'Tokens and connections', sub: ['What may act as you on this hub, and the apps you let in.'] })}${agents}<section class="st-sec st-anchor" id="delegations"><div class="st-pad st-wrapped">${delegationsSection(m.delegations, m.actors)}</div></section>${tokens}${connected}${connect}${subject}`;
  return settingsPage(m, {
    title: 'Tokens and connections',
    on: { account: 'tokens' },
    body,
    sections: [['Your agents', 'agents'], ['Delegations', 'delegations'], ['Tokens', 'tokens'], ['Connect an agent', 'connect']],
    actions: [{ label: 'Connect an agent', icon: 'plus', href: '#connect', primary: true }],
    script: SCRIPT,
  });
}
