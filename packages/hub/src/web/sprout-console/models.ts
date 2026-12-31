/** What does the thinking, for whom, beside your own numbers for each model; and where a chat runs. */
import { thumbsIn } from '../../sprout/corrections-read.ts';
import { EFFORTS } from '../../sprout/contract.ts';
import { EFFORT_DESCRIPTIONS, EFFORT_LABELS } from '../../sprout/levels.ts';
import { readModels } from '../../sprout/models.ts';
import { chatsOn } from '../../sprout/settings.ts';
import { trialsOn } from '../../sprout/watch/trials.ts';
import { agentTemplates } from '../../templates/store.ts';
import { sproutHref } from '../sprout-paths.ts';
import { link, pill, row, section, when, type Act, type Block, type Call, type Cell, type Field, type Form, type Part, type Who } from './blocks.ts';
import { count, countsIn, dollars, lastDays, seconds, share, type Counts, modelWord } from './facts.ts';
import { API, roster, setting, SETTINGS, toggle, type At, type Page } from './page-kit.ts';
import { timeOf } from './trouble.ts';

/** Fewest thumbs before a share of them says anything of a model. */
const THUMBS = 5;

interface Pickable {
  readonly value: string;
  readonly name: string;
}

/** A model's own answers: the counts keep the id it ran as, and the picker names it by its family. */
function numbersOf(counts: Counts, rated: Awaited<ReturnType<typeof thumbsIn>>, model: Pickable): { readonly first?: number; readonly usd?: number; readonly up?: string } {
  const is = (id: string): boolean => id === model.value || modelWord(id) === modelWord(model.value);
  const ran = counts.all('model').filter((t) => is(t.key));
  const n = ran.reduce((s, t) => s + t.n, 0);
  const thumbs = rated.filter((t) => t.model !== null && is(t.model));
  const up = thumbs.filter((t) => t.rating === 'up').reduce((s, t) => s + t.n, 0);
  const all = thumbs.reduce((s, t) => s + t.n, 0);
  const most = [...ran].sort((a, b) => b.n - a.n)[0];
  const first = most ? counts.time('ms-model', 0.5, `${most.key}|`) : undefined;
  return { ...(first === undefined ? {} : { first }), ...(n ? { usd: ran.reduce((s, t) => s + t.total, 0) / n } : {}), ...(all >= THUMBS ? { up: `${Math.round((up / all) * 100)}%` } : {}) };
}

/** The people and teams set to one model in one way, as one row; a team has a row of its own. */
async function setGroups({ ctx, p, s }: At): Promise<readonly { readonly model: string; readonly lock: boolean; readonly who: readonly Who[]; readonly team: boolean }[]> {
  const rows = [...s.people.values()];
  if (!rows.length) return [];
  const [teams, people] = await Promise.all([
    ctx.dbRead.query<Who>("select 'team:' || slug as ref, name from teams where org_id = $1", [p.orgId]),
    ctx.dbRead.query<Who>('select lower(email) as ref, coalesce(display_name, email) as name from users where org_id = $1 and lower(email) = any($2::text[])', [p.orgId, rows.map((r) => r.person)]),
  ]);
  const named = new Map([...teams, ...people].map((w) => [w.ref, w.name]));
  const out = new Map<string, { model: string; lock: boolean; who: Who[]; team: boolean }>();
  for (const r of rows) {
    const team = r.person.startsWith('team:');
    const key = team ? r.person : `${r.model} ${r.lock}`;
    const g = out.get(key) ?? { model: r.model, lock: r.lock, who: [], team };
    g.who.push({ ref: r.person, name: named.get(r.person) ?? r.person });
    out.set(key, g);
  }
  return [...out.values()].sort((a, b) => Number(b.team) - Number(a.team));
}

export const modelsPage: Page = async (a) => {
  const { ctx, p, s } = a;
  const db = ctx.dbRead;
  const [kept, counts, rated, groups, templates, trials] = await Promise.all([readModels(ctx)(), countsIn(db, p.orgId, lastDays(30)), thumbsIn(db, p.orgId, timeOf(lastDays(30))), setGroups(a), agentTemplates(db, p.orgId), trialsOn(db, p.orgId)]);
  const offered: Pickable[] = kept.models.filter((m) => m.value !== 'default').map((m) => ({ value: m.value, name: m.name }));
  // A list that cannot be read still shows the one chats start on.
  if (!offered.some((m) => m.value === s.model)) offered.unshift({ value: s.model, name: modelWord(s.model) });
  offered.sort((x, y) => Number(y.value === s.model) - Number(x.value === s.model));
  const nameOf = (value: string): string => offered.find((m) => m.value === value)?.name ?? modelWord(value);
  const table: Part = {
    kind: 'table',
    head: [{ text: 'Model' }, { text: 'First word', n: true }, { text: 'Cost an answer', n: true }, { text: 'Thumbs up', n: true }, { text: '' }],
    rows: offered.map((m): Cell[] => {
      const n = numbersOf(counts, rated, m);
      const start = m.value === s.model;
      const url = `${API}/models/${encodeURIComponent(m.value)}`;
      return [
        { text: m.name, strong: true, ...(start ? { acts: [pill('Starts here', 'info')] } : {}) },
        { text: n.first === undefined ? 'None yet' : seconds(n.first) },
        { text: n.usd === undefined ? 'None yet' : dollars(n.usd) },
        { text: n.up ?? 'Too few' },
        { text: '', acts: [{ kind: 'switch', label: m.name, on: start || !s.modelsOff.has(m.value), method: 'PUT', url, bodyOn: { on: true }, bodyOff: { on: false }, confirm: `Take ${m.name} out of the list people pick from? Whoever is on it moves to the one chats start on.`, ...(start || !a.acts ? { fixed: true as const } : {}) }] },
      ];
    }),
  };
  const pilot = s.waves.some((w) => w.pilot && w.who.length > 0);
  const on = offered.filter((m) => m.value === s.model || !s.modelsOff.has(m.value));
  const tried = trials.find((t) => t.kind === 'model')?.new.model;
  const start: Form = {
    says: s.rollout.pilot_first && pilot ? 'The pilot tries it first, and Versions shows how it does. Nobody else moves until you give it to everyone.' : 'Everyone starts on it from their next chat, but for those who picked another or have one set below.',
    method: 'PUT',
    url: `${API}/models/start`,
    fields: [{ kind: 'choice', id: 'model', label: 'Every chat starts on', value: s.model, options: on.map((m) => [m.value, m.name] as const) }],
    save: 'Save',
  };
  const form = (g?: (typeof groups)[number]): Form => {
    const fields: Field[] = [
      { kind: 'who', id: 'who', label: 'For whom', value: g?.who ?? [], from: ['team', 'person'], none: 'Pick a team or a person' },
      { kind: 'choice', id: 'model', label: 'Their chats start on', value: g?.model ?? s.model, options: on.map((m) => [m.value, m.name] as const) },
      { kind: 'switch', id: 'lock', label: 'Hold them to it', value: g?.lock ?? false, says: 'They cannot pick another.' },
    ];
    return { method: 'PUT', url: `${API}/models/for`, base: { was: (g?.who ?? []).map((w) => w.ref) }, fields, save: 'Save', ...(g ? { remove: { label: 'Take it away', method: 'PUT', url: `${API}/models/for`, body: { was: g.who.map((w) => w.ref), who: null }, confirm: 'Let them start where everyone does?' } } : {}) };
  };
  const names = (g: (typeof groups)[number]): string => (g.team || g.who.length === 1 ? g.who[0]!.name : `${count(g.who.length)} people`);
  const setFor = groups.map((g) => row(`${names(g)} ${g.who.length > 1 ? (g.lock ? 'are held to' : 'start on') : g.lock ? 'is held to' : 'starts on'} ${nameOf(g.model)}`, g.lock ? 'They cannot pick another.' : 'They can still pick another.', ...when<Act>(a.acts, { kind: 'form', label: 'Change', form: form(g) })));
  const starts = counts.time('ms-machine');
  const own = templates.filter((t) => t.offered && t.now?.facts.hosted && !t.now.facts.runs);
  const agent = s.hostTemplate;
  const agentName = templates.find((t) => t.name === agent)?.title ?? agent;
  // The one in use stays in the list, also when the runtime offers it no more.
  const agents = [...when(agent && !own.some((t) => t.name === agent), [agent!, agentName!] as const), ...own.map((t) => [t.name, t.title] as const)];
  const runsOn = (o: Pick<Form, 'save' | 'remove'>): Form => ({ says: 'Pick the agent every chat runs on. Everyone may use the one you pick.', method: 'PATCH', url: SETTINGS, into: 'set', base: { 'hosts.shared': true }, fields: [{ kind: 'choice', id: 'hosts.template', label: 'Agent', value: agent ?? agents[0]![0], options: agents }], ...o });
  const off: Call = { label: 'Turn it off', method: 'PATCH', url: SETTINGS, body: setting('hosts.shared', false), confirm: s.ownMachines ? "Turn it off? Chats run only on people's own computers then." : 'Turn it off? Nobody can chat with Sprout then.' };
  const machine: readonly Act[] = agent
    ? [pill('Always', 'ok'), ...when<Act>(a.acts, { kind: 'form', label: 'Change', form: runsOn({ save: 'Save', remove: off }) })]
    : [a.acts && agents.length ? { kind: 'form', label: 'Turn on', main: true, form: runsOn({ save: 'Turn on' }) } : pill('Off', 'quiet')];
  const read = dollars(s.deskRead.usd_max);
  const readMax: Act = { kind: 'value', label: 'The most one morning may cost a person', text: read, ...(a.acts ? { form: { says: 'The cards past it wait unread until the next morning.', method: 'PATCH' as const, url: SETTINGS, into: 'set', fields: [{ kind: 'number' as const, id: 'desk_read.usd_max', label: 'The most one morning may cost a person', value: s.deskRead.usd_max, min: 0.05, max: 5, step: 0.05, unit: 'dollars' }], save: 'Save' } } : {}) };
  const blocks: Block[] = [
    ...when<Block>(kept.reach.state === 'error', { kind: 'note', tone: 'warn', text: 'The list of models could not be read just now, so this is the last one the hub knew.' }),
    section('start', 'What everyone starts on', [
      row(`Every chat starts on ${nameOf(s.model)}`, 'For everyone who picked no other.', ...when<Act>(a.acts, { kind: 'form', label: 'Change', form: start })),
      ...when(tried, row(`The pilot is trying ${nameOf(tried ?? '')}`, 'Give it to everyone, or go back, at Versions.', link('See how it does', sproutHref('versions')))),
    ]),
    section('models', 'Models people may pick', [table], { says: 'Your own numbers from the last 30 days, so you can choose with your eyes open.' }),
    section('levels', 'How hard it may think', EFFORTS.map((e) => row(EFFORT_LABELS[e], EFFORT_DESCRIPTIONS[e], toggle(EFFORT_LABELS[e], `levels.${e}`, s.levels.includes(e), { fixed: !a.acts }))), { says: 'Turn a level off, and nobody can pick it. A chat on it moves to the nearest level below that is still on. Default always stays: the model picks for itself.' }),
    section('for', 'Set for some people', setFor.length ? setFor : [{ kind: 'words', text: `Nobody. Every chat starts on ${nameOf(s.model)}, and each person may pick another.`, quiet: true }], { acts: [...when<Act>(a.acts, { kind: 'form', label: 'Add', form: form() })] }),
    section('where', 'Where a chat runs', [
      row("In its own machine, away from everyone else's", agent ? `Runs on ${agentName}. ${starts === undefined ? '' : `Starts in ${seconds(starts).replace(/^1 s$/, '1 second').replace(/ s$/, ' seconds')}. `}Gone when the chat ends.` : 'Off, so nobody chats here yet. It is gone when the chat ends.', ...machine),
      row("On a person's own computer", "Uses that person's own sign-in. Their chats still count here.", toggle("On a person's own computer", 'hosts.own_machines', s.ownMachines, { fixed: !a.acts })),
    ]),
    section('extras', 'Extras', [row("Read each person's Inbox in the morning", `At most ${read} a person. Each person turns it on for themselves.`, readMax, toggle("Read each person's Inbox in the morning", 'desk_read.on', s.deskRead.on, { fixed: !a.acts }))]),
  ];
  return { title: 'Models and computers', says: 'What does the thinking, and where it runs.', acts: [...when<Act>(!chatsOn(s), pill('Off', 'quiet')), link('Settings as text', sproutHref('models/text'))], blocks, ...(await roster(a, 'team', 'person')) };
};
