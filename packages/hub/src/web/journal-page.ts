/**
 * A workspace's Journal tab (VAN-3083): it opens on today, reads one day
 * at a time, moves by day, and browses dates on a calendar that marks the
 * days written. A person edits a day by hand, sees its versions with who
 * wrote each and through which agent, compares one with the day as it
 * stands, and rolls back to any one; a rollback is a new version. Every
 * write goes through the journal routes under /api/v1.
 */
import { renderDoc, RESTRICTED_CSS } from '@vantage/render';
import type { AppContext } from '../context.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { clockOf, dayOf } from '../day.ts';
import { unifiedDiff } from '../documents/merge.ts';
import { dayText, dayVersion, dayVersions, isDay, journalDays, type DayState, type DayVersion } from '../journal/store.ts';
import { escapeHtml } from './html.ts';
import { areaOf, ownSpace } from '../areas/area.ts';
import { placedPassages, type PlacedPassage } from '../journal/passage.ts';
import { ico } from './icons.ts';

export interface JournalView {
  readonly slug: string;
  /** A person may write it: their own journal. A team journal only reads until its writer ships. */
  readonly writable: boolean;
  readonly day: string;
  readonly today: string;
  readonly state: DayState;
  readonly versions: readonly DayVersion[];
  /** The month the calendar shows, YYYY-MM, and the days in it that have a page. */
  readonly month: string;
  readonly written: ReadonlySet<string>;
  /** An old version opened to read. */
  readonly viewing?: { readonly version: DayVersion; readonly text: string };
  /** An old version compared with the day as it stands. */
  readonly compare?: { readonly version: DayVersion; readonly diff: string };
  /** The same day in its person's restricted area, for them alone (VAN-2025): the day as parts in reading order, each moved passage back where it sat, and what else the area wrote that day. */
  readonly area?: { readonly slug: string; readonly parts: readonly DayPart[]; readonly rest: string };
}

/** A stretch of a day as its person reads it: open text, or a passage kept in their restricted area. */
export interface DayPart {
  readonly restricted: boolean;
  readonly text: string;
}

/**
 * Sets each moved passage back where it sat on the open day (VAN-2025): after the words it followed,
 * when they still read there once. A passage whose place is gone, and whatever else the area wrote
 * that day, is the rest.
 */
export function interlace(open: string, area: string, placed: readonly PlacedPassage[]): { parts: DayPart[]; rest: string } {
  let rest = area;
  const cuts: { at: number; text: string }[] = [];
  for (const x of placed) {
    const inArea = rest.indexOf(x.text);
    if (inArea < 0) continue;
    const found = x.anchor ? open.indexOf(x.anchor) : 0;
    if (found < 0 || (x.anchor && open.indexOf(x.anchor, found + 1) >= 0)) continue;
    cuts.push({ at: x.anchor ? found + x.anchor.length : 0, text: x.text });
    rest = `${rest.slice(0, inArea).trimEnd()}\n\n${rest.slice(inArea + x.text.length).trimStart()}`.trim();
  }
  cuts.sort((a, b) => a.at - b.at);
  const parts: DayPart[] = [];
  let from = 0;
  for (const c of cuts) {
    const before = open.slice(from, c.at).trim();
    if (before) parts.push({ restricted: false, text: before });
    parts.push({ restricted: true, text: c.text });
    from = c.at;
  }
  const tail = open.slice(from).trim();
  if (tail) parts.push({ restricted: false, text: tail });
  return { parts, rest: rest.trim() };
}

const MONTH = /^\d{4}-\d{2}$/;

const shift = (day: string, days: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

function shiftMonth(month: string, by: number): string {
  const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}

/** The day in the reader's own area, when the journal is their personal one and the area wrote that day. */
async function areaDay(ctx: AppContext, ws: AccessibleWorkspace, readerId: string, day: string, open: string): Promise<JournalView['area']> {
  if (ws.kind !== 'personal' || ws.owner_user_id !== readerId) return undefined;
  const area = await areaOf(ctx.db, ws.org_id, readerId);
  if (!area || area.disabled_at) return undefined;
  const text = (await dayText(ctx, { id: area.id, org_id: ws.org_id }, day)).text.trim();
  return text ? { slug: area.slug, ...interlace(open, text, await placedPassages(ctx, area.id, day)) } : undefined;
}

/** What the Journal tab shows for the query it was opened with: ?day, ?month, ?v (a version to read), ?cmp (a version to compare). */
export async function journalView(ctx: AppContext, ws: AccessibleWorkspace, q: Readonly<Record<string, string | undefined>>, readerId: string): Promise<JournalView> {
  const today = dayOf();
  // A restricted area writes few days: it opens on the last one it wrote, never on an empty today (VAN-2025).
  const last = ws.kind === 'area' && !q['day'] ? (await journalDays(ctx, ws.id, {}, 1))[0]?.day : undefined;
  const day = q['day'] && isDay(q['day']) ? q['day'] : (last ?? today);
  const month = q['month'] && MONTH.test(q['month']) ? q['month'] : day.slice(0, 7);
  const [state, versions, days] = await Promise.all([dayText(ctx, ws, day), dayVersions(ctx, ws.id, day, 100), journalDays(ctx, ws.id, { from: `${month}-01`, to: `${month}-31` }, 31)]);
  const pick = async (id: string | undefined): Promise<{ version: DayVersion; text: string } | undefined> => (id ? dayVersion(ctx, ws, day, id).catch(() => undefined) : undefined);
  const viewing = await pick(q['v']);
  const old = await pick(q['cmp']);
  const compare = old ? { version: old.version, diff: unifiedDiff(`version of ${clockOf(old.version.createdAt)}`, old.text, 'as it stands', state.text) } : undefined;
  const area = await areaDay(ctx, ws, readerId, day, state.text);
  // The owner's calendar marks a day their area wrote too, so a day that is all restricted still shows as written.
  const own = ws.kind === 'personal' && ws.owner_user_id === readerId ? await areaOf(ctx.db, ws.org_id, readerId) : undefined;
  const areaDays = own && !own.disabled_at ? await journalDays(ctx, own.id, { from: `${month}-01`, to: `${month}-31` }, 31) : [];
  return { ...(area ? { area } : {}), slug: ws.slug, writable: ownSpace(ws) && ws.role === 'author', day, today, state, versions, month, written: new Set([...days, ...areaDays].map((d) => d.day)), ...(viewing ? { viewing } : {}), ...(compare ? { compare } : {}) };
}

/** A link on the tab, escaped for an attribute. */
const tab = (v: Pick<JournalView, 'slug'>, params: Record<string, string>): string => escapeHtml(`/w/${encodeURIComponent(v.slug)}?${new URLSearchParams({ tab: 'journal', ...params }).toString()}`);

const longDay = (day: string): string => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });

/** The month's calendar, its weeks starting on the reader's first day (their `week.start` preference), with the days written marked and the day open current. */
function calendar(v: JournalView, sunday: boolean): string {
  const first = new Date(`${v.month}-01T00:00:00Z`);
  const lead = sunday ? first.getUTCDay() : (first.getUTCDay() + 6) % 7;
  const length = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const cells: string[] = Array.from({ length: lead }, () => '<span></span>');
  for (let d = 1; d <= length; d++) {
    const day = `${v.month}-${String(d).padStart(2, '0')}`;
    const on = v.written.has(day);
    const label = `${longDay(day)}${on ? ', written' : ''}`;
    cells.push(`<a href="${tab(v, { day })}" class="${on ? 'on' : ''}${day === v.today ? ' today' : ''}" aria-label="${escapeHtml(label)}"${day === v.day ? ' aria-current="date"' : ''}>${d}</a>`);
  }
  const title = first.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const heads = (sunday ? ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] : ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']).map((h) => `<span aria-hidden="true">${h}</span>`).join('');
  return `<nav class="jr-cal" aria-label="Days of ${escapeHtml(title)}"><div class="jr-cal-head"><a class="btn sm icon ghost" href="${tab(v, { day: v.day, month: shiftMonth(v.month, -1) })}" aria-label="Month before">${ico('left', 14)}</a><b>${escapeHtml(title)}</b><a class="btn sm icon ghost" href="${tab(v, { day: v.day, month: shiftMonth(v.month, 1) })}" aria-label="Month after">${ico('right', 14)}</a></div><div class="jr-cal-grid">${heads}${cells.join('')}</div><p class="jr-cal-key">${v.written.size} day${v.written.size === 1 ? '' : 's'} written this month</p></nav>`;
}

const who = (x: DayVersion): string => `${escapeHtml(x.author ?? 'someone')} ${x.agent ? `via ${escapeHtml(x.agent)}` : 'by hand'}`;

function versionList(v: JournalView): string {
  if (!v.versions.length) return '<p class="none-here">No versions yet.</p>';
  const rows = v.versions.map((x, i) => {
    const current = i === 0;
    const acts = current
      ? '<span class="pill">Current</span>'
      : `<a class="link" href="${tab(v, { day: v.day, v: x.id })}">Read</a> <a class="link" href="${tab(v, { day: v.day, cmp: x.id })}">Compare</a>${v.writable ? ` <button type="button" class="btn sm" data-journal-rollback="${escapeHtml(x.id)}">Roll back</button>` : ''}`;
    return `<li><span class="jr-v-when">${escapeHtml(clockOf(x.createdAt))}</span><span class="jr-v-who">${who(x)}${x.rollbackOf ? ' · rollback' : ''}</span><span class="jr-v-acts">${acts}</span></li>`;
  });
  return `<ol class="jr-versions">${rows.join('')}</ol>`;
}

function dayBody(v: JournalView): string {
  if (v.compare) return `<div class="jr-note">Comparing the version of ${escapeHtml(clockOf(v.compare.version.createdAt))}, ${who(v.compare.version)}, with the day as it stands. <a class="link" href="${tab(v, { day: v.day })}">Close</a></div><pre class="jr-diff">${escapeHtml(v.compare.diff)}</pre>`;
  if (v.viewing) {
    const back = v.writable ? ` <button type="button" class="btn sm" data-journal-rollback="${escapeHtml(v.viewing.version.id)}">Roll back to this</button>` : '';
    return `<div class="jr-note">The version of ${escapeHtml(clockOf(v.viewing.version.createdAt))}, ${who(v.viewing.version)}. <a class="link" href="${tab(v, { day: v.day })}">Back to the day</a>${back}</div><div class="rec-body jr-text">${renderDoc(`journal-${v.day}`, v.viewing.text).html}</div>`;
  }
  const s = v.state;
  const areaHref = v.area ? escapeHtml(`/w/${encodeURIComponent(v.area.slug)}?${new URLSearchParams({ tab: 'journal', day: v.day }).toString()}`) : '';
  const restricted = (id: string, body: string): string => `<section class="jr-area" aria-label="Restricted"><p class="jr-area-tag">${ico('lock', 14)}Restricted</p><div class="rec-body jr-text">${renderDoc(id, body).html}</div><p class="jr-meta">Only you see this. It is kept in <a class="link" href="${areaHref}">your restricted area</a>, and nothing in it leaves you.</p></section>`;
  const placed = v.area?.parts.some((x) => x.restricted) ?? false;
  const text = placed
    ? v.area!.parts.map((x, i) => (x.restricted ? restricted(`journal-area-${v.day}-${i}`, x.text) : `<div class="rec-body jr-text">${renderDoc(`journal-${v.day}-${i}`, x.text).html}</div>`)).join('')
    : s.text.trim() ? `<div class="rec-body jr-text">${renderDoc(`journal-${v.day}`, s.text).html}</div>` : `<p class="none-here">Nothing written on this day${v.writable ? ' yet' : ''}.</p>`;
  const meta = s.head ? `<p class="jr-meta">Last written ${escapeHtml(clockOf(s.head.createdAt))}, ${who(s.head)}. Revision <code>${s.revision}</code>.</p>` : '';
  const edit = v.writable
    ? `<details class="jr-edit"${s.head ? '' : ' open'}><summary class="btn sm">${ico('code', 14)}Edit by hand</summary><form data-journal-save="/api/v1/workspaces/${encodeURIComponent(v.slug)}/journal/${v.day}" data-revision="${s.revision}"><label class="sr-only" for="jr-text">The page for ${escapeHtml(longDay(v.day))}</label><textarea class="field" id="jr-text" name="text" rows="18" spellcheck="true">${escapeHtml(s.text)}</textarea><div class="jr-edit-acts"><button type="submit" class="btn primary">Save</button><span class="jr-hint">Every save is a version you can roll back.</span></div></form></details>`
    : '';
  const area = v.area?.rest ? restricted(`journal-area-${v.day}`, v.area.rest) : '';
  return `${text}${meta}${area}${edit}`;
}

/** The Journal tab's body. */
export function journalTab(v: JournalView, weekStart: 'monday' | 'sunday' = 'monday'): string {
  const nav = `<div class="jr-nav"><a class="btn sm icon" href="${tab(v, { day: shift(v.day, -1) })}" aria-label="The day before">${ico('left', 14)}</a><h2 id="t-head">${escapeHtml(longDay(v.day))}</h2><a class="btn sm icon" href="${tab(v, { day: shift(v.day, 1) })}" aria-label="The day after">${ico('right', 14)}</a>${v.day === v.today ? '<span class="pill">Today</span>' : `<a class="btn sm" href="${tab(v, {})}">Today</a>`}</div>`;
  const side = `<aside class="jr-side">${calendar(v, weekStart === 'sunday')}<section aria-labelledby="jr-vh"><h3 class="sub-head" id="jr-vh">Versions of this day</h3>${versionList(v)}</section></aside>`;
  const api = `/api/v1/workspaces/${encodeURIComponent(v.slug)}/journal/${v.day}`;
  return `<section class="jr" aria-labelledby="t-head" data-journal-api="${api}" data-revision="${v.state.revision}">${nav}<div class="jr-body"><article class="jr-day">${dayBody(v)}</article>${side}</div></section>`;
}

/** Saves a hand edit against the revision the page was read at, and rolls back to a version; a day that moved since says so and keeps the text typed. */
export const JOURNAL_SCRIPT = `(function(){function say(m){var t=document.getElementById('toast');if(!t)return;t.querySelector('span').textContent=m;t.hidden=false;setTimeout(function(){t.hidden=true},5000)}
function send(method,url,body){var m=document.querySelector('meta[name=csrf]'),h={'content-type':'application/json'};if(m)h['x-csrf-token']=m.content;return fetch(url,{method:method,headers:h,credentials:'same-origin',body:JSON.stringify(body)}).then(function(r){return r.json().then(function(j){return{status:r.status,j:j}})})}
function done(x){if(x.status===200){location.reload();return}if(x.status===409){say('This day changed since you opened it, and nothing was saved. Copy your text, then reload to see the day as it stands.');return}say(x.j.error||'That did not work.')}
document.addEventListener('submit',function(e){var f=e.target.closest('form[data-journal-save]');if(!f)return;e.preventDefault();var b=f.querySelector('button[type=submit]');b.disabled=true;send('PUT',f.getAttribute('data-journal-save'),{text:f.querySelector('textarea').value,revision:f.getAttribute('data-revision')}).then(done).catch(function(){say('Could not save. Try again.')}).finally(function(){b.disabled=false})});
document.addEventListener('click',function(e){var b=e.target.closest('[data-journal-rollback]');if(!b||b.disabled)return;var s=b.closest('[data-journal-api]');b.disabled=true;send('POST',s.getAttribute('data-journal-api')+'/rollback',{version:b.getAttribute('data-journal-rollback'),revision:s.getAttribute('data-revision')}).then(function(x){if(x.status===200){location.href=location.pathname+'?tab=journal&day='+encodeURIComponent(x.j.day);return}done(x)}).catch(function(){say('Could not save. Try again.')}).finally(function(){b.disabled=false})})})();`;

/** The Journal tab's own look; every value names a token. */
export const JOURNAL_CSS = `
.jr{display:flex;flex-direction:column;gap:18px}
.jr-nav{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.jr-nav h2{margin:0;font:650 var(--fs-xl)/1.2 var(--display);letter-spacing:-.01em}
.jr-body{display:grid;grid-template-columns:minmax(0,1fr) minmax(240px,280px);gap:32px;align-items:start}
.jr-day{min-width:0;display:flex;flex-direction:column;gap:12px}
.jr-meta,.jr-hint,.jr-cal-key{margin:0;color:var(--muted);font-size:var(--fs-s)}
.jr-note{padding:10px 12px;border-radius:var(--r-m);background:var(--sunken);font-size:var(--fs-s)}
${RESTRICTED_CSS}
.jr-area{display:flex;flex-direction:column;gap:8px;padding:12px 14px;border:1px solid var(--bad-line);border-left-width:3px;border-radius:var(--r-m);background:var(--bad-bg)}
.jr-area-tag{display:inline-flex;align-items:center;gap:6px;margin:0;color:var(--bad-ink);font:650 var(--fs-xs)/1 var(--sans);letter-spacing:.06em;text-transform:uppercase}
.jr-diff{margin:0;padding:12px;border-radius:var(--r-m);background:var(--sunken);font:var(--fs-s)/1.5 var(--mono);white-space:pre-wrap;overflow-wrap:anywhere}
.jr-edit summary{list-style:none;display:inline-flex;gap:6px;cursor:pointer}
.jr-edit summary::-webkit-details-marker{display:none}
.jr-edit form{display:flex;flex-direction:column;gap:10px;margin-top:10px}
.jr-edit textarea{width:100%;min-height:320px;font:var(--fs-m)/1.55 var(--mono);resize:vertical}
.jr-edit-acts{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.jr-side{display:flex;flex-direction:column;gap:20px}
.jr-cal{border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);padding:12px}
.jr-cal-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px}
.jr-cal-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:2px;text-align:center;font-size:var(--fs-s)}
.jr-cal-grid>span{color:var(--muted);font-size:var(--fs-xs);padding:2px 0}
.jr-cal-grid a{position:relative;display:flex;align-items:center;justify-content:center;min-height:32px;border-radius:var(--r-s);color:var(--ink2);text-decoration:none}
.jr-cal-grid a:hover{background:var(--hover)}
.jr-cal-grid a.on{color:var(--ink);font-weight:650}
.jr-cal-grid a.on::after{content:"";position:absolute;bottom:4px;width:4px;height:4px;border-radius:var(--r-pill);background:var(--accent)}
.jr-cal-grid a.today{box-shadow:inset 0 0 0 1px var(--line2)}
.jr-cal-grid a[aria-current=date]{background:var(--accent-soft);color:var(--accent-ink)}
.jr-versions{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}
.jr-versions li{display:grid;grid-template-columns:1fr;gap:2px;padding:8px 10px;border-radius:var(--r-m)}
.jr-versions li:hover{background:var(--hover)}
.jr-v-when{font-size:var(--fs-s);font-variant-numeric:tabular-nums}
.jr-v-who{color:var(--muted);font-size:var(--fs-s)}
.jr-v-acts{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:var(--fs-s)}
@media (max-width:860px){.jr-body{grid-template-columns:minmax(0,1fr)}}
`;
