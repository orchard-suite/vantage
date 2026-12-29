/**
 * Sprout at /admin/sprout (VAN-5042 point 19), as a model the app draws: what
 * Sprout runs on, what it may and may not do, the estate's settings and
 * instruction layer as the same text an agent reads and writes, the skills
 * and where they come from, the tools, what it did and cost by day, month,
 * person, workspace, model, and skill, and its health. Every number comes
 * from counts and settings; none reads a conversation. Each editor writes
 * through the text API, so a change is audited like an agent's.
 */
import type { Form } from '../cards/fields.ts';
import type { Records } from '../sprout/records.ts';
import type { SproutAdminData, UseLine } from './admin-sprout-data.ts';
import { ACTED_DAYS } from '../sprout/old-items.ts';
import { usd } from '../revise/prices.ts';
import { addMonths, monthKey, parseMonth } from '../day.ts';
import { plural } from './library.ts';
import { sproutForm, type SproutForm } from './sprout-form.ts';
import { CHIEF_OF_STAFF } from '../sprout/instructions.ts';
import { SPROUT_NAME } from '../sprout/contract.ts';
import { SPROUT_TABS, sproutHref, type SproutTab } from './sprout-paths.ts';
import type { AgentsPage } from './admin-agents.ts';
import type { ToolsPage } from './tools.ts';

/** A token count in a few characters: 1.2M, 48.5k, 900. */
function tokens(n: number): string {
  return n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${+(n / 1000).toFixed(1)}k` : String(n);
}

/** A fact in a line: what it is, what it says, and a note under it. */
export interface SproutFact {
  readonly label: string;
  readonly value: string;
  readonly note?: string;
  readonly tone?: 'good' | 'bad' | 'info';
}

/** A bar in a chart: its label under it, its height in percent, and what it says on hover. */
export interface SproutBar {
  readonly label: string;
  readonly pct: number;
  readonly title: string;
  readonly current?: boolean;
  readonly href?: string;
}

/** A text an admin edits in place, at its address, saved through the text API. */
export interface SproutText {
  readonly address: string;
  readonly version: string;
  readonly text: string;
}

export interface SproutUseRow {
  readonly key: string;
  readonly name: string;
  readonly turns: string;
  readonly tokens: string;
  readonly usd: string;
  /** Its share of the month's money, in percent. */
  readonly pct: number;
}

/** One version of an instruction layer: its state, and when and by whom. */
export interface LayerHistoryRow {
  readonly version: number;
  readonly state: string;
  readonly at: string;
  readonly by: string;
  readonly live: boolean;
  /** What Sprout goes by under this version of a persona. */
  readonly called: string;
}

/** A persona on the admin page (VAN-5046 point 4). */
export interface PersonaRowModel {
  readonly name: string;
  readonly on: boolean;
  /** Team workspaces by slug; none is everyone. */
  readonly teams: readonly string[];
  readonly open: string;
  readonly live: string;
  readonly isDefault: boolean;
  /** The name it gives Sprout; empty is Sprout. */
  readonly called: string;
  /** Its live text at its address. */
  readonly text: SproutText;
  readonly history: readonly LayerHistoryRow[];
}

/** One layer of the instructions every conversation follows, top to bottom (VAN-5048 point 4). */
export interface StackLayer {
  readonly id: string;
  readonly title: string;
  /** Who writes it, and how it goes live. */
  readonly who: string;
  /** Its live version and when, or that it has none. */
  readonly version: string;
  /** Whose conversations it reaches. */
  readonly reach: string;
  readonly tone: 'good' | 'info' | '';
  /** Where it is edited. */
  readonly href?: string;
}

/** The daily chief of staff, or every other chat, as a row: its use, and its people. */
export interface ChatUseRow extends SproutUseRow {
  readonly people: string;
}

export interface AdminSproutModel {
  readonly tab: SproutTab;
  readonly tabs: readonly { readonly id: SproutTab; readonly label: string; readonly href: string; readonly current: boolean }[];
  readonly form: SproutForm;
  /** The form people shape their own Sprout with (VAN-5096), and what the organization is called; read on its tab only. */
  readonly cards?: { readonly form: Form; readonly org: string };
  readonly stack: readonly StackLayer[];
  /** Sprout's tools: each personal template's switch for everyone, and the workspace templates; read on the tools tab only. */
  readonly toolsPage?: ToolsPage;
  /** Which agents run here, and who may use each; read on the agents tab only. */
  readonly agentsPage?: AgentsPage;
  readonly runs: readonly SproutFact[];
  readonly powers: { readonly has: readonly string[]; readonly lacks: readonly string[] };
  /** The estate's settings: the spaces that write skills, the web and its lists, limits, and how long conversations are kept. */
  readonly settings: SproutText;
  readonly layer: SproutText & {
    readonly history: readonly LayerHistoryRow[];
    readonly workspaces: readonly { readonly slug: string; readonly name: string; readonly line: string }[];
  };
  readonly personas: { readonly rows: readonly PersonaRowModel[]; readonly teams: readonly { readonly slug: string; readonly name: string }[] };
  readonly skills: {
    readonly source: string;
    readonly chief: string;
    readonly rows: readonly { readonly name: string; readonly line: string; readonly uses: string }[];
    readonly none: string;
  };
  readonly tools: string;
  readonly use: {
    readonly month: string;
    readonly earlier: string;
    readonly later?: string;
    readonly csv: string;
    readonly total: string;
    readonly days: readonly SproutBar[];
    readonly months: readonly SproutBar[];
    readonly byPerson: readonly SproutUseRow[];
    readonly byWorkspace: readonly SproutUseRow[];
    readonly byModel: readonly SproutUseRow[];
    readonly byChat: readonly ChatUseRow[];
    /** What came of the old items the daily chief brought up. */
    readonly reminders: string;
    readonly bySkill: readonly { readonly name: string; readonly uses: string; readonly pct: number }[];
    /** What people asked for that nothing here makes, by the kind of thing. */
    readonly missing: readonly { readonly makes: string; readonly times: string; readonly pct: number }[];
    readonly none: string;
  };
  readonly health: readonly SproutFact[];
  /** The six measures Sprout is judged by (VAN-5032), each with where its number comes from when the hub cannot count it alone. */
  readonly measures: readonly (SproutFact & { readonly source?: string })[];
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthName = (key: string, short = false): string => {
  const [year, month] = key.split('-');
  const name = MONTHS[Number(month) - 1] ?? key;
  return short ? name.slice(0, 3) : `${name} ${year}`;
};
const pct = (n: number, of: number): number => (of > 0 ? Number(((n / of) * 100).toFixed(1)) : 0);
const day = (d: Date): string => d.toISOString().slice(0, 10);

function rows(lines: readonly UseLine[], total: number): SproutUseRow[] {
  return lines.map((l) => ({ key: l.key || 'none', name: l.name, turns: plural(l.turns, 'turn'), tokens: tokens(l.tokens), usd: usd(l.usd), pct: pct(l.usd, total) }));
}

function keeping(r: Records): SproutFact {
  if (r.mode === 'private') return { label: 'Conversations', value: 'Private', note: 'Nobody else reads one, and a delete is final. Set records under records in the settings below.' };
  const floor = r.floor_days ? `kept at least ${plural(r.floor_days, 'day')}` : 'no floor';
  return { label: 'Conversations', value: 'Kept as records', tone: 'info', note: `${floor}, ${plural(r.readers.length, 'reader')}, ${plural(r.holds.length, 'hold')}. Who looked is at /sprout/records.` };
}

function deskRead(r: SproutAdminData['deskRead']): SproutFact {
  if (!r.on) return { label: 'Inbox read', value: 'Off', note: 'Turn it on under desk_read in the settings below; each person then turns it on for themselves.' };
  return { label: 'Inbox read', value: 'On', tone: 'info', note: `Each morning, for ${plural(r.people, 'person', 'people')} who turned it on, at most ${usd(r.usdMax)} a read. It presses nothing.` };
}

function runsOn(d: SproutAdminData): SproutFact[] {
  const c = d.credential;
  return [
    { label: 'Credential', value: c.configured ? (c.kind === 'claude-subscription' ? 'A Claude subscription' : 'An API key') : 'None', tone: c.configured ? 'good' : 'bad', note: c.configured ? 'The deployment keeps it secret; this page never shows it.' : 'The deployment sets AI_API_KEY, or a Claude subscription token, to turn Sprout on.' },
    { label: 'Model route', value: c.route, note: c.route === 'api.anthropic.com' ? "Anthropic's own API." : 'A gateway in front of the model.' },
    { label: 'Default model', value: c.model || 'Claude Code’s own', note: 'A person picks another in the chat when the route offers it.' },
    keeping(d.records),
    deskRead(d.deskRead),
  ];
}

function powers(d: SproutAdminData): AdminSproutModel['powers'] {
  const w = d.web;
  const web = w.refused ? `No web: ${w.refused}` : w.on ? `The web, search and read${w.allow.length ? `, only ${w.allow.join(', ')}` : ''}${w.block.length ? `, never ${w.block.join(', ')}` : ''}` : 'No web: it is off in the settings below';
  return {
    has: [
      "The hub's own tools, as the person, never past their access",
      `Outside tools: ${d.tools.personalOn} of ${plural(d.tools.personal, 'kind')} on for everyone, ${plural(d.tools.installs, 'team set')} installed`,
      web,
      'Skills, which guide how it uses its tools and add none',
      "Acts that reach other people wait for the person's Send",
    ],
    lacks: d.lacks,
  };
}

function skills(d: SproutAdminData): AdminSproutModel['skills'] {
  const s = d.skills;
  return {
    source: `Each person's come from their tool packs. ${s.workspaces.length ? `${s.workspaces.join(', ')} ${s.workspaces.length === 1 ? 'writes its own' : 'write their own'}.` : 'No space writes its own.'}`,
    chief: s.chief ? `${s.chief} fills the chief of staff slot.` : 'The chief of staff that ships with Vantage fills its slot.',
    rows: s.rows.map((r) => ({ name: r.name, line: `${r.origin === 'estate' ? 'The organization, for the chief of staff' : 'A space'}, version ${r.version}`, uses: r.origin === 'estate' ? '' : plural(r.uses, 'use') })),
    none: 'None written here yet. Turn a space on under Settings, and its owner writes one at skills/<space>/<name>.',
  };
}

function health(d: SproutAdminData): SproutFact[] {
  const h = d.health;
  return [
    { label: 'Open now', value: String(h.open), note: `${plural(h.working, 'turn')} working, ${plural(h.queued, 'message')} queued` },
    { label: 'Waited', value: String(h.waited), note: 'Messages that waited for a turn, in 30 days' },
    { label: 'Turns', value: String(h.turns), note: 'In 30 days' },
    { label: 'Cut short', value: String(h.cut), note: 'At a limit, or stopped', ...(h.turns && h.cut / h.turns > 0.1 ? { tone: 'bad' as const } : {}) },
    { label: 'Failed', value: String(h.failed), note: 'Ended on an error', ...(h.failed ? { tone: 'bad' as const } : {}) },
    { label: 'From the cache', value: `${Math.round(h.cacheShare * 100)}%`, note: 'Of input tokens, read from the cache at a tenth of the price' },
  ];
}

const share = (v: number, of: number): string => (of ? `${Math.round((v / of) * 100)}%` : '');

function measures(d: SproutAdminData): AdminSproutModel['measures'] {
  const seat = d.seat;
  const seatLine = seat?.usdMonth !== undefined ? `Beside ${seat.name ?? 'the bought seat'} at ${usd(seat.usdMonth)} a month.` : 'No seat price yet: an admin writes it at sprout, under seat.usd_month.';
  return d.measures.map((m) => {
    const of = m.of ?? 0;
    const src = m.source ? { source: m.source } : {};
    switch (m.key) {
      case 'weekly':
        return { label: 'Used it this week', value: `${m.value ?? 0} of ${plural(of, 'person', 'people')}`, note: `${share(m.value ?? 0, of) || '0%'} of everyone who may` };
      case 'kept':
        return { label: 'Still using it after 30 days', value: m.value === null ? 'Too soon' : `${m.value} of ${of}`, note: m.value === null ? "Nobody's first turn is 30 days old yet" : `${share(m.value, of)} of those whose first turn was 30 days ago or more` };
      case 'outside':
        return { label: 'Turns with an outside tool', value: m.value === null ? 'No turns' : share(m.value, of), note: m.value === null ? 'In 30 days' : `${m.value} of ${plural(of, 'turn')} in 30 days, mail, calendar, or the web` };
      case 'sent':
        return { label: 'Drafts sent', value: m.value === null ? 'None held' : `${m.value} of ${of}`, note: 'In 30 days', ...src };
      case 'cost':
        return { label: 'Cost for each active person', value: m.value === null ? 'No use' : `${usd(m.value)} this month`, note: seatLine, ...(m.value !== null && seat?.usdMonth !== undefined && m.value > seat.usdMonth ? { tone: 'bad' as const } : {}) };
      case 'seats':
        return { label: 'Seats not renewed', value: m.value === null ? 'Not written' : m.of !== undefined ? `${m.value} of ${m.of}` : String(m.value), ...src };
    }
  });
}

const TAB_WORDS: Readonly<Record<SproutTab, string>> = { overview: 'Overview', settings: 'Settings', instructions: 'Instructions', personas: 'Personas', agents: 'Agents', form: 'The Sprout form', tools: 'Tools and skills', use: 'Use' };

/** The layers top to bottom: Sprout's own rules, the organization's, each persona, each workspace's, and each person's own. */
function stackOf(d: SproutAdminData, history: (v: SproutAdminData['layers']['estate']) => LayerHistoryRow[]): StackLayer[] {
  const liveOf = (rows: LayerHistoryRow[]) => rows.find((h) => h.live);
  const live = (rows: LayerHistoryRow[]): Pick<StackLayer, 'version' | 'tone'> => {
    const on = liveOf(rows);
    return { version: on ? `Version ${on.version}, live since ${on.at}` : 'No text yet', tone: on ? 'good' : '' };
  };
  return [
    { id: 'kernel', title: "Sprout's own rules", who: 'Ship with Vantage; nobody edits them here', version: 'This hub’s release', reach: 'Every conversation', tone: 'good' },
    { id: 'estate', title: "The organization's", who: 'An admin writes it; it is live as saved', reach: 'Every conversation, from the next one that starts', ...live(history(d.layers.estate)), href: sproutHref('instructions') },
    ...d.personas.rows.map((p) => ({ id: `persona-${p.name}`, title: `Persona: ${p.name}${p.name === d.personas.default ? ' (the default)' : ''}`, who: `${p.on ? 'On' : 'Off'}, for ${p.teams.length ? p.teams.join(', ') : 'everyone'}; live as saved`, reach: 'The conversations that follow it', ...live(history(p.versions)), href: sproutHref('personas') })),
    ...d.layers.workspaces.map((w) => ({ id: `ws-${w.slug}`, title: `Workspace: ${w.name}`, who: 'Its owner writes it; it is live as saved', version: `Version ${w.version}, ${day(w.at)}`, reach: 'Only its own conversations', tone: 'info' as const, href: `/w/${w.slug}` })),
    { id: 'person', title: "Each person's own", who: 'Each person writes theirs in their settings', version: 'Read at the start of each of their conversations', reach: 'Only their own conversations', tone: '' },
  ];
}

export function adminSproutModel(d: SproutAdminData, settings: SproutText, layer: SproutText, tab: SproutTab = 'overview', pages: { readonly toolsPage?: ToolsPage; readonly agentsPage?: AgentsPage } = {}, now = Date.now()): AdminSproutModel {
  const month = parseMonth(d.month)!;
  const next = addMonths(month, 1);
  const link = (m: Date): string => sproutHref('use', monthKey(m));
  const total = d.days.reduce((s, x) => s + x.usd, 0);
  const turns = d.days.reduce((s, x) => s + x.turns, 0);
  const dayMax = Math.max(0.01, ...d.days.map((x) => x.usd));
  const monthMax = Math.max(0.01, ...d.months.map((x) => x.usd));
  const skillMax = Math.max(1, ...d.bySkill.map((s) => s.uses));
  const live = d.layers.estate.find((l) => l.state === 'live')?.version;
  const history = (versions: SproutAdminData['layers']['estate']): LayerHistoryRow[] => versions.map((l) => ({ version: l.version, state: l.state, at: day(l.at), by: l.by ?? 'the hub', live: l.state === 'live', called: l.called || SPROUT_NAME }));
  const teamName = new Map(d.personas.teams.map((t) => [t.slug, t.name]));
  return {
    tab,
    tabs: SPROUT_TABS.map((id) => ({ id, label: TAB_WORDS[id], href: sproutHref(id), current: id === tab })),
    form: sproutForm(settings, { refused: d.web.refused, personas: d.personas.rows.map((p) => p.name), teams: d.personas.teams, chiefs: d.skills.chiefs, shipped: CHIEF_OF_STAFF }),
    stack: stackOf(d, history),
    ...pages,
    runs: runsOn(d),
    powers: powers(d),
    settings,
    layer: {
      ...layer,
      history: history(d.layers.estate).map((h) => ({ ...h, live: h.version === live })),
      workspaces: d.layers.workspaces.map((w) => ({ slug: w.slug, name: w.name, line: `Version ${w.version}, ${day(w.at)}` })),
    },
    personas: {
      rows: d.personas.rows.map((p) => {
        const on = p.versions.find((v) => v.state === 'live');
        return {
          name: p.name,
          on: p.on,
          teams: p.teams,
          open: p.teams.length ? p.teams.map((t) => teamName.get(t) ?? t).join(', ') : 'everyone',
          live: on ? `Version ${on.version}` : 'No text yet',
          isDefault: p.name === d.personas.default,
          called: on?.called ?? '',
          text: { address: `instructions/persona/${p.name}`, version: String(on?.version ?? 0), text: on?.text ?? '' },
          history: history(p.versions),
        };
      }),
      teams: d.personas.teams,
    },
    skills: skills(d),
    tools: `${d.tools.personalOn} of ${plural(d.tools.personal, 'outside tool')} are on for everyone, and ${plural(d.tools.installs, 'team set')} installed into spaces.`,
    use: {
      month: monthName(d.month),
      earlier: link(addMonths(month, -1)),
      ...(next.getTime() <= now ? { later: link(next) } : {}),
      csv: `/api/v1/admin/sprout-use.csv?month=${d.month}`,
      total: `${usd(total)} for ${plural(turns, 'turn')} in ${monthName(d.month)}. Conversations are kept ${plural(d.keepDays, 'day')} untouched.`,
      days: d.days.map((x) => ({ label: x.day.slice(8), pct: pct(x.usd, dayMax), title: `${x.day}: ${usd(x.usd)}, ${plural(x.turns, 'turn')}` })),
      months: d.months.map((x) => ({ label: monthName(x.month, true), pct: pct(x.usd, monthMax), title: `${monthName(x.month)}: ${usd(x.usd)}, ${plural(x.turns, 'turn')}`, current: x.month === d.month, href: sproutHref('use', x.month) })),
      byPerson: rows(d.byPerson, total),
      byWorkspace: rows(d.byWorkspace, total),
      byModel: rows(d.byModel, total),
      byChat: rows(d.byChat, total).map((r, i) => ({ ...r, people: plural(d.byChat[i]!.people, 'person', 'people') })),
      reminders: d.reminders.mentioned ? `The daily chief brought up ${plural(d.reminders.mentioned, 'old item')} in ${monthName(d.month)}, and people acted on ${d.reminders.acted} within ${plural(ACTED_DAYS, 'day')}.` : `The daily chief brought up no old item in ${monthName(d.month)}.`,
      bySkill: d.bySkill.map((s) => ({ name: s.name, uses: plural(s.uses, 'use'), pct: pct(s.uses, skillMax) })),
      missing: d.missing.map((g) => ({ makes: g.makes, times: plural(g.times, 'time'), pct: pct(g.times, Math.max(1, ...d.missing.map((x) => x.times))) })),
      none: `Sprout did no work in ${monthName(d.month)}.`,
    },
    health: health(d),
    measures: measures(d),
  };
}
