/**
 * One run (VAN-5017, VAN-3074): what it was handed, its steps folded to one
 * line each, what it changed, and its proof, with the run's Floor card for
 * the acts that are open on it. It reads the same answer `runs/<run>` gives
 * an agent (tracking/runs.ts).
 */
import type { RunWhole } from '../tracking/runs.ts';
import type { FloorRun } from '../floor/read.ts';
import type { Links } from '../text/links.ts';
import { eventWhat } from '../tracking/event-text.ts';
import { whenText } from '../day.ts';
import { tookText } from '../tracking/runs-text.ts';
import { escapeHtml } from './html.ts';
import { keyChip, pageHeader, personLine } from './grammar.ts';
import { agentName, floorCard, money, runStatus, shortWhen } from './floor-card.ts';

/** Where the run's session stood in git when it last beat. */
export interface RunPlace {
  readonly repository?: string;
  readonly branch?: string;
  readonly commit?: string;
  readonly uncommitted?: number;
}

export interface RunView {
  readonly whole: RunWhole;
  /** The run as the Floor reads it, when the reader may see it there. */
  readonly floor: FloorRun | undefined;
  readonly agentId: string | null;
  readonly links: Links;
  readonly place: RunPlace | null;
  readonly reader: string;
  /** The address that reads its steps after the last one shown. */
  readonly more?: string;
}

const chip = (key: string, links: Links): string => keyChip(key, links.get(key)?.url, links.get(key) ? { title: links.get(key)!.title } : undefined);

/** One step: when, on what, and what it did, folded to one line. */
function stepLine(e: RunWhole['events'][number], links: Links, n: number): string {
  return `<li><span class="rn-n">${n}</span><span class="rn-what">${chip(e.key, links)} ${escapeHtml(eventWhat(e.data, e.renewals))}</span><time datetime="${escapeHtml(e.at)}" title="${escapeHtml(whenText(e.at))}">${escapeHtml(shortWhen(e.at))}</time></li>`;
}

/** An item the run worked: where it stands, whether it shipped and in what, and what its finish named as proof. */
function itemRow(i: RunWhole['items'][number], links: Links): string {
  const shipped = i.shipped ? `shipped in ${tookText(Date.parse(i.shipped) - Date.parse(i.claimed))}` : `not shipped, ${i.state}`;
  return `<tr><td>${chip(i.key, links)}</td><td class="rn-title">${escapeHtml(i.title)}</td><td>${escapeHtml(shipped)}</td><td>${i.releases.length ? i.releases.map((r) => `<span class="pill ok">${escapeHtml(r)}</span>`).join(' ') : '<span class="nobody">None yet</span>'}</td></tr>`;
}

export function runBody(v: RunView): string {
  const r = v.whole;
  const f = v.floor;
  const name = agentName({ name: r.agent ?? 'an agent', host: r.machine });
  const title = r.handout?.name ?? r.items[0]?.title ?? r.name;
  const st = f ? runStatus(f, v.reader) : { text: 'finished', tone: 'quiet' as const };
  const took = tookText(Math.max(0, Date.parse(f?.state === 'working' ? new Date().toISOString() : r.last) - Date.parse(r.started)));
  const on = r.items.length ? ` on ${r.items.slice(0, 2).map((i) => chip(i.key, v.links)).join(' and ')}${r.items.length > 2 ? ` and ${r.items.length - 2} more` : ''}` : '';
  const head = pageHeader({ tile: { form: 'agent', label: name, live: !!f?.live }, title, sub: [`A run by ${escapeHtml(name)} for ${escapeHtml(f?.person.name ?? r.person)}${on}, started ${escapeHtml(whenText(r.started))}.`] });
  const chips = `<div class="rn-chips"><span class="pill ${st.tone === 'ok' ? 'ok' : st.tone === 'wait' ? 'warn' : ''}">${escapeHtml(st.text.charAt(0).toUpperCase() + st.text.slice(1))}</span><span class="pill">${escapeHtml(took)}</span><span class="pill">${r.total} step${r.total === 1 ? '' : 's'}</span>${f?.spend ? `<span class="pill">${escapeHtml(money(f.spend.amount, f.spend.currency))}</span>` : ''}</div>`;
  const h = r.handout;
  const handed = h
    ? `<section class="rn-box" aria-labelledby="rn-h"><h2 id="rn-h">What it was handed <span>by ${escapeHtml(h.byName)}, ${escapeHtml(whenText(h.at))}${h.from ? `, from run ${escapeHtml(h.from)}` : ''}</span></h2><blockquote>${escapeHtml(h.words)}</blockquote>${h.items?.length ? `<p>${h.items.map((k) => chip(k, v.links)).join(' ')}</p>` : ''}${h.query ? `<p><code>${escapeHtml(h.query)}</code></p>` : ''}</section>`
    : '';
  const steps = r.events.length ? `<ol class="rn-steps">${r.events.map((e, i) => stepLine(e, v.links, i + 1)).join('')}</ol>${v.more ? `<p class="fl-note"><a href="${escapeHtml(v.more)}">More steps</a></p>` : ''}` : '<p class="fl-note">It took no step on an item you can see.</p>';
  const changed = r.items.length ? `<div class="ag-tablebox"><table class="rn-items"><thead><tr><th>Item</th><th>Title</th><th>Where it stands</th><th>Released in</th></tr></thead><tbody>${r.items.map((i) => itemRow(i, v.links)).join('')}</tbody></table></div>` : '<p class="fl-note">It changed no item you can see.</p>';
  const filed = r.filed.length ? `<p class="rn-filed">Filed during the run: ${r.filed.map((x) => chip(x.key, v.links)).join(' ')}</p>` : '';
  const proofs = r.items.flatMap((i) => i.proof.map((p) => ({ key: i.key, p })));
  const summaries = r.items.filter((i) => i.summary);
  const proof = proofs.length || summaries.length
    ? `${summaries.map((i) => `<p class="rn-sum">${chip(i.key, v.links)} ${escapeHtml(i.summary!.split('\n')[0]!.slice(0, 300))}</p>`).join('')}${proofs.length ? `<ul class="rn-proof">${proofs.map((x) => `<li>${chip(x.key, v.links)} <code>${escapeHtml(x.p)}</code></li>`).join('')}</ul>` : ''}`
    : '<p class="fl-note">It has not finished an item with a record yet, so it names no proof.</p>';
  const p = v.place;
  const where = p && (p.repository || p.branch) ? `<dt>Where it stood</dt><dd>${escapeHtml([p.repository, p.branch ? `branch ${p.branch}` : '', p.commit ? `at ${p.commit.slice(0, 9)}` : '', p.uncommitted ? `${p.uncommitted} files not committed` : ''].filter(Boolean).join(', '))}</dd>` : '';
  const facts = `<dl class="ag-id"><dt>Run</dt><dd><code>${escapeHtml(r.id.slice(0, 12))}</code></dd><dt>Agent</dt><dd>${v.agentId ? `<a href="/agents/${encodeURIComponent(v.agentId)}">${escapeHtml(name)}</a>` : escapeHtml(name)}</dd><dt>For</dt><dd>${personLine(r.person)}</dd>${r.client ? `<dt>Through</dt><dd>${escapeHtml(r.client)}</dd>` : ''}<dt>Window</dt><dd>${escapeHtml(shortWhen(r.started))} to ${escapeHtml(shortWhen(r.last))}</dd>${where}</dl>`;
  const beside = [r.before ? `<a class="btn sm" href="/runs/${encodeURIComponent(r.before.id)}">Run before</a>` : '', r.after ? `<a class="btn sm" href="/runs/${encodeURIComponent(r.after.id)}">Run after</a>` : ''].join('');
  const side = `<aside class="ag-side">${f && f.state !== 'finished' ? `<section aria-label="Now">${floorCard(f, { reader: v.reader })}</section>` : ''}<section aria-labelledby="rn-run"><h2 class="fl-h" id="rn-run">Run</h2>${facts}${beside ? `<div class="rn-beside">${beside}</div>` : ''}</section></aside>`;
  return `<div class="fl-page ag-page">${head}${chips}<div class="ag-cols"><div class="ag-main">${handed}<section aria-labelledby="rn-steps"><h2 class="fl-h" id="rn-steps">Steps <span>${r.total}, one line each</span></h2>${steps}</section><section aria-labelledby="rn-changed"><h2 class="fl-h" id="rn-changed">What it changed <span>${r.items.length} item${r.items.length === 1 ? '' : 's'}</span></h2>${changed}${filed}</section><section aria-labelledby="rn-proof"><h2 class="fl-h" id="rn-proof">Proof</h2>${proof}</section></div>${side}</div></div>`;
}
