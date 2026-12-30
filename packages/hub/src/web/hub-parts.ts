/**
 * What the hub's own facts say of each of its parts (VAN-5048): one number,
 * its health, and what an admin must do about it, the worst first. The
 * Control room draws the parts under What runs, opens each as a sheet, and
 * lists what they need under Needs you; the Inbox's Admin lane asks the same.
 */
import { dayOf } from '../day.ts';
import { paneHref } from './admin-pane/paths.ts';
import { bytes } from './admin-view.ts';
import type { HubFacts } from './hub-facts.ts';
import type { HubBox, Need, Room } from './hub-parts-shape.ts';
import { plural } from './library.ts';
import { dayName } from './money-days.ts';
import { adminRoom, CONTROL_ROOM, type AdminPage } from './settings-model.ts';
import { sproutHref } from './sprout-paths.ts';
import type { Release } from '../templates/releases.ts';

/** How many lines Needs an admin holds. */
const NEEDS_SHOWN = 8;
const DAY = 86_400_000;

const n = (x: number): string => x.toLocaleString('en-US');
const pct = (part: number, of: number): number => (of ? Math.round((part / of) * 100) : 0);
const span = (s: number): string => (s < 60 ? `${s}s` : s < 3600 ? `${Math.round(s / 60)}m` : s < 172_800 ? `${Math.round(s / 3600)}h` : `${Math.round(s / 86_400)}d`);
const daysSince = (iso: string, now: number): number => Math.max(0, Math.floor((now - Date.parse(iso)) / DAY));
const ago = (days: number): string => (days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`);

/** The page that holds the rest of a part's work, named as Admin names it. */
const room = (page: AdminPage): Room => {
  const { label, href } = adminRoom(page) ?? CONTROL_ROOM;
  return { label, href, page };
};

function comesIn(f: HubFacts, now: number): HubBox[] {
  const c = f.connectors;
  const worst = c.failed[0];
  const kinds = Object.entries(c.byKind).sort((a, b) => b[1] - a[1]).map(([k, x]) => `${x} ${k}`);
  return [
    {
      id: 'connectors',
      n: n(c.total),
      small: kinds.length ? kinds.slice(0, 4).join(', ') : 'Nothing reads in yet',
      tone: c.failed.length ? 'bad' : c.waiting ? 'warn' : c.total ? 'ok' : 'idle',
      status: worst ? `${n(c.failed.length)} failed, the oldest ${ago(daysSince(worst.at, now))}` : c.waiting ? `${plural(c.waiting, 'waits', 'wait')} for approval` : c.total ? 'Each sent last time' : 'None set up',
      ...(worst
        ? { issue: { title: `${plural(c.failed.length, 'connector')} ${c.failed.length === 1 ? 'has' : 'have'} failed, the oldest ${ago(daysSince(worst.at, now))}`, detail: `${worst.name}, into ${worst.workspace}, stopped the last time it read.`, act: room('connectors'), result: 'Each failed connector shows its error. Try it again or stop it' } }
        : c.waiting
          ? { issue: { title: `${plural(c.waiting, 'connector')} ${c.waiting === 1 ? 'waits' : 'wait'} for approval`, detail: 'A connector sends nothing until an admin approves it.', act: room('connectors'), result: 'Each connector waits in your Inbox as an approval', gated: true } }
          : {}),
      lead: c.total ? `${n(c.total)} read in. ${c.failed.length ? `${n(c.failed.length)} failed the last time, so the work it mirrors stopped moving then.` : 'Each sent last time.'}` : 'Nothing reads into this hub yet.',
      lines: c.failed.map((x) => ({ text: `${x.connector}: ${x.name}, into ${x.workspace}`, note: `Failed ${ago(daysSince(x.at, now))}${x.error ? `: ${x.error.slice(0, 120)}` : ''}`, tone: 'bad' as const })),
    },
    {
      id: 'agents',
      n: n(f.agents),
      small: `${plural(f.agents, 'agent identity', 'agent identities')}`,
      tone: f.agents ? 'ok' : 'idle',
      status: `${n(f.acted)} acts today`,
      lead: `${plural(f.agents, 'agent')} may act on this hub. Today they made ${n(f.acted)} acts on work.`,
      lines: [],
    },
    {
      id: 'tokens',
      n: n(f.tokens.total),
      small: f.tokens.idle ? `${n(f.tokens.idle)} unused for 30 days` : 'Every one used lately',
      tone: f.tokens.forever ? 'warn' : f.tokens.total ? 'ok' : 'idle',
      status: f.tokens.forever ? `${n(f.tokens.forever)} never expire` : 'Each has an end date',
      ...(f.tokens.forever ? { issue: { title: `${plural(f.tokens.forever, 'token')} never ${f.tokens.forever === 1 ? 'expires' : 'expire'}`, detail: 'Give each an end date, or keep it on purpose.', act: room('keys'), result: 'Each token shows when it was last used, and takes an end date there' } } : {}),
      lead: `${plural(f.tokens.total, 'token')} can call the hub. ${f.tokens.forever ? `${n(f.tokens.forever)} never expire.` : 'Each ends on a date.'}`,
      lines: [],
    },
  ];
}

function hubDoes(f: HubFacts): HubBox[] {
  const h = f.health;
  const jobs = f.load.jobs;
  const ran = jobs.reduce((s, j) => s + j.calls, 0);
  const lost = jobs.reduce((s, j) => s + j.lost, 0);
  const calls = f.load.tools.reduce((s, t) => s + t.calls, 0);
  const failed = f.load.tools.reduce((s, t) => s + t.errors, 0);
  const all = f.load.routes.reduce((s, r) => s + r.calls, 0);
  const share = pct(failed, calls);
  const worstTool = [...f.load.tools].filter((t) => t.calls >= 20).sort((a, b) => b.errors / b.calls - a.errors / a.calls)[0];
  const census = f.load.census;
  const disk = census ? census.spaces.reduce((s, w) => s + w.disk, 0) : 0;
  const off = census ? census.spaces.filter((w) => w.disabledAt && !w.purgeAfter) : [];
  const offBytes = off.reduce((s, w) => s + w.disk, 0);
  return [
    {
      id: 'door',
      n: `${share}%`,
      small: `MCP and the API: ${n(calls)} tool calls, ${n(all)} calls in all`,
      tone: calls >= 50 && share >= 5 ? 'bad' : 'ok',
      status: worstTool && worstTool.errors ? `${worstTool.name} fails ${pct(worstTool.errors, worstTool.calls)}%` : 'Tool calls answer',
      ...(calls >= 50 && share >= 5 ? { issue: { title: `The agent door fails ${share}% of tool calls`, detail: worstTool ? `${worstTool.name} fails ${pct(worstTool.errors, worstTool.calls)}% of its calls.` : 'Tool calls are refused or fail.', act: room('health'), result: 'Each failing tool shows why it fails and who calls it' } } : {}),
      lead: `Agents called ${n(calls)} tools in 24 hours; ${share}% failed or were refused.`,
      lines: [...f.load.tools].filter((t) => t.errors).sort((a, b) => b.errors - a.errors).slice(0, 5).map((t) => ({ text: t.name, note: `${n(t.errors)} of ${n(t.calls)} failed`, tone: 'warn' as const })),
    },
    {
      id: 'index',
      n: h.indexLag === null ? 'off' : span(h.indexLag),
      small: 'Items, records, documents, and pages',
      tone: h.indexLag === null ? 'idle' : h.indexLag > 600 ? 'warn' : 'ok',
      status: h.indexLag === null ? 'This hub keeps no index feed' : h.indexLag ? 'behind' : 'current',
      lead: h.indexLag === null ? 'This hub searches without an index feed.' : `The index is ${h.indexLag ? `${span(h.indexLag)} behind` : 'current'}.`,
      lines: [],
    },
    {
      id: 'database',
      n: h.dbMs === null ? 'down' : `${h.dbMs}ms`,
      small: census ? `${bytes(census.database)}, counted ${census.day === dayOf(f.at) ? 'today' : dayName(census.day)}` : 'Not counted yet',
      tone: h.dbMs === null ? 'bad' : h.dbMs > 250 ? 'warn' : 'ok',
      status: `up ${span(h.upSeconds)}`,
      ...(h.dbMs === null ? { issue: { title: 'The database does not answer', detail: 'Nothing the hub keeps can be read or written.', act: room('health'), result: "The database's health shows when it last answered" } } : {}),
      lead: h.dbMs === null ? 'The database does not answer.' : `The database answers in ${h.dbMs} ms.`,
      lines: census ? [...census.tables].sort((a, b) => b.bytes - a.bytes).slice(0, 5).map((t) => ({ text: t.name, note: `${bytes(t.bytes)}, ${n(t.rows)} rows` })) : [],
    },
    {
      id: 'files',
      n: census ? bytes(disk) : '-',
      small: census ? `${plural(census.spaces.length, 'space')} keep files` : 'Not counted yet',
      tone: off.length ? 'warn' : census ? 'ok' : 'idle',
      status: off.length ? `${plural(off.length, 'archived space')} ${off.length === 1 ? 'keeps' : 'keep'} ${bytes(offBytes)}, no purge date` : 'Nothing kept past its time',
      ...(off.length ? { issue: { title: `${plural(off.length, 'archived space')} ${off.length === 1 ? 'keeps' : 'keep'} ${bytes(offBytes)} with no purge date`, detail: 'Purge what nobody restores, or keep it on purpose.', act: room('data'), result: 'Each archived space shows its size and its purge date, with Restore and Delete' } } : {}),
      lead: census ? `The hub keeps ${bytes(disk)} across its spaces.` : 'The census has not counted the store yet.',
      lines: off.slice(0, 5).map((w) => ({ text: w.name, note: `${bytes(w.disk)}, archived ${w.disabledAt?.slice(0, 10) ?? ''}`, tone: 'warn' as const })),
    },
  ];
}

function goesOut(f: HubFacts): HubBox[] {
  const p = f.publications;
  return [
    {
      id: 'jobs',
      n: n(f.jobs.installs),
      small: `${plural(f.jobs.installs, 'install')}`,
      tone: f.jobs.failed ? 'warn' : f.jobs.installs ? 'ok' : 'idle',
      status: f.jobs.failed ? `${plural(f.jobs.failed, 'job')} failed this week` : 'No job failed this week',
      lead: `${plural(f.jobs.installs, 'job')} ${f.jobs.installs === 1 ? 'is' : 'are'} installed.${f.jobs.failed ? ` ${plural(f.jobs.failed, 'job')} failed this week.` : ''}`,
      lines: [],
    },
    {
      id: 'notices',
      n: n(f.notices),
      small: 'Drift, reviews, and failed publications, this week',
      tone: f.notices ? 'ok' : 'idle',
      status: f.notices ? 'sent this week' : 'none this week',
      lead: `The hub sent ${plural(f.notices, 'notice')} this week.`,
      lines: [],
    },
    {
      id: 'publications',
      n: n(p.total),
      small: p.total ? `${plural(p.total, 'publication')} send out` : 'Nothing publishes from this hub',
      tone: p.failed ? 'bad' : p.waiting ? 'warn' : p.total ? 'ok' : 'idle',
      status: p.failed ? `${n(p.failed)} failed last time` : p.waiting ? `${plural(p.waiting, 'waits', 'wait')} for approval` : p.total ? 'Each sent last time' : 'None set up',
      ...(p.failed ? { issue: { title: `${plural(p.failed, 'publication')} failed the last time ${p.failed === 1 ? 'it' : 'they'} sent`, detail: 'What they send is out of date where people read it.', act: room('connectors'), result: 'Each failed publication shows its error. Send it again or stop it' } } : p.waiting ? { issue: { title: `${plural(p.waiting, 'publication')} ${p.waiting === 1 ? 'waits' : 'wait'} for approval`, detail: 'A publication sends nothing until an admin approves it.', act: room('connectors'), result: 'Each publication waits in your Inbox as an approval', gated: true } } : {}),
      lead: p.total ? `${plural(p.total, 'publication')} send this hub's documents out.` : 'Nothing publishes from this hub.',
      lines: [],
    },
  ];
}

function runsIt(f: HubFacts): HubBox[] {
  const g = f.governance;
  const oldest = g.waiting.reduce((m, w) => Math.max(m, w.days), 0);
  const ruling = g.findings.filter((x) => x.kind === 'no-rulers' || x.kind === 'unknown-ruler' || x.kind === 'waiting-long');
  return [
    {
      id: 'records',
      n: n(g.waiting.length),
      small: `${plural(f.registries, 'registry', 'registries')}`,
      tone: ruling.length ? 'warn' : 'ok',
      status: g.waiting.length ? `${plural(g.waiting.length, 'proposal')} wait, the oldest ${oldest}d` : 'No proposal waits',
      ...(ruling.length ? { issue: { title: `${plural(g.waiting.length, 'proposal')} wait on their rulers, the oldest ${oldest} days`, detail: ruling[0]!.title, act: room('records'), result: 'Each waiting registry shows its rulers. Name another ruler or a deputy' } } : {}),
      lead: `${plural(f.registries, 'registry', 'registries')} keep records. ${plural(g.waiting.length, 'proposal')} ${g.waiting.length === 1 ? 'waits' : 'wait'} on a ruler.`,
      lines: [...g.waiting].sort((a, b) => b.days - a.days).slice(0, 5).map((w) => ({ text: `${w.ref} ${w.title}`, note: `${w.days} days, on ${w.rulers.join(', ') || 'nobody'}`, ...(w.days > 14 ? { tone: 'warn' as const } : {}) })),
    },
  ];
}

/** The worst first: what is wrong, then what waits for a yes, then the rest. */
export const rankOf = (n: { readonly tone: 'bad' | 'warn'; readonly gated?: true }): number => (n.tone === 'bad' ? 0 : n.gated ? 1 : 2);

export const hubBoxes = (f: HubFacts): readonly HubBox[] => [...comesIn(f, f.at.getTime()), ...hubDoes(f), ...goesOut(f), ...runsIt(f)];

const ORDER = { high: 0, medium: 1, low: 2 } as const;

/** New versions of one kind that wait for a yes, as one line; broken when people have none of the tools until it comes. */
function releasesNeed(kind: Release['kind'], all: readonly Release[]): Need | undefined {
  const of = all.filter((r) => r.kind === kind);
  if (!of.length) return undefined;
  const agent = kind === 'agent';
  const one = of.length === 1 ? of[0]! : undefined;
  const out = !agent && of.some((r) => r.was === null);
  return {
    id: `releases:${kind}`,
    tone: out ? 'bad' : 'warn',
    title: one ? (agent && one.was === null ? `A new agent, ${one.title}, waits for your yes` : `Version ${one.version} of ${one.title} waits for your yes`) : `${n(of.length)} new versions of ${agent ? 'agents' : 'tools'} wait for your yes`,
    detail: `${one ? '' : `${of.slice(0, 3).map((r) => r.title).join(', ')}${of.length > 3 ? `, and ${of.length - 3} more` : ''}. `}${out ? 'Until then, nobody has the tools that wait with no older version.' : 'Until then, people keep what they have.'}`,
    act: { label: 'Read and approve', href: sproutHref(agent ? 'agents' : 'apps'), page: 'sprout' },
    result: 'Each one shows what changed, with the button that approves it',
    gated: true,
  };
}

/** What waits on an admin that no part of the hub stands for. */
const LOOSE: readonly ((f: HubFacts) => Need | undefined)[] = [
  ({ releases }) => releasesNeed('agent', releases),
  ({ releases }) => releasesNeed('tools', releases),
  ({ stranded: x }) => (x ? { id: 'people', tone: 'warn', title: `${plural(x, 'personal space')} ${x === 1 ? 'waits' : 'wait'} for a Platform admin`, detail: 'Its person is disabled, and a System admin who disables a person never takes their content.', act: { ...room('people'), label: 'See who', href: paneHref({ list: 'left' }), role: 'platform' }, result: 'Each person who left opens with the act that takes their personal space' } : undefined),
  ({ unpriced: x }) => (x ? { id: 'budgets', tone: 'warn', title: `${plural(x, 'piece')} of agent work ended this month without a cost`, detail: 'A budget cannot hold what is not priced.', act: { ...room('money'), label: 'See who', href: paneHref({ list: 'mute' }) }, result: 'The people whose agents sent no cost show with what each one used' } : undefined),
];

/** What waits on an admin: a part that is wrong, what Sprout's settings say to tell of, and what governance found; the worst first. */
export function hubNeeds(f: HubFacts, boxes: readonly HubBox[] = hubBoxes(f)): readonly Need[] {
  const all: Need[] = [
    ...boxes.flatMap((b): Need[] => (b.issue && (b.tone === 'bad' || b.tone === 'warn') ? [{ id: b.id, tone: b.tone, ...b.issue }] : [])),
    ...LOOSE.flatMap((of) => of(f) ?? []),
    ...f.sprout.map((x): Need => ({ id: x.id, tone: x.tone, title: x.title, detail: x.says, act: { label: x.label, href: x.href, page: 'sprout' }, result: x.result })),
    ...[...f.governance.findings].sort((a, b) => ORDER[a.severity] - ORDER[b.severity]).filter((x) => x.severity !== 'low').map((x): Need => ({ id: `${x.kind}:${x.href}`, tone: x.severity === 'high' ? 'bad' : 'warn', title: x.title, detail: x.detail, act: { label: 'Open', href: x.href, page: 'records' }, result: 'The finding opens where you fix it' })),
  ];
  return all.sort((a, b) => rankOf(a) - rankOf(b)).slice(0, NEEDS_SHOWN);
}
