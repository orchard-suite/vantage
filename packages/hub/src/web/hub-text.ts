/**
 * The Control room as text (VAN-5048 point 8, VAN-5002): `hub` is the page,
 * as markdown an agent reads a section at a time (`hub#who-has-what`,
 * `hub#needs-an-admin`). The same model and the same counts as the page, so
 * the two never say different things, and what the page leaves out for a
 * reader who may not see each person's use (VAN-3094) the text leaves out
 * too. For every system role, and for whoever looks after a team as that
 * team alone, as the page is (VAN-2034).
 */
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import { sha256 } from '../crypto.ts';
import { asks, cutOf, deptPath, failing, kin, lastWords, lately, leftOut, markOf, money, nameOf, pct, pl, sentence, showsOwn, shownOf, told, untold, used, type Mark, type Shown } from './admin-pane/facts.ts';
import { openPane } from './admin-pane/open.ts';
import { NAMES_AT, PEOPLE_AT, readsLines, readsSays } from './admin-pane/reads-text.ts';
import { headings, ordered } from './admin-pane/rows.ts';
import type { CutId, PaneModel, PanePerson, PaneTool } from './admin-pane/shape.ts';
import { adminMenu, pagesOf } from './settings-model.ts';

export const HUB_ADDRESS = 'hub';
const API = '/api/v1/admin';

const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const RUNS_IN: Readonly<Record<PaneTool['on'], string>> = { both: 'in Sprout and on computers', sprout: 'in Sprout', computer: 'on computers' };
const CUTS: Readonly<Record<CutId, string>> = { space: 'By space', model: 'By model', job: 'By job' };

function toolLine({ m, people }: Shown, t: PaneTool): string {
  const n = (x: Mark): number => people.filter((p) => markOf(p, t.id) === x).length;
  const holders = people.filter((p) => p.hold[t.id]);
  const use = m.everybody ? '' : `, ${n('use') + n('fail')} used it in 30 days${n('fail') ? `, it fails for ${n('fail')}` : ''}${n('held') ? `, nothing counts it for ${n('held')}` : ''}`;
  return `- ${t.name} (${t.id}, ${RUNS_IN[t.on]}): ${pl(holders.length, 'person holds', 'people hold')} it${use}${n('gap') ? `, ${n('gap')} miss what most of their ${kin(m)} has` : ''}.`;
}

/** One tool of one person: its uses in 30 days and how many failed. */
function holdText(t: PaneTool, h: readonly [number | null, number]): string {
  const [uses, failed] = h;
  return `${t.name}${uses === null ? '' : ` ${uses}${failed ? ` (${failed} failed)` : ''}`}`;
}

function personLine(m: PaneModel, p: PanePerson): string {
  const held = m.tools.flatMap((t) => (p.hold[t.id] ? [holdText(t, p.hold[t.id]!)] : []));
  const lacks = m.tools.flatMap((t) => (p.gaps.includes(t.id) ? [t.name] : []));
  const open = m.spaces.flatMap((w) => (p.spaces[w.id] ? [`${w.slug} ${p.spaces[w.id]}`] : []));
  const teams = p.teams.flatMap((t) => nameOf(m, 'team', t) ?? []);
  const facts = [
    p.left ? 'left' : p.invited ? 'never signed in' : '',
    teams.length ? `in ${teams.join(', ')}` : '',
    `holds ${held.length ? held.join(', ') : 'no tool'}`,
    lacks.length ? `misses ${lacks.join(', ')}` : '',
    `opens ${open.length ? open.join(', ') : 'no team space'}`,
    used(p) ? `used ${money(used(p))}${untold(p) >= 1 ? `, the hub was told of ${money(told(p))}` : ''}` : '',
    !showsOwn(m, p) || p.left || (p.invited && p.last === null) ? '' : `last used AI ${lastWords(p)}`,
    p.limit !== null && p.counted ? `${money(p.counted)} counts against $${p.limit}` : '',
  ];
  return `- ${p.name} (${p.id}; ${[p.title, p.role].filter(Boolean).join(', ')}): ${facts.filter(Boolean).join('; ')}.`;
}

const sections: readonly (readonly [string, (x: Shown) => readonly string[], (x: Shown) => string])[] = [
  [
    'Who has what',
    (x) => [
      ...x.m.tools.map((t) => toolLine(x, t)),
      '',
      `One tool whole: GET ${API}/pane/tool/<id>. Each person is under hub#people.${x.m.gives ? ` Give or take: POST ${API}/tools {"who": ["user:<id>"], "give": ["<tool id>"]}, or "take".` : ''}`,
    ],
    (x) => pl(x.m.tools.length, 'tool'),
  ],
  [
    'People',
    (x) => [
      ...(x.m.departments.length ? headings(x, 'department').flatMap(({ name, own }) => (own.length ? ['', `### ${deptPath(x.m, own[0]!) || name}`, '', ...ordered(x.m, own).map((p) => personLine(x.m, p))] : [])) : ordered(x.m, x.people).map((p) => personLine(x.m, p))),
      '',
      `${x.m.team === undefined ? `One person whole, with what their agent starts with, their agents, computers, and keys: ${PEOPLE_AT}<id>.` : `How one person comes into each space: GET ${API}/pane/person/<id>.`}`,
      ...(x.m.names?.length ? ['', `${pl(x.m.names.length, 'more name')} came from an issue tracker and ${x.m.names.length === 1 ? 'is' : 'are'} not counted: ${NAMES_AT}.`] : []),
    ],
    (x) => `${pl(x.people.length, 'person', 'people')}${x.m.departments.length ? ` in ${pl(headings(x, 'department').filter((h) => h.own.length && h.own[0]!.depts.length).length, 'department')}` : ''}: what each holds, opens, and costs`,
  ],
  ['Instructions', readsLines, readsSays],
  [
    'Money',
    (x) => {
      const all = [...x.people, ...x.apart];
      const total = all.reduce((t, p) => t + used(p), 0);
      const heard = all.reduce((t, p) => t + told(p), 0);
      return [
        `${money(total)} in ${x.m.monthName}, of which agents told the hub ${money(heard)}.${leftOut(x) ? ` It leaves out ${pl(leftOut(x), 'person', 'people')}.` : ''}`,
        '',
        ...x.apart.map((a) => `- ${a.name}: ${money(used(a))}`),
        ...(Object.keys(CUTS) as CutId[]).flatMap((c) => [`- ${CUTS[c]}: ${cutOf(all, c).map((r) => `${r.name} ${money(r.usd)}`).join(', ') || 'nothing yet'}`]),
        ...(x.m.seats.name ? [`- ${x.m.seats.name}: ${x.m.seats.held ?? 0} seats at $${x.m.seats.price ?? 0} a month`] : []),
        ...(x.m.team === undefined ? ['', `Every row as a file: GET /admin/money.csv?month=${x.m.month}. What jobs cost is at /admin/money?tab=jobs, and every limit at /admin/money/limits.`] : []),
      ];
    },
    (x) => money([...x.people, ...x.apart].reduce((t, p) => t + used(p), 0)),
  ],
  [
    'Use',
    (x) => {
      const every = x.m.everybody;
      const now = every ? every.active : x.people.filter(asks).length;
      const week = every ? every.week : x.people.filter(lately).length;
      return [`- Asked Sprout something this month: ${now}`, `- In the last seven days: ${week}`, ...x.m.answers.map((a) => `- ${a.name}: ${pct(a.share)}`), ...(x.m.team === undefined ? ['', 'The answers up close: admin/sprout/answers.'] : [])];
    },
    (x) => x.m.answers.map((a) => `${a.name} ${pct(a.share)}`).join(', '),
  ],
  [
    'What fails',
    (x) => {
      const f = failing(x);
      return [`${f.n.toLocaleString('en-US')} tool calls in 30 days, and ${f.fails.toLocaleString('en-US')} failed.`, '', ...f.tools.map((t) => `- ${t.name}: ${t.fails} of ${t.n}${t.hit ? `, for ${pl(t.hit, 'person', 'people')}` : ''}`), ...(x.m.team === undefined ? ['', 'Each problem up close: admin/sprout/failures. What agents of the hub itself met: friction#hub, load.'] : [])];
    },
    (x) => failing(x).tools.map((t) => t.name).join(', ') || 'nothing',
  ],
  ['What runs', (x) => [...x.m.parts.map((p) => `- ${p.name}: ${p.n}, ${p.line}${p.tone ? ` (${p.tone})` : ''}`), '', `One part whole: GET ${API}/pane/part/<${x.m.parts.map((p) => p.id).join('|')}>.`], (x) => x.m.parts.flatMap((p) => (p.tone ? [`${p.name} ${p.n} (${p.tone})`] : [])).join(', ') || 'all well'],
  ['Needs an admin', (x) => (x.m.needs.length ? x.m.needs.map((n, i) => `${i + 1}. ${n.tone}: ${n.title}. ${n.detail}${n.act?.href ? ` ${n.act.label}: ${n.act.href}` : n.act?.open ? ` ${n.act.label}: ${n.act.open.startsWith('person:') && x.m.team === undefined ? `${PEOPLE_AT}${n.act.open.slice('person:'.length)}` : `${HUB_ADDRESS}?sheet=${n.act.open}`}` : ''}`) : ['nothing']), (x) => String(x.m.needs.length)],
  ['Changed by people', (x) => [...x.m.changes.map((c) => `- ${c.when}: ${c.who} ${c.what}${c.undo ? ` (undo: ${c.undo.method} ${c.undo.url})` : ''}`), '', 'Every change: /admin/changes.'], (x) => String(x.m.changes.length)],
  ['Pages', (x) => adminMenu(x.m.team !== undefined).map((g) => `- ${g.title}: ${g.lines.map((l) => (l.tabs ? `${l.label} (${l.tabs.map((t) => `[${t.label}](${t.href})`).join(', ')})` : pagesOf(l).map((t) => `[${t.label}](${t.href})`).join(', '))).join(', ')}`), (x) => adminMenu(x.m.team !== undefined).map((g) => g.title).join(', ')],
];
/** What the whole hub shares is on no team's page. */
const WHOLE: ReadonlySet<string> = new Set(['Instructions', 'What runs', 'Changed by people']);
const sectionsOf = (m: PaneModel): typeof sections => (m.team === undefined ? sections : sections.filter(([title]) => !WHOLE.has(title)));

export function hubText(m: PaneModel): string {
  const x = shownOf(m, {});
  return `${['# Control room', '', sentence(x), ...m.says, ...sectionsOf(m).flatMap(([title, lines]) => ['', `## ${title}`, '', ...lines(x)])].join('\n').replace(/\n{3,}/g, '\n\n')}\n`;
}

export async function hubThing(ctx: AppContext, p: Principal): Promise<{ address: string; version: string; text: string }> {
  const text = hubText(await openPane(ctx, p));
  return { address: HUB_ADDRESS, version: (await sha256(text)).slice(0, 16), text };
}

export async function hubOutline(ctx: AppContext, p: Principal): Promise<string[]> {
  const x = shownOf(await openPane(ctx, p), {});
  return [`${HUB_ADDRESS}  the Control room: who has which tool, which instructions each reads, what they use and cost, what fails, ${x.m.team === undefined ? 'what runs, ' : ''}and what needs an admin${x.m.team === undefined ? '' : `, for ${x.m.team} alone`}; vantage_read ${HUB_ADDRESS}#<section>`, ...sectionsOf(x.m).map(([title, , says]) => `${HUB_ADDRESS}#${slug(title)}  ${says(x)}`)];
}
