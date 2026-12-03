/**
 * What a workspace's pages say of its tracker mirror (VAN-3076): the mark a
 * mirror and its items wear, the line that says why a locked workspace
 * takes no change, the sister and mirrors in its head, and the switches in
 * its Settings: read-only, shown but not usable on a live mirror, the
 * cutover, the workspace a copy sits under, and what of the tracker's
 * setup did not come across. Every switch calls the same API as any client.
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
    ? `Copied from ${trackerName(m.tracker)} project <b>${escapeHtml(m.project)}</b>. Edit it there until you switch over.${v.sister ? ` New work goes in ${link(v.sister.slug, v.sister.name)}.` : ''}`
    : 'Read-only. Its owner or an org admin can turn this off in Settings.';
  return `<p class="ws-lock" role="note">${ico('lock', 15)}<span>${words}</span></p>`;
}

/** The head's extra lines: what a mirror mirrors and where it sits, and the mirrors that sit under a native workspace. */
export function mirrorHead(v: MirrorView): string {
  const own = v.mirror ? `<span>${trackerMark(v.mirror.tracker)} ${v.mirror.live ? 'Copied from' : 'Moved from'} ${escapeHtml(trackerName(v.mirror.tracker))} ${escapeHtml(v.mirror.project)}</span>` : '';
  const under = v.sister ? `<span>Under ${link(v.sister.slug, v.sister.name)}</span>` : '';
  const mirrors = v.mirrors.length
    ? `<ul class="ws-mirrors" aria-label="Copies">${v.mirrors.map((x) => `<li>${x.tracker ? trackerMark(x.tracker) : ''}${link(x.slug, x.name)}<span>${x.tracker && x.project ? `${x.live ? 'copied from' : 'moved from'} ${escapeHtml(trackerName(x.tracker))} project ${escapeHtml(x.project)}` : 'a workspace under this one'}</span></li>`).join('')}</ul>`
    : '';
  return `${own || under ? `<div class="ws-meta">${own}${under}</div>` : ''}${mirrors}`;
}

/** The Settings tab's source and access part: shown to everyone, usable by the owner and org admins. */
export function sourceSettings(ws: AccessibleWorkspace, v: MirrorView, user: { readonly id: string; readonly admin: boolean }, sisters: readonly { readonly slug: string; readonly name: string }[] = []): string {
  const owner = isWorkspaceOwner({ userId: user.id, admin: user.admin }, ws);
  const api = `/api/v1/workspaces/${encodeURIComponent(ws.slug)}`;
  const m = v.mirror;
  const live = m?.live === true;
  const why = live ? 'This is a copy from another tool. Switch over first, then this works.' : owner ? 'Nobody can change it while this is on. It still shows in lists and search.' : 'Only its owner or an org admin can change this.';
  const ro = `<div class="set-row"><span class="t"><b>Read-only</b><span>${escapeHtml(why)}</span></span><button class="btn" type="button" data-ws-put="${api}/read-only" data-ws-body='${JSON.stringify({ on: !ws.read_only })}' aria-pressed="${ws.read_only}"${live || !owner ? ' disabled' : ''}>${ws.read_only ? 'Turn off read-only' : 'Make read-only'}</button></div>`;
  const gaps = m ? Object.entries(m.unmapped) : [];
  const source = m
    ? `<div class="set-row"><span class="t"><b>${trackerMark(m.tracker)} ${live ? 'Copied from' : 'Moved from'} ${escapeHtml(trackerName(m.tracker))} project ${escapeHtml(m.project)}</b><span>${escapeHtml(m.site)}${live ? '. It updates from there on a schedule.' : `. Switched over ${m.cutAt ? m.cutAt.toISOString().slice(0, 10) : ''}. Every item keeps its ${escapeHtml(trackerName(m.tracker))} key and link.`}</span>${gaps.length ? `<span>Not copied: ${gaps.map(([what, values]) => `${escapeHtml(what)} (${Object.keys(values).slice(0, 6).map(escapeHtml).join(', ')})`).join('; ')}.</span>` : ''}${m.notCarried.length ? `<details class="ws-setup"><summary>Setup from ${escapeHtml(trackerName(m.tracker))} that did not copy (${m.notCarried.length})</summary><ul>${m.notCarried.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul></details>` : ''}</span>${live && owner ? `<button class="btn primary" type="button" data-ws-put="${api}/mirror" data-ws-method="DELETE" data-ws-confirm="Switch over from ${escapeHtml(trackerName(m.tracker))} ${escapeHtml(m.project)}? Copying stops for good, and you can edit here right away.">Switch over</button>` : ''}</div>`
    : '';
  const archive = ws.kind === 'team' ? `<div class="set-row"><span class="t"><b>Archive</b><span>${escapeHtml(live ? 'Switch over before you archive it.' : owner ? 'Hides it from every list and search, and makes it read-only. An org admin can restore it.' : 'Only its owner or an org admin can archive it.')}</span></span><button class="btn" type="button" data-ws-put="${api}/archive" data-ws-method="POST" data-ws-then="/" data-ws-confirm="Archive ${escapeHtml(ws.name)}? Nobody sees it anywhere, you too, until an org admin restores it."${live || !owner ? ' disabled' : ''}>Archive</button></div>` : '';
  // A copy sits under the native workspace its team works in; a workspace with copies of its own is a sister, never under one.
  const sister = owner && (m || v.sister) && !v.mirrors.length
    ? `<form class="set-row" data-ws-form="PUT" data-url="${api}/sister"><span class="t"><b>Sits under</b><span>${v.sister ? escapeHtml(v.sister.name) : 'No workspace'}. The workspace where this copy's team works now.</span></span><label class="sr-only" for="sp-sister">Sits under</label><select class="field" id="sp-sister" name="sister" data-null><option value="">No workspace</option>${sisters.map((x) => `<option value="${escapeHtml(x.slug)}"${x.slug === v.sister?.slug ? ' selected' : ''}>${escapeHtml(x.name)}</option>`).join('')}</select><button class="btn" type="submit">Save</button></form>`
    : '';
  return `<section class="lib" aria-labelledby="s-source"><div class="lib-head"><h2 id="s-source">Source and access</h2></div>${source}${sister}${ro}${archive}</section>`;
}

/** Sends a switch's request with the session's CSRF token, then reloads, or says why it did not. */
export const MIRROR_SCRIPT = `document.addEventListener('click',function(e){var b=e.target.closest('[data-ws-put]');if(!b||b.disabled)return;var c=b.getAttribute('data-ws-confirm');if(c&&!confirm(c))return;var t=document.getElementById('toast'),m=document.querySelector('meta[name=csrf]'),h={'content-type':'application/json'},d=b.getAttribute('data-ws-body');if(m)h['x-csrf-token']=m.content;b.disabled=true;
fetch(b.getAttribute('data-ws-put'),{method:b.getAttribute('data-ws-method')||'PUT',headers:h,credentials:'same-origin',body:d||undefined}).then(function(r){if(r.ok){var n=b.getAttribute('data-ws-then');if(n)location.href=n;else location.reload();return}return r.json().then(function(j){t.querySelector('span').textContent=j.error||'That did not work.';t.hidden=false;b.disabled=false})}).catch(function(){t.querySelector('span').textContent='Vantage did not answer. Try again.';t.hidden=false;b.disabled=false})});`;
