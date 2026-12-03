/**
 * What a workspace's pages say of its tracker mirror (VAN-3076): the mark a
 * mirror and its items wear, the line that says why a locked workspace
 * takes no change, the sister and mirrors in its head, and the switches in
 * its Settings: read-only, shown but not usable on a live mirror, the
 * cutover, and what of the tracker's setup did not come across. Every switch calls the same API as any client.
 */
import { isWorkspaceOwner, workspaceLock, type AccessibleWorkspace } from '../authz.ts';
import type { MirrorView } from '../workspace-mirror.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { trackerName } from '../tracking/mirrored.ts';

export { trackerName };

/** The mark a thing that came from a tracker wears, with words for a screen reader and a hover. */
export function trackerMark(tracker: string, said = `From ${trackerName(tracker)}`): string {
  return `<span class="src-mark" title="${escapeHtml(said)}" role="img" aria-label="${escapeHtml(said)}">${ico('jira', 14)}</span>`;
}

const link = (slug: string, name: string): string => `<a class="link" href="/w/${encodeURIComponent(slug)}">${escapeHtml(name)}</a>`;

/** The line every tab of a locked workspace opens with. */
export function lockLine(ws: AccessibleWorkspace, v: MirrorView): string {
  const lock = workspaceLock(ws);
  if (!lock) return '';
  const m = v.mirror;
  const words = lock === 'mirror' && m
    ? `A live mirror of ${trackerName(m.tracker)} project <b>${escapeHtml(m.project)}</b>. Its connector keeps it current and is the only writer; nobody edits it here until it is cut over.${v.sister ? ` Work going forward lives in ${link(v.sister.slug, v.sister.name)}.` : ''}`
    : 'Read-only. Nobody changes what it holds until its owner or an org admin turns that off in Settings.';
  return `<p class="ws-lock" role="note">${ico('lock', 15)}<span>${words}</span></p>`;
}

/** The head's extra lines: what a mirror mirrors and where it sits, and the mirrors that sit under a native workspace. */
export function mirrorHead(v: MirrorView): string {
  const own = v.mirror ? `<span>${trackerMark(v.mirror.tracker)} ${v.mirror.live ? 'Mirror of' : 'Came from'} ${escapeHtml(trackerName(v.mirror.tracker))} ${escapeHtml(v.mirror.project)}</span>` : '';
  const under = v.sister ? `<span>Under ${link(v.sister.slug, v.sister.name)}</span>` : '';
  const mirrors = v.mirrors.length
    ? `<ul class="ws-mirrors" aria-label="Mirrors">${v.mirrors.map((x) => `<li>${x.tracker ? trackerMark(x.tracker) : ''}${link(x.slug, x.name)}<span>${x.tracker && x.project ? `${x.live ? 'the mirror of' : 'cut over from'} ${escapeHtml(trackerName(x.tracker))} project ${escapeHtml(x.project)}` : 'a workspace under this one'}</span></li>`).join('')}</ul>`
    : '';
  return `${own || under ? `<div class="ws-meta">${own}${under}</div>` : ''}${mirrors}`;
}

/** The Settings tab's source and access part: shown to everyone, usable by the owner and org admins. */
export function sourceSettings(ws: AccessibleWorkspace, v: MirrorView, user: { readonly id: string; readonly admin: boolean }): string {
  const owner = isWorkspaceOwner({ userId: user.id, admin: user.admin }, ws);
  const api = `/api/v1/workspaces/${encodeURIComponent(ws.slug)}`;
  const m = v.mirror;
  const live = m?.live === true;
  const why = live ? 'A live mirror is locked by its source. Cut it over first; then this switch works.' : owner ? 'Nobody changes what it holds while it is on. It stays in every list and search.' : 'Only its owner or an org admin changes this.';
  const ro = `<div class="set-row"><span class="t"><b>Read-only</b><span>${escapeHtml(why)}</span></span><button class="btn" type="button" data-ws-put="${api}/read-only" data-ws-body='${JSON.stringify({ on: !ws.read_only })}' aria-pressed="${ws.read_only}"${live || !owner ? ' disabled' : ''}>${ws.read_only ? 'Turn off read-only' : 'Make read-only'}</button></div>`;
  const gaps = m ? Object.entries(m.unmapped) : [];
  const source = m
    ? `<div class="set-row"><span class="t"><b>${trackerMark(m.tracker)} ${live ? 'Mirror of' : 'Came from'} ${escapeHtml(trackerName(m.tracker))} project ${escapeHtml(m.project)}</b><span>${escapeHtml(m.site)}${live ? '. Its connector writes every ticket here and refreshes on its schedule.' : `. Cut over ${m.cutAt ? m.cutAt.toISOString().slice(0, 10) : ''}; every item keeps its ${escapeHtml(trackerName(m.tracker))} key and link.`}</span>${gaps.length ? `<span>The mapping does not place: ${gaps.map(([what, values]) => `${escapeHtml(what)} (${Object.keys(values).slice(0, 6).map(escapeHtml).join(', ')})`).join('; ')}.</span>` : ''}${m.notCarried.length ? `<details class="ws-setup"><summary>What of ${escapeHtml(trackerName(m.tracker))}'s setup does not come across (${m.notCarried.length})</summary><ul>${m.notCarried.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul></details>` : ''}</span>${live && owner ? `<button class="btn primary" type="button" data-ws-put="${api}/mirror" data-ws-method="DELETE" data-ws-confirm="Cut over from ${escapeHtml(trackerName(m.tracker))} ${escapeHtml(m.project)}? The mirror stops for good and this workspace takes writes at once.">Cut over</button>` : ''}</div>`
    : '';
  const archive = ws.kind === 'team' ? `<div class="set-row"><span class="t"><b>Archive</b><span>${escapeHtml(live ? 'A live mirror is cut over before it is archived.' : owner ? 'Kept whole and read-only, and out of every list, search, and answer for everyone until an org admin restores it.' : 'Only its owner or an org admin archives it.')}</span></span><button class="btn" type="button" data-ws-put="${api}/archive" data-ws-method="POST" data-ws-then="/" data-ws-confirm="Archive ${escapeHtml(ws.name)}? Nobody sees it anywhere, you too, until an org admin restores it."${live || !owner ? ' disabled' : ''}>Archive</button></div>` : '';
  return `<section class="lib" aria-labelledby="s-source"><div class="lib-head"><h2 id="s-source">Source and access</h2></div>${source}${ro}${archive}</section>`;
}

/** Sends a switch's request with the session's CSRF token, then reloads, or says why it did not. */
export const MIRROR_SCRIPT = `document.addEventListener('click',function(e){var b=e.target.closest('[data-ws-put]');if(!b||b.disabled)return;var c=b.getAttribute('data-ws-confirm');if(c&&!confirm(c))return;var t=document.getElementById('toast'),m=document.querySelector('meta[name=csrf]'),h={'content-type':'application/json'},d=b.getAttribute('data-ws-body');if(m)h['x-csrf-token']=m.content;b.disabled=true;
fetch(b.getAttribute('data-ws-put'),{method:b.getAttribute('data-ws-method')||'PUT',headers:h,credentials:'same-origin',body:d||undefined}).then(function(r){if(r.ok){var n=b.getAttribute('data-ws-then');if(n)location.href=n;else location.reload();return}return r.json().then(function(j){t.querySelector('span').textContent=j.error||'That did not work.';t.hidden=false;b.disabled=false})}).catch(function(){t.querySelector('span').textContent='The hub did not answer. Try again.';t.hidden=false;b.disabled=false})});`;
