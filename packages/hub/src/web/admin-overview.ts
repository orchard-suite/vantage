/**
 * The admin Overview at /admin: how the hub answers now, what the hub holds, who acts on work each
 * day (people, agents, and tokens), what the disk holds, what needs an admin first
 * (the governance findings, then approvals and failed runs), and the
 * latest admin acts. It draws only what the hub records.
 */
import type { Finding } from '../governance/findings.ts';
import type { Footprint } from './admin-data.ts';
import { sumDisk } from './admin-data.ts';
import { ADMIN_ACT_WORDS, type DayActs, type Health, type OverviewFacts } from './admin-overview-data.ts';
import { adminPage, bytes, diskBar, diskKey, type AdminFrame } from './admin-kit.ts';
import { escapeHtml } from './html.ts';
import { pageHeader } from './grammar.ts';
import { plural, when } from './library.ts';
import { who } from './people.ts';

export interface AdminOverviewModel extends AdminFrame {
  readonly footprint: Footprint;
  readonly facts: OverviewFacts;
  readonly findings: readonly Finding[];
  /** Approvals waiting and runs that failed, as lines (admin.ts `flowAttention`). */
  readonly flows: readonly string[];
}

/** How many findings the Overview names before it sends the reader to Governance. */
const FIRST = 4;

const SEVERITY_ORDER = { high: 0, medium: 1, low: 2 } as const;

const n = (x: number): string => x.toLocaleString('en-US');

/** Who acted on work, by what each credential proves (VAN-3102): people, agents, and tokens drawn by day; imports, connectors, and the hub named beside, since none of them is work done that day. Days before the log starts are left out, not drawn as zero. */
function actsPanel(f: OverviewFacts): string {
  const a = f.acts;
  const days = a.since ? a.days.filter((d) => d.day >= a.since!) : a.days;
  const sum = (d: DayActs): number => d.people + d.agents + d.tokens;
  const top = Math.max(1, ...days.map(sum));
  const by = (k: 'people' | 'agents' | 'tokens'): number => days.reduce((s, d) => s + d[k], 0);
  const [people, agents, tokens] = [by('people'), by('agents'), by('tokens')];
  const last = days[days.length - 1];
  const bars = days.map((d) => `<i style="height:${((sum(d) / top) * 100).toFixed(1)}%" title="${escapeHtml(`${d.day}: ${d.people} by people, ${d.agents} by agents, ${d.tokens} by tokens`)}"><b class="a" style="flex:${d.agents}"></b><b class="t" style="flex:${d.tokens}"></b><b class="p" style="flex:${d.people}"></b></i>`).join('');
  const span = a.since ? `${plural(days.length, 'day')}, since the log starts` : `last ${days.length} days`;
  const label = `Acts on work items per day, ${span}: ${n(people)} by people, ${n(agents)} by agents, ${n(tokens)} by tokens.`;
  const big = last ? `${n(sum(last))}<small>today: ${n(last.people)} by people, ${n(last.agents)} by agents, ${n(last.tokens)} by tokens</small>` : '0';
  const apart = [a.imports ? `${n(a.imports)} by imports` : '', a.apps ? `${n(a.apps)} by connectors and modules` : '', a.hub ? `${n(a.hub)} by the hub` : ''].filter(Boolean);
  return `<div class="st-panel"><h3>Who acts on work<small>Acts on items per day, ${escapeHtml(span)}</small></h3><div class="st-big">${big}</div>
<div class="st-bars" role="img" aria-label="${escapeHtml(label)}">${bars}</div><div class="st-axis"><span>${escapeHtml(days[0]?.day.slice(5) ?? '')}</span><span>${escapeHtml(last?.day.slice(5) ?? '')}</span></div>
<div class="st-key"><span>In ${escapeHtml(span)}:</span><span><i class="st-k-people"></i>People ${n(people)}</span><span><i class="st-k-agents"></i>Agents ${n(agents)}</span><span><i class="st-k-tokens"></i>Tokens ${n(tokens)}</span></div>${apart.length ? `<p class="st-note">Not drawn: ${escapeHtml(apart.join(', '))}.</p>` : ''}</div>`;
}

/** Seconds as a person reads a span: 40s, 12m, 3h, 2d. */
const span = (s: number): string => (s < 60 ? `${s}s` : s < 3600 ? `${Math.round(s / 60)}m` : s < 172_800 ? `${Math.round(s / 3600)}h` : `${Math.round(s / 86_400)}d`);

/** How the hub answers now, from what this process can measure; each part green, amber past its line, red when it does not answer. */
function healthStrip(h: Health): string {
  const part = (tone: 'ok' | 'warn' | 'bad', text: string): string => `<span class="st-hp ${tone}"><i aria-hidden="true"></i>${text}</span>`;
  const parts = [
    h.dbMs === null ? part('bad', 'Database does not answer') : part(h.dbMs > 250 ? 'warn' : 'ok', `Database ${h.dbMs} ms`),
    h.jobsDue === null ? part('bad', 'Jobs unread') : part(h.jobsDue > 50 ? 'warn' : 'ok', h.jobsDue ? `${plural(h.jobsDue, 'job')} due, not taken yet` : 'No job waits'),
    h.indexLag === null ? '' : part(h.indexLag > 600 ? 'warn' : 'ok', h.indexLag ? `Search index ${span(h.indexLag)} behind` : 'Search index current'),
    part('ok', `Memory ${bytes(h.rssBytes)}`),
    part('ok', `Up ${span(h.upSeconds)}`),
  ].filter(Boolean);
  const bad = parts.some((p) => p.includes(' bad"')) ? 'Something does not answer' : parts.some((p) => p.includes(' warn"')) ? 'Answering, with a lag' : 'Every part answers';
  return `<div class="st-health" role="status"><b>${bad}</b>${parts.join('')}<small>Response times go to the telemetry collector; this process does not keep them.</small></div>`;
}

function diskPanel(fp: Footprint): string {
  const all = fp.workspaces.reduce((s, w) => s + w.bytes, 0);
  const disk = sumDisk(fp.workspaces.map((w) => w.disk));
  return `<div class="st-panel"><h3>What the disk holds<small>${bytes(all)}</small></h3><div class="adm-disk">${diskBar(disk, all, `${bytes(all)} on disk by kind`)}${diskKey(disk)}</div><p class="st-note">Rendered pictures rebuild from their diagrams, so they can be cleared at any time.</p></div>`;
}

function needs(m: AdminOverviewModel): string {
  const sorted = [...m.findings].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  const purging = m.footprint.workspaces.filter((w) => w.purgeAfter).length;
  const rows = [
    ...sorted.slice(0, FIRST).map((f) => `<div class="st-find"><span class="st-dot ${f.severity}" aria-label="${f.severity}"></span><div><b>${escapeHtml(f.title)}</b><small>${escapeHtml(f.detail)}</small></div><a class="btn sm" href="${escapeHtml(f.href)}">Open</a></div>`),
    ...m.flows.map((line) => `<div class="st-find"><span class="st-dot medium" aria-label="medium"></span><div><b>${escapeHtml(line)}</b><small>Connectors and publications.</small></div><a class="btn sm" href="/admin/flows">Review</a></div>`),
    ...(purging ? [`<div class="st-find"><span class="st-dot high" aria-label="high"></span><div><b>${plural(purging, 'workspace')} deleted, purged soon</b><small>Restore one before its grace period ends to keep it.</small></div><a class="btn sm" href="/admin/workspaces#s-off">Review</a></div>`] : []),
  ];
  const count = m.findings.length > FIRST ? `<span class="n">${FIRST} of ${m.findings.length} findings</span>` : '';
  return `<div class="st-stack"><h2 class="st-hsec">Needs an admin first ${count}<span class="sp"></span><a class="btn sm" href="/admin/governance">All findings</a></h2>${rows.length ? `<div class="st-tbl">${rows.join('')}</div>` : '<p class="st-note">Nothing needs an admin now.</p>'}</div>`;
}

function recent(m: AdminOverviewModel, now: number): string {
  const rows = m.facts.recent.map((a) => `<div class="st-tr"><div class="st-td"><span><b>${who(a.who)}</b> ${escapeHtml(ADMIN_ACT_WORDS[a.what as keyof typeof ADMIN_ACT_WORDS] ?? a.what.replace(/\./g, ' '))}${/^(org|estate)?$/.test(a.target) ? '' : ` <b>${escapeHtml(a.target)}</b>`}</span></div><div class="st-td end"><time datetime="${a.at.toISOString()}">${escapeHtml(when(a.at, now))}</time></div></div>`);
  return `<div class="st-stack"><h2 class="st-hsec">Recent admin acts</h2>${rows.length ? `<div class="st-tbl" style="--cols:minmax(0,1fr) auto">${rows.join('')}</div>` : '<p class="st-note">No admin acts yet.</p>'}</div>`;
}

export function adminOverviewHtml(m: AdminOverviewModel): string {
  const now = m.now ?? Date.now();
  const fp = m.footprint;
  const all = fp.workspaces.reduce((s, w) => s + w.bytes, 0);
  const stat = (n: number | string, label: string, href: string): string => `<a href="${href}" class="link"><b>${n}</b>${label}</a>`;
  const body = `${pageHeader({ tile: { form: 'icon', icon: 'layers' }, title: 'Overview', sub: ['How the hub is used, and what needs an admin first.'] })}
${healthStrip(m.facts.health)}
<p class="st-stats">${stat(fp.workspaces.filter((w) => !w.disabledAt).length, 'workspaces', '/admin/workspaces')}${stat(fp.people.filter((p) => !p.disabled).length, 'people', '/admin/people')}${stat(m.facts.agents, 'agents', '/admin/spend')}${stat(m.facts.records, 'records', '/admin/governance')}${stat(fp.workspaces.reduce((s, w) => s + w.diagrams, 0), 'diagrams', '/admin/workspaces')}${stat(bytes(all), 'on disk', '/admin/workspaces')}</p>
<div class="st-grid">${actsPanel(m.facts)}${diskPanel(fp)}</div>
<div class="st-cols">${needs(m)}${recent(m, now)}</div>`;
  return adminPage(m, 'overview', 'Admin', [], body);
}
