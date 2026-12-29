/** What Sprout can reach, and for whom: each app beside what it may do there, how often it failed, and the versions that wait for a yes. */
import { switches } from '../../live/switches.ts';
import { memberNames } from '../../sprout/members.ts';
import type { Member } from '../../sprout/rollout.ts';
import type { AppRule } from '../../sprout/rollout-settings.ts';
import { HUB_APP, WEB_APP } from '../../sprout/watch/act-name.ts';
import { openProblems } from '../../sprout/watch/problems.ts';
import { trialsOn } from '../../sprout/watch/trials.ts';
import { agentShelf, mostOf } from '../../templates/shelf.ts';
import { agentTemplates, bySwitch, runsAgents, untested, type AgentTemplate } from '../../templates/store.ts';
import { sessionPacks } from '../../toolshed/packs.ts';
import { reachOf } from '../admin-agents.ts';
import { sproutHref } from '../sprout-paths.ts';
import { link, pill, row, section, when, type Act, type Block, type Cell, type Part, type Who } from './blocks.ts';
import { appTitles, countsIn, lastDays, share } from './facts.ts';
import { API, roster, toggle, type At, type Page } from './page-kit.ts';

type May = AppRule['may'];
const RANK: Readonly<Record<May, number>> = { read: 0, change: 1, reach: 2 };
const least = (a: May, b: May): May => (RANK[a] <= RANK[b] ? a : b);
const most = (all: readonly May[]): May => all.reduce<May>((a, b) => (RANK[a] >= RANK[b] ? a : b), 'read');
const MAY_WORDS: Readonly<Record<May, string>> = { read: 'Read', change: 'Read, change', reach: 'Read, change. What reaches others waits for the person.' };

const listed = (names: readonly string[]): string => (names.length <= 3 ? names.join(', ') : `${names.slice(0, 2).join(', ')}, and ${names.length - 2} more`);
const packWord = (name: string): string => name.replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());

export interface AppRow {
  readonly id: string;
  readonly name: string;
  /** The most it does there now: what the person's own tools hold, held back to what an admin lets it. */
  readonly may: string;
  readonly who: string;
  readonly on: boolean;
  readonly calls: number;
  readonly fails: number;
  readonly trouble: boolean;
  /** The version turning it on names, for one the hub switches itself. */
  readonly version?: number;
  readonly rule?: AppRule;
}

/** Who a rule is for, by name and by the word a change names them by. */
export async function ruleNames(a: At, r: AppRule | undefined): Promise<readonly Who[]> {
  if (!r?.for.length) return [];
  const members = await memberNames(a.ctx.dbRead, a.p.orgId, r.for.filter((m): m is Member => m.kind !== 'wave'));
  return [...r.for.filter((m) => m.kind === 'wave').map((m) => ({ ref: `wave:${m.id.toLowerCase()}`, name: m.id })), ...members.map((m) => ({ ref: m.ref, name: m.name }))];
}

/** Every app a person's Sprout may reach, the most used first. */
export async function appRows(a: At): Promise<readonly AppRow[]> {
  const { ctx, p, s } = a;
  const db = ctx.dbRead;
  const [shelf, packs, all, sw, title, week, problems] = await Promise.all([agentShelf(db, p.orgId), sessionPacks(ctx.config), agentTemplates(db, p.orgId), switches(db, p.orgId), appTitles(db, p.orgId), countsIn(db, p.orgId, lastDays(7)), openProblems(db, p.orgId)]);
  const own = new Map(all.filter((t) => t.offered && bySwitch(t)).map((t) => [t.name, t]));
  const used = new Map<string, { n: number; fails: number }>();
  for (const t of week.acts()) {
    const app = t.key.split('/')[0]!;
    const u = used.get(app) ?? { n: 0, fails: 0 };
    used.set(app, { n: u.n + t.n, fails: u.fails + t.total });
  }
  const held = (id: string) => (packs ?? []).flatMap((k) => k.shelf.filter((x) => x.tool === id).map((x) => ({ pack: k, level: x.level })));
  const ids = new Set([...(packs ?? []).flatMap((k) => k.shelf.map((x) => x.tool)), ...own.keys(), ...used.keys(), ...Object.keys(s.apps)]);
  ids.delete(HUB_APP);
  ids.delete(WEB_APP);
  const rows = await Promise.all(
    [...ids].map(async (id): Promise<AppRow> => {
      const rule = s.apps[id];
      const by = held(id);
      const levels = shelf?.find((t) => t.id === id)?.levels ?? [];
      const may = by.length ? most(by.map((h) => { const l = levels.find((x) => x.name === h.level); return l ? mostOf(l) : 'reach'; })) : 'reach';
      const flip = own.has(id) ? sw.find((x) => x.template === id) : undefined;
      const on = (rule?.on ?? true) && (by.length > 0 || !own.has(id) || flip?.on === true);
      const names = await ruleNames(a, rule);
      const packed = by.some((h) => h.pack.rings.some((r) => r.everyone)) ? 'Everyone' : listed([...new Set(by.map((h) => packWord(h.pack.name)))]);
      const u = used.get(id) ?? { n: 0, fails: 0 };
      const offers = own.get(id)?.now?.version;
      return {
        id,
        name: title(id),
        may: MAY_WORDS[rule ? least(rule.may, may) : may],
        who: !on ? 'Nobody' : names.length ? listed(names.map((n) => n.name)) : packed || (own.has(id) || packs ? 'Everyone' : 'Whoever holds it'),
        on,
        calls: u.n,
        fails: u.fails,
        trouble: problems.some((x) => x.app === id),
        ...(offers === undefined ? {} : { version: flip?.on ? flip.version : offers }),
        ...(rule ? { rule } : {}),
      };
    }),
  );
  const web = used.get(WEB_APP) ?? { n: 0, fails: 0 };
  const sites = s.web.allow.length ? `, only ${s.web.allow.length} ${s.web.allow.length === 1 ? 'site' : 'sites'}` : s.web.block.length ? `, ${s.web.block.length} ${s.web.block.length === 1 ? 'site' : 'sites'} blocked` : '';
  const webRule = s.apps[WEB_APP];
  const webNames = await ruleNames(a, webRule);
  rows.push({ id: WEB_APP, name: title(WEB_APP), may: `Search and read${sites}`, who: s.web.on ? (webNames.length ? listed(webNames.map((n) => n.name)) : 'Everyone') : 'Nobody', on: s.web.on, calls: web.n, fails: web.fails, trouble: problems.some((x) => x.app === WEB_APP), ...(webRule ? { rule: webRule } : {}) });
  return rows.sort((x, y) => Number(y.on) - Number(x.on) || y.calls - x.calls || x.name.localeCompare(y.name));
}

function flip(a: At, r: AppRow): Act {
  if (r.id === WEB_APP) return toggle(r.name, 'web.on', r.on, { fixed: !a.acts });
  const url = `${API}/apps/${encodeURIComponent(r.id)}`;
  return { kind: 'switch', label: r.name, on: r.on, method: 'PUT', url, bodyOn: { on: true, ...(r.version === undefined ? {} : { version: r.version }) }, bodyOff: { on: false }, ...(r.on ? { confirm: `Turn ${r.name} off in Sprout for everyone? A chat in use now keeps it until it has been quiet for about two minutes.` } : {}), ...(a.acts ? {} : { fixed: true }) };
}

/** A newer version of people's own tools that nobody has yet. */
function waitingRow(a: At, t: AgentTemplate, serves: { readonly version: number; readonly copy: AgentTemplate['now'] }, name: string, pilot: boolean, onTrial: boolean): Part {
  const now = t.now!;
  const rows = reachOf(now, serves.copy);
  const more = rows.filter((r) => r.was !== undefined).map((r) => r.label.toLowerCase());
  const says = `${serves.copy ? (more.length ? `New: its ${more.join(' and ')} changed from version ${serves.version}.` : rows.some((r) => r.label === 'Changed') ? `It is built from something version ${serves.version} is not.` : `It can touch what version ${serves.version} can.`) : `Version ${serves.version} is in use now.`}${untested(now) ? ' Its tests have not passed yet.' : ''}`;
  const read = { version: now.version, mark: now.mark };
  const give: Act = { kind: 'call', label: pilot ? 'Try on the pilot' : 'Give it to everyone', main: true, method: 'POST', url: pilot ? `${API}/trials` : `/api/v1/switches/${encodeURIComponent(t.name)}`, body: pilot ? { kind: 'tools', name: t.name, ...read } : { on: true, version: now.version }, ...(pilot ? {} : { confirm: `Give everyone version ${now.version} of ${name}?` }) };
  return row(`${name} tools ${now.version}`, onTrial ? 'The pilot has it now.' : says, ...when<Act>(rows.length, { kind: 'details', label: 'See what changed', rows }), ...(onTrial ? [link('See how it does', sproutHref('versions'))] : when<Act>(a.acts && runsAgents(a.p), pilot ? give : { ...give, method: 'PUT' } as Act)));
}

export const appsPage: Page = async (a) => {
  const { ctx, p, s } = a;
  const db = ctx.dbRead;
  const [rows, all, sw, trials] = await Promise.all([appRows(a), agentTemplates(db, p.orgId), switches(db, p.orgId), trialsOn(db, p.orgId)]);
  const pilot = s.waves.some((w) => w.pilot && w.who.length > 0);
  const waiting = all.flatMap((t) => {
    const on = sw.find((x) => x.template === t.name && x.on);
    return t.offered && t.now && bySwitch(t) && on && on.version !== t.now.version ? [waitingRow(a, t, on, rows.find((r) => r.id === t.name)?.name ?? t.title, pilot, trials.some((x) => x.kind === 'tools' && x.name === t.name))] : [];
  });
  const picked = rows.find((r) => r.id === a.pick);
  const table: Part = {
    kind: 'table',
    head: [{ text: 'App' }, { text: 'Sprout may' }, { text: 'For' }, { text: 'Failed', n: true }, { text: '' }],
    rows: rows.map((r): Cell[] => [
      { text: r.name, strong: true, href: sproutHref('apps', { app: r.id }) },
      { text: r.may },
      { text: r.who },
      { text: r.calls ? share(r.fails, r.calls) : '', ...(r.trouble ? { tone: 'bad' as const } : {}) },
      { text: '', acts: [flip(a, r)] },
    ]),
  };
  const names = picked ? await ruleNames(a, picked.rule) : [];
  const url = `${API}/apps/${encodeURIComponent(picked?.id ?? '')}`;
  const may = picked?.rule?.may ?? 'reach';
  const each: Part[] = picked
    ? [
        row('Who may use it', names.length ? names.map((n) => n.name).join(', ') : 'Everyone who holds it.', ...when<Act>(a.acts, { kind: 'form', label: 'Change', form: { says: 'It takes the app away from everyone else in Sprout. It gives it to nobody who does not hold it already.', method: 'PUT', url, fields: [{ kind: 'who', id: 'for', label: 'Who may use it', value: names, from: ['wave', 'team', 'person'], none: 'Everyone who holds it' }], save: 'Save' } })),
        ...when(
          picked.id !== WEB_APP,
          row('What it may do', { read: 'Read, and nothing more.', change: 'Read, and change what is the person’s own. It reaches nobody else.', reach: 'Read, change, and reach other people.' }[may], {
            kind: 'pick',
            label: 'What it may do',
            options: ([['read', 'Read'], ['change', 'Change'], ['reach', 'Reach others']] as const).map(([id, label]) => ({ label, on: may === id, ...(a.acts ? { call: { method: 'PUT' as const, url, body: { may: id } } } : {}) })),
          }),
        ),
        row('What waits for the person', 'Anything that reaches someone else always waits.', pill('Always on', 'ok')),
      ]
    : [row('Who may use it', 'Everyone, a wave, a team, or named people.'), row('What it may do', 'Read, change, or reach other people.'), row('What waits for the person', 'Anything that reaches someone else always waits.')];
  const blocks: Block[] = [
    section('apps', '', rows.length ? [table] : [{ kind: 'words', text: 'No app yet.', quiet: true }]),
    ...when(waiting.length, section('waiting', 'Waits for your yes', waiting)),
    section('each', picked ? picked.name : 'For each app you choose', each, picked ? { acts: [link('Done', sproutHref('apps'))] } : { says: 'Pick one by its name above.' }),
  ];
  return { title: 'Apps and tools', says: 'What Sprout can reach, and for whom.', acts: [link(a.acts ? 'Add an app' : 'Every tool', sproutHref('apps/all'), ...when(a.acts, true as const))], blocks, ...(picked ? await roster(a, 'wave', 'team', 'person') : {}) };
};
