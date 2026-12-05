/**
 * The admin Overview at /admin, as a model the app draws: how the hub
 * answers now, what the hub holds, who acts on work each day (people,
 * agents, and tokens), what the disk holds, what needs an admin first (the
 * governance findings, then approvals and failed runs), and the latest
 * admin acts. It draws only what the hub records.
 */
import type { Finding } from '../governance/findings.ts';
import type { Footprint } from './admin-data.ts';
import { sumDisk } from './admin-data.ts';
import { ADMIN_ACT_WORDS, type DayActs, type Health, type OverviewFacts } from './admin-overview-data.ts';
import { bytes, diskWhole, type DiskWhole } from './admin-view.ts';
import { plural, when } from './library.ts';

/** How many findings the Overview names before it sends the reader to Governance. */
const FIRST = 4;

const SEVERITY_ORDER = { high: 0, medium: 1, low: 2 } as const;

const n = (x: number): string => x.toLocaleString('en-US');

type Tone = 'ok' | 'warn' | 'bad';

/** One part of how the hub answers now. */
export interface HealthPart {
  readonly tone: Tone;
  readonly text: string;
}

/** A day's bar: its height against the fullest day, its parts, and what it says on hover. */
export interface ActsBar {
  readonly pct: number;
  readonly agents: number;
  readonly tokens: number;
  readonly people: number;
  readonly title: string;
}

/** A line of what needs an admin first. */
export interface NeedLine {
  readonly severity: 'high' | 'medium' | 'low';
  readonly title: string;
  readonly detail: string;
  readonly href: string;
  readonly button: 'Open' | 'Review';
}

export interface AdminOverviewModel {
  readonly health: { readonly words: string; readonly parts: readonly HealthPart[] };
  readonly stats: readonly { readonly n: string; readonly label: string; readonly href: string }[];
  readonly acts: {
    readonly span: string;
    readonly label: string;
    /** Today's total, and its split. */
    readonly big: string;
    readonly today?: string;
    readonly bars: readonly ActsBar[];
    readonly ends: readonly [string, string];
    readonly totals: { readonly people: string; readonly agents: string; readonly tokens: string };
    /** Acts not drawn, since none of them is work done that day. */
    readonly apart?: string;
  };
  readonly disk: DiskWhole & { readonly total: string };
  readonly needs: { readonly count?: string; readonly lines: readonly NeedLine[] };
  readonly recent: readonly { readonly who: string; readonly what: string; readonly target?: string; readonly at: string; readonly when: string }[];
}

/** Seconds as a person reads a span: 40s, 12m, 3h, 2d. */
const span = (s: number): string => (s < 60 ? `${s}s` : s < 3600 ? `${Math.round(s / 60)}m` : s < 172_800 ? `${Math.round(s / 3600)}h` : `${Math.round(s / 86_400)}d`);

/** How the hub answers now, from what this process can measure; each part green, amber past its line, red when it does not answer. */
function healthOf(h: Health): AdminOverviewModel['health'] {
  const parts: HealthPart[] = [
    h.dbMs === null ? { tone: 'bad', text: 'Database does not answer' } : { tone: h.dbMs > 250 ? 'warn' : 'ok', text: `Database ${h.dbMs} ms` },
    h.jobsDue === null ? { tone: 'bad', text: 'Jobs unread' } : { tone: h.jobsDue > 50 ? 'warn' : 'ok', text: h.jobsDue ? `${plural(h.jobsDue, 'job')} due, not taken yet` : 'No job waits' },
    ...(h.indexLag === null ? [] : [{ tone: h.indexLag > 600 ? 'warn' : 'ok', text: h.indexLag ? `Search index ${span(h.indexLag)} behind` : 'Search index current' } as const]),
    { tone: 'ok', text: `Memory ${bytes(h.rssBytes)}` },
    { tone: 'ok', text: `Up ${span(h.upSeconds)}` },
  ];
  return { words: parts.some((p) => p.tone === 'bad') ? 'Something does not answer' : parts.some((p) => p.tone === 'warn') ? 'Answering, with a lag' : 'Every part answers', parts };
}

/** Who acted on work, by what each credential proves (VAN-3102): people, agents, and tokens drawn by day; imports, connectors, and the hub named beside. Days before the log starts are left out, not drawn as zero. */
function actsOf(f: OverviewFacts): AdminOverviewModel['acts'] {
  const a = f.acts;
  const days = a.since ? a.days.filter((d) => d.day >= a.since!) : a.days;
  const sum = (d: DayActs): number => d.people + d.agents + d.tokens;
  const top = Math.max(1, ...days.map(sum));
  const by = (k: 'people' | 'agents' | 'tokens'): number => days.reduce((s, d) => s + d[k], 0);
  const last = days[days.length - 1];
  const spanWords = a.since ? `${plural(days.length, 'day')}, since the log starts` : `last ${days.length} days`;
  const apart = [a.imports ? `${n(a.imports)} by imports` : '', a.apps ? `${n(a.apps)} by connectors and modules` : '', a.hub ? `${n(a.hub)} by the hub` : ''].filter(Boolean);
  return {
    span: spanWords,
    label: `Acts on work items per day, ${spanWords}: ${n(by('people'))} by people, ${n(by('agents'))} by agents, ${n(by('tokens'))} by tokens.`,
    big: last ? n(sum(last)) : '0',
    ...(last ? { today: `today: ${n(last.people)} by people, ${n(last.agents)} by agents, ${n(last.tokens)} by tokens` } : {}),
    bars: days.map((d) => ({ pct: Number(((sum(d) / top) * 100).toFixed(1)), agents: d.agents, tokens: d.tokens, people: d.people, title: `${d.day}: ${d.people} by people, ${d.agents} by agents, ${d.tokens} by tokens` })),
    ends: [days[0]?.day.slice(5) ?? '', last?.day.slice(5) ?? ''],
    totals: { people: n(by('people')), agents: n(by('agents')), tokens: n(by('tokens')) },
    ...(apart.length ? { apart: `Not drawn: ${apart.join(', ')}.` } : {}),
  };
}

export function adminOverviewModel(fp: Footprint, facts: OverviewFacts, findings: readonly Finding[], flows: readonly string[], now = Date.now()): AdminOverviewModel {
  const all = fp.workspaces.reduce((s, w) => s + w.bytes, 0);
  const sorted = [...findings].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  const purging = fp.workspaces.filter((w) => w.purgeAfter).length;
  return {
    health: healthOf(facts.health),
    stats: [
      { n: String(fp.workspaces.filter((w) => !w.disabledAt).length), label: 'workspaces', href: '/admin/workspaces' },
      { n: String(fp.people.filter((p) => !p.disabled).length), label: 'people', href: '/admin/people' },
      { n: String(facts.agents), label: 'agents', href: '/admin/spend' },
      { n: String(facts.records), label: 'records', href: '/admin/governance' },
      { n: String(fp.workspaces.reduce((s, w) => s + w.diagrams, 0)), label: 'diagrams', href: '/admin/workspaces' },
      { n: bytes(all), label: 'on disk', href: '/admin/workspaces' },
    ],
    acts: actsOf(facts),
    disk: { ...diskWhole(sumDisk(fp.workspaces.map((w) => w.disk)), all), total: bytes(all) },
    needs: {
      ...(findings.length > FIRST ? { count: `${FIRST} of ${findings.length} findings` } : {}),
      lines: [
        ...sorted.slice(0, FIRST).map((f): NeedLine => ({ severity: f.severity, title: f.title, detail: f.detail, href: f.href, button: 'Open' })),
        ...flows.map((line): NeedLine => ({ severity: 'medium', title: line, detail: 'Connectors and publications.', href: '/admin/flows', button: 'Review' })),
        ...(purging ? [{ severity: 'high', title: `${plural(purging, 'workspace')} deleted, purged soon`, detail: 'Restore one before its grace period ends to keep it.', href: '/admin/workspaces#s-off', button: 'Review' } as const] : []),
      ],
    },
    recent: facts.recent.map((a) => ({ who: a.who, what: ADMIN_ACT_WORDS[a.what as keyof typeof ADMIN_ACT_WORDS] ?? a.what.replace(/\./g, ' '), ...(/^(org|estate)?$/.test(a.target) ? {} : { target: a.target }), at: a.at.toISOString(), when: when(a.at, now) })),
  };
}
