/**
 * The Control room at /hub (VAN-5048): the hub as a live map. Boxes in
 * three columns (what comes in, what the hub does, what goes out) joined by
 * wires as thick as the traffic between them, a band under them (who runs
 * it), a headline sentence that names what is wrong with its numbers as
 * links, then Needs an admin, worst first, and Changed by people. Each box
 * shows one number and a health dot, and opens a drawer that links to its
 * room. Agents read the same map at the text address `hub` (hub-text.ts).
 */
import { verbOf } from './change-words.ts';
import { ADMIN_LINKS, type AdminPage } from './settings-model.ts';
import { sproutHref } from './sprout-paths.ts';
import { orgHref } from './organization-paths.ts';
import type { HubFacts } from './hub-map-data.ts';
import { bytes } from './admin-view.ts';
import { plural, when } from './library.ts';
import { hubSettingsHref } from './hub-settings-room.ts';
import { BOX_IDS, type BoxId, type Change, type Issue, type MapBox, type Need, type Room, type Said, type Tone, type Wire, type HubMapModel } from './hub-map-shape.ts';

/** How many lines Needs an admin holds. */
const NEEDS_SHOWN = 8;
const DAY = 86_400_000;

const n = (x: number): string => x.toLocaleString('en-US');
const pct = (part: number, of: number): number => (of ? Math.round((part / of) * 100) : 0);
const span = (s: number): string => (s < 60 ? `${s}s` : s < 3600 ? `${Math.round(s / 60)}m` : s < 172_800 ? `${Math.round(s / 3600)}h` : `${Math.round(s / 86_400)}d`);
const daysSince = (iso: string, now: number): number => Math.max(0, Math.floor((now - Date.parse(iso)) / DAY));
const ago = (days: number): string => (days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`);

/** Each room as a box's drawer links it, named as the rooms' own nav names it. */
const ROOMS = Object.fromEntries(ADMIN_LINKS.map(([page, label, , href]) => [page, { label, href, page }])) as Readonly<Record<AdminPage, Room>>;

/** The Organization room's Access tab, which boxes link by name. */
const WRITING: Room = { label: 'Writing', href: hubSettingsHref('writing'), page: 'hub' };
const ACCESS: Room = { label: 'Access', href: orgHref({ tab: 'access' }), page: 'organization' };

/** The rooms the map's head opens: those no box holds. */
const HEAD_ROOMS: readonly Room[] = [ROOMS.hub];

function comesIn(f: HubFacts, now: number): MapBox[] {
  const c = f.connectors;
  const last = f.acts.days[f.acts.days.length - 1];
  const worst = c.failed[0];
  const kinds = Object.entries(c.byKind).sort((a, b) => b[1] - a[1]).map(([k, x]) => `${x} ${k}`);
  return [
    {
      id: 'connectors',
      col: 'in',
      title: 'Connectors',
      n: n(c.total),
      small: kinds.length ? kinds.slice(0, 4).join(', ') : 'Nothing reads in yet',
      tone: c.failed.length ? 'bad' : c.waiting ? 'warn' : c.total ? 'ok' : 'idle',
      status: worst ? `${plural(c.failed.length, 'failed', 'failed')}, the oldest ${ago(daysSince(worst.at, now))}` : c.waiting ? `${plural(c.waiting, 'waits', 'wait')} for approval` : c.total ? 'Each sent last time' : 'None set up',
      ...(worst
        ? { issue: { link: plural(c.failed.length, 'connector'), rest: ` ${c.failed.length === 1 ? 'has' : 'have'} failed, the oldest ${ago(daysSince(worst.at, now))}`, detail: `${worst.name}, into ${worst.workspace}, stopped the last time it read.`, act: ROOMS.connectors, result: 'Each failed connector shows its error. Try it again or stop it' } }
        : c.waiting
          ? { issue: { link: plural(c.waiting, 'connector'), rest: ` ${c.waiting === 1 ? 'waits' : 'wait'} for approval`, detail: 'A connector sends nothing until an admin approves it.', act: ROOMS.connectors, result: 'Each connector waits in your Inbox as an approval', gated: true } }
          : {}),
      lead: c.total ? `${n(c.total)} read in. ${c.failed.length ? `${plural(c.failed.length, 'failed')} the last time, so the work it mirrors stopped moving then.` : 'Each sent last time.'}` : 'Nothing reads into this hub yet.',
      lines: c.failed.map((x) => ({ text: `${x.connector}: ${x.name}, into ${x.workspace}`, note: `Failed ${ago(daysSince(x.at, now))}${x.error ? `: ${x.error.slice(0, 120)}` : ''}`, tone: 'bad' as const })),
      rooms: [ROOMS.connectors],
    },
    {
      id: 'agents',
      col: 'in',
      title: 'Agents',
      n: n(f.agents),
      small: `${plural(f.agents, 'agent identity', 'agent identities')}`,
      tone: f.agents ? 'ok' : 'idle',
      status: `${n(last?.agents ?? 0)} acts today`,
      lead: `${plural(f.agents, 'agent')} may act on this hub. Today they made ${n(last?.agents ?? 0)} acts on work.`,
      lines: [],
      rooms: [ROOMS.money],
    },
    {
      id: 'people',
      col: 'in',
      title: 'People',
      n: n(f.people.total),
      small: f.people.pending ? `${n(f.people.total - f.people.pending)} signed in, ${n(f.people.pending)} named and not yet in` : `${n(f.people.total)} signed in`,
      tone: f.people.stranded ? 'warn' : 'ok',
      ...(f.people.stranded ? { issue: { link: plural(f.people.stranded, 'personal workspace'), rest: ` ${f.people.stranded === 1 ? 'waits' : 'wait'} for a Platform admin`, detail: 'Its person is disabled, and a System admin who disables a person never takes their content.', act: { ...ROOMS.people, role: 'platform' }, result: "Each disabled person's page offers to take their personal workspace" } } : {}),
      status: `${n(last?.people ?? 0)} acts today`,
      lead: `${plural(f.people.total, 'person', 'people')} hold an account. Today they made ${n(last?.people ?? 0)} acts on work.`,
      lines: [],
      rooms: [ROOMS.people, ACCESS],
    },
    {
      id: 'tokens',
      col: 'in',
      title: 'Tokens',
      n: n(f.tokens.total),
      small: f.tokens.idle ? `${n(f.tokens.idle)} unused for 30 days` : 'Every one used lately',
      tone: f.tokens.forever ? 'warn' : f.tokens.total ? 'ok' : 'idle',
      status: f.tokens.forever ? `${n(f.tokens.forever)} never expire` : 'Each has an end date',
      ...(f.tokens.forever ? { issue: { link: plural(f.tokens.forever, 'token'), rest: ' never expire', detail: 'Give each an end date, or keep it on purpose.', act: ROOMS.keys, result: 'Each token shows when it was last used, and takes an end date there' } } : {}),
      lead: `${plural(f.tokens.total, 'token')} can call the hub. ${f.tokens.forever ? `${n(f.tokens.forever)} never expire.` : 'Each ends on a date.'}`,
      lines: [],
      rooms: [ROOMS.keys],
    },
  ];
}

function hubDoes(f: HubFacts): MapBox[] {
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
      id: 'workers',
      col: 'hub',
      title: 'Workers',
      n: n(ran),
      small: h.jobsDue === null ? 'Their queue does not answer' : `${plural(h.jobsDue, 'job')} due, not taken yet`,
      tone: h.jobsDue === null ? 'bad' : lost || h.jobsDue > 100 ? 'warn' : 'ok',
      status: lost ? `${plural(lost, 'lease')} lost today` : 'Every job ran in its lease',
      lead: `The workers ran ${n(ran)} jobs in 24 hours.${lost ? ` ${plural(lost, 'lease')} ran out before its job ended.` : ''}`,
      lines: [...jobs].sort((a, b) => b.lost - a.lost || b.calls - a.calls).slice(0, 5).map((j) => ({ text: j.name, note: `${n(j.calls)} ran${j.lost ? `, ${n(j.lost)} lost their lease` : ''}${j.due ? `, ${n(j.due)} due` : ''}`, ...(j.lost ? { tone: 'warn' as const } : {}) })),
      rooms: [ROOMS.health],
    },
    {
      id: 'door',
      col: 'hub',
      title: 'Agent door',
      n: `${share}%`,
      small: `MCP and the API: ${n(calls)} tool calls, ${n(all)} calls in all`,
      tone: calls >= 50 && share >= 5 ? 'bad' : 'ok',
      status: worstTool && worstTool.errors ? `${worstTool.name} fails ${pct(worstTool.errors, worstTool.calls)}%` : 'Tool calls answer',
      ...(calls >= 50 && share >= 5 ? { issue: { link: 'the agent door', rest: ` fails ${share}% of tool calls`, detail: worstTool ? `${worstTool.name} fails ${pct(worstTool.errors, worstTool.calls)}% of its calls.` : 'Tool calls are refused or fail.', act: ROOMS.health, result: 'Each failing tool shows why it fails and who calls it' } } : {}),
      lead: `Agents called ${n(calls)} tools in 24 hours; ${share}% failed or were refused.`,
      lines: [...f.load.tools].filter((t) => t.errors).sort((a, b) => b.errors - a.errors).slice(0, 5).map((t) => ({ text: t.name, note: `${n(t.errors)} of ${n(t.calls)} failed`, tone: 'warn' as const })),
      rooms: [ROOMS.health],
    },
    {
      id: 'index',
      col: 'hub',
      title: 'Search index',
      n: h.indexLag === null ? 'off' : span(h.indexLag),
      small: 'Items, records, documents, and pages',
      tone: h.indexLag === null ? 'idle' : h.indexLag > 600 ? 'warn' : 'ok',
      status: h.indexLag === null ? 'This hub keeps no index feed' : h.indexLag ? 'behind' : 'current',
      lead: h.indexLag === null ? 'This hub searches without an index feed.' : `The index is ${h.indexLag ? `${span(h.indexLag)} behind` : 'current'}.`,
      lines: [],
      rooms: [ROOMS.health],
    },
    {
      id: 'database',
      col: 'hub',
      title: 'Database',
      n: h.dbMs === null ? 'down' : `${h.dbMs}ms`,
      small: census ? `${bytes(census.database)}, counted ${census.day}` : 'Not counted yet',
      tone: h.dbMs === null ? 'bad' : h.dbMs > 250 ? 'warn' : 'ok',
      status: `up ${span(h.upSeconds)}`,
      ...(h.dbMs === null ? { issue: { link: 'the database', rest: ' does not answer', detail: 'Nothing the hub keeps can be read or written.', act: ROOMS.health, result: "The database's health shows when it last answered" } } : {}),
      lead: h.dbMs === null ? 'The database does not answer.' : `The database answers in ${h.dbMs} ms.`,
      lines: census ? [...census.tables].sort((a, b) => b.bytes - a.bytes).slice(0, 5).map((t) => ({ text: t.name, note: `${bytes(t.bytes)}, ${n(t.rows)} rows` })) : [],
      rooms: [ROOMS.health],
    },
    {
      id: 'files',
      col: 'hub',
      title: 'File store',
      n: census ? bytes(disk) : '-',
      small: census ? `${plural(census.spaces.length, 'workspace')} keep files` : 'Not counted yet',
      tone: off.length ? 'warn' : census ? 'ok' : 'idle',
      status: off.length ? `${plural(off.length, 'archived space')} keep ${bytes(offBytes)}, no purge date` : 'Nothing kept past its time',
      ...(off.length ? { issue: { link: plural(off.length, 'archived space'), rest: ` keep ${bytes(offBytes)} with no purge date`, detail: 'Purge what nobody restores, or keep it on purpose.', act: ROOMS.data, result: 'Each archived space shows its size and its purge date, with Restore and Delete' } } : {}),
      lead: census ? `The hub keeps ${bytes(disk)} across its workspaces.` : 'The census has not counted the store yet.',
      lines: off.slice(0, 5).map((w) => ({ text: w.name, note: `${bytes(w.disk)}, archived ${w.disabledAt?.slice(0, 10) ?? ''}`, tone: 'warn' as const })),
      rooms: [ROOMS.data, ROOMS.workspaces],
    },
  ];
}

function goesOut(f: HubFacts): MapBox[] {
  const p = f.publications;
  return [
    {
      id: 'jobs',
      col: 'out',
      title: 'Jobs',
      n: n(f.jobs.installs),
      small: `${plural(f.jobs.installs, 'install')}`,
      tone: f.jobs.failed ? 'warn' : f.jobs.installs ? 'ok' : 'idle',
      status: f.jobs.failed ? `${plural(f.jobs.failed, 'job')} failed this week` : 'No job failed this week',
      lead: `${plural(f.jobs.installs, 'job')} ${f.jobs.installs === 1 ? 'is' : 'are'} installed.${f.jobs.failed ? ` ${plural(f.jobs.failed, 'job')} failed this week.` : ''}`,
      lines: [],
      rooms: [ROOMS.jobs],
    },
    {
      id: 'notices',
      col: 'out',
      title: 'Notices',
      n: n(f.notices),
      small: 'Drift, reviews, and failed publications, this week',
      tone: f.notices ? 'ok' : 'idle',
      status: f.notices ? 'sent this week' : 'none this week',
      lead: `The hub sent ${plural(f.notices, 'notice')} this week.`,
      lines: [],
      rooms: [],
    },
    {
      id: 'publications',
      col: 'out',
      title: 'Publications',
      n: n(p.total),
      small: p.total ? `${plural(p.total, 'publication')} send out` : 'Nothing publishes from this hub',
      tone: p.failed ? 'bad' : p.waiting ? 'warn' : p.total ? 'ok' : 'idle',
      status: p.failed ? `${plural(p.failed, 'failed', 'failed')} last time` : p.waiting ? `${plural(p.waiting, 'waits', 'wait')} for approval` : p.total ? 'Each sent last time' : 'None set up',
      ...(p.failed ? { issue: { link: plural(p.failed, 'publication'), rest: ` failed the last time ${p.failed === 1 ? 'it' : 'they'} sent`, detail: 'What they send is out of date where people read it.', act: ROOMS.connectors, result: 'Each failed publication shows its error. Send it again or stop it' } } : {}),
      lead: p.total ? `${plural(p.total, 'publication')} send this hub's documents out.` : 'Nothing publishes from this hub.',
      lines: [],
      rooms: [ROOMS.connectors],
    },
    {
      id: 'sprout',
      col: 'out',
      title: 'Sprout',
      n: f.sprout.on ? n(f.sprout.people) : 'off',
      small: f.sprout.on ? 'People who talked with it this month' : 'No credential on this hub',
      tone: f.sprout.on ? 'ok' : 'idle',
      status: f.sprout.on ? `${plural(f.sprout.people, 'person', 'people')} this month` : 'off',
      lead: f.sprout.on ? `${plural(f.sprout.people, 'person', 'people')} talked with Sprout this month.` : 'Sprout needs a model credential on this hub.',
      lines: [],
      rooms: [ROOMS.sprout, { label: "Sprout's tools", href: sproutHref('tools'), page: 'sprout' }, ROOMS.money],
    },
  ];
}

function runsIt(f: HubFacts): MapBox[] {
  const g = f.governance;
  const scopes = Object.values(f.scopes).reduce((s, x) => s + x, 0);
  const kinds = Object.entries(f.scopes).sort((a, b) => b[1] - a[1]).map(([k, x]) => plural(x, k, `${k}s`));
  const oldest = g.waiting.reduce((m, w) => Math.max(m, w.days), 0);
  const ruling = g.findings.filter((x) => x.kind === 'no-rulers' || x.kind === 'unknown-ruler' || x.kind === 'waiting-long');
  return [
    {
      id: 'organization',
      col: 'band',
      title: 'Organization',
      n: n(scopes),
      small: kinds.length ? kinds.slice(0, 4).join(', ') : 'No tree of areas yet',
      tone: scopes ? 'ok' : 'idle',
      status: scopes ? 'The tree of areas' : 'None set up',
      lead: scopes ? `The tree holds ${plural(scopes, 'area')}.` : 'This hub has no tree of areas yet.',
      lines: [],
      rooms: [ROOMS.organization, ACCESS],
    },
    {
      id: 'workspaces',
      col: 'band',
      title: 'Workspaces',
      n: n(f.workspaces.total),
      small: f.workspaces.loose ? `${n(f.workspaces.loose)} team spaces placed in no area` : 'Each team space has an area',
      tone: 'ok',
      status: `${plural(f.workspaces.total, 'open space')}`,
      lead: `${plural(f.workspaces.total, 'workspace')} ${f.workspaces.total === 1 ? 'is' : 'are'} open.`,
      lines: [],
      rooms: [ROOMS.workspaces],
    },
    {
      id: 'records',
      col: 'band',
      title: 'Records and rulers',
      n: n(g.waiting.length),
      small: `${plural(f.registries, 'registry', 'registries')}`,
      tone: ruling.length ? 'warn' : 'ok',
      status: g.waiting.length ? `${plural(g.waiting.length, 'proposal')} wait, the oldest ${oldest}d` : 'No proposal waits',
      ...(ruling.length ? { issue: { link: plural(g.waiting.length, 'proposal'), rest: ` wait on their rulers, the oldest ${oldest} days`, detail: ruling[0]!.title, act: ROOMS.records, result: 'Each waiting registry shows its rulers. Name another ruler or a deputy' } } : {}),
      lead: `${plural(f.registries, 'registry', 'registries')} keep records. ${plural(g.waiting.length, 'proposal')} ${g.waiting.length === 1 ? 'waits' : 'wait'} on a ruler.`,
      lines: [...g.waiting].sort((a, b) => b.days - a.days).slice(0, 5).map((w) => ({ text: `${w.ref} ${w.title}`, note: `${w.days} days, on ${w.rulers.join(', ') || 'nobody'}`, ...(w.days > 14 ? { tone: 'warn' as const } : {}) })),
      rooms: [ROOMS.records, WRITING],
    },
    {
      id: 'budgets',
      col: 'band',
      title: 'Budgets',
      n: f.budgets.set ? n(f.budgets.set) : 'none',
      small: 'Agent caps, outcome budgets, and job budgets',
      tone: f.budgets.unpriced ? 'warn' : f.budgets.set ? 'ok' : 'idle',
      status: f.budgets.unpriced ? `${plural(f.budgets.unpriced, 'piece', 'pieces')} of agent work with no cost` : 'All agent work has a cost',
      ...(f.budgets.unpriced ? { issue: { link: plural(f.budgets.unpriced, 'piece', 'pieces'), rest: ' of agent work ended this month without a cost', detail: 'A budget cannot hold what is not priced.', act: ROOMS.money, result: 'Each agent that sent no cost shows its work this month' } } : {}),
      lead: `${f.budgets.set ? plural(f.budgets.set, 'budget') : 'No budget'} ${f.budgets.set === 1 ? 'is' : 'are'} set.`,
      lines: [],
      rooms: [ROOMS.money],
    },
  ];
}

/** A wire's width for its traffic, against the busiest wire: thin for a trickle, thick for the most. */
function widths(raw: readonly (readonly [BoxId, BoxId, number, string])[]): Wire[] {
  const top = Math.max(1, ...raw.map((w) => w[2]));
  return raw.map(([from, to, v, says]) => ({ from, to, weight: Number((1.5 + 7.5 * (Math.log1p(v) / Math.log1p(top))).toFixed(1)), says }));
}

function wiresOf(f: HubFacts): Wire[] {
  const last = f.acts.days[f.acts.days.length - 1];
  // Writes by people, agents, and tokens come in through the door; the rest are what connectors and jobs read in.
  const mirrored = f.load.writes.filter((w) => w.source !== 'people' && w.source !== 'agents' && !w.source.startsWith('token:')).reduce((s, w) => s + w.events, 0);
  const jobs = f.load.jobs.reduce((s, j) => s + j.calls, 0);
  return widths([
    ['connectors', 'workers', mirrored, `${n(mirrored)} changes read in today`],
    ['agents', 'door', last?.agents ?? 0, `${n(last?.agents ?? 0)} acts by agents today`],
    ['people', 'door', last?.people ?? 0, `${n(last?.people ?? 0)} acts by people today`],
    ['tokens', 'door', last?.tokens ?? 0, `${n(last?.tokens ?? 0)} acts by tokens today`],
    ['workers', 'jobs', jobs, `${n(jobs)} jobs ran today`],
    ['workers', 'notices', f.notices, `${n(f.notices)} notices this week`],
    ['workers', 'publications', f.publications.total, `${plural(f.publications.total, 'publication')}`],
    ['door', 'sprout', f.sprout.people, `${plural(f.sprout.people, 'person', 'people')} with Sprout`],
  ]);
}

const RANK: Readonly<Record<Tone, number>> = { bad: 0, warn: 1, ok: 2, idle: 3 };

/** The map, for a reader with any system role (VAN-2034): every one opens the rooms; undoes says whether they undo a person's change. */
export function hubMapModel(f: HubFacts, undoes: boolean): HubMapModel {
  const now = f.at.getTime();
  const boxes = [...comesIn(f, now), ...hubDoes(f), ...goesOut(f), ...runsIt(f)];
  const wrong = boxes.filter((b): b is MapBox & { issue: Issue } => !!b.issue && (b.tone === 'bad' || b.tone === 'warn')).sort((a, b) => RANK[a.tone] - RANK[b.tone]);
  const said: Said[] = [{ text: f.health.dbMs === null ? 'The database does not answer.' : 'The hub answers.' }];
  const told = wrong.slice(0, 3);
  told.forEach((b, i) => {
    said.push({ text: i === 0 ? ' ' : i === told.length - 1 ? ', and ' : ', ' });
    said.push({ text: b.issue.link, box: b.id, tone: b.tone as 'bad' | 'warn' });
    said.push({ text: b.issue.rest });
  });
  said.push({ text: told.length ? '.' : ' Nothing needs an admin.' });
  const findings = [...f.governance.findings].sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'high' ? -1 : b.severity === 'high' ? 1 : a.severity === 'medium' ? -1 : 1));
  const needs: Need[] = [
    ...wrong.map((b): Need => ({ id: b.id, tone: b.tone as 'bad' | 'warn', title: `${b.issue.link.charAt(0).toUpperCase()}${b.issue.link.slice(1)}${b.issue.rest}`, detail: b.issue.detail, act: b.issue.act, result: b.issue.result, ...(b.issue.gated ? { gated: true as const } : {}) })),
    ...findings.filter((x) => x.severity !== 'low').map((x): Need => ({ id: `${x.kind}:${x.href}`, tone: x.severity === 'high' ? 'bad' : 'warn', title: x.title, detail: x.detail, act: { label: 'Open', href: x.href, page: 'records' }, result: 'The finding opens where you fix it' })),
  ]
    .slice(0, NEEDS_SHOWN);
  const c = f.changes;
  return {
    at: f.at.toISOString(),
    headline: said,
    boxes,
    wires: wiresOf(f),
    needs,
    changes: c.people.map((a) => ({
      at: a.at.toISOString(),
      when: when(a.at, now),
      who: a.who,
      what: verbOf(a.what),
      ...(a.target ? { target: a.target } : {}),
      ...(a.undo && undoes ? { undo: a.undo } : {}),
    })),
    apart: c.machines ? `Apart: ${plural(c.machines, 'act')} by connectors, jobs, and the hub this week.` : 'No act by a machine this week.',
    head: HEAD_ROOMS,
  };
}
