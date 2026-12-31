/** Who may use Sprout, a wave at a time; what the next wave still lacks; and a person's first day with it. */
import { calendarDay, dayOf } from '../../day.ts';
import { memberNames } from '../../sprout/members.ts';
import { TRY_DEFAULT } from '../../sprout/rollout-settings.ts';
import { begun, dayWords, type Wave } from '../../sprout/rollout.ts';
import { usersOf } from '../admin-pane/counted.ts';
import { bar, pill, row, section, when, type Act, type Block, type Call, type Field, type Form, type Part, type Who } from './blocks.ts';
import { appTitles, count, lastDays, people, usedIn, type PersonUse, type Span } from './facts.ts';
import { API, roster, SETTINGS, toggle, type Page } from './page-kit.ts';
import { OWN_TOOLS, readiness, wantSignIn } from './ready.ts';

const waveFields = (w: Wave | undefined, who: readonly Who[]): Field[] => [
  { kind: 'text', id: 'name', label: 'What it is called', max: 80, needed: true, ...(w ? { value: w.name } : {}) },
  { kind: 'who', id: 'who', label: 'Who is in it', value: who, from: ['team', 'person'], none: 'Nobody yet' },
  { kind: 'date', id: 'starts', label: 'The day it starts', ...(w?.starts ? { value: w.starts } : {}) },
  { kind: 'switch', id: 'pilot', label: 'It is the pilot', value: w?.pilot ?? false, says: 'Its people get every new version first. One wave is the pilot.' },
];

const waveUrl = (name: string): string => `${API}/waves/${encodeURIComponent(name)}`;
const waveForm = (w: Wave, who: readonly Who[]): Form => ({ method: 'PUT', url: waveUrl(w.name), fields: waveFields(w, who), save: 'Save', remove: { label: 'Take the wave away', method: 'DELETE', url: waveUrl(w.name), confirm: `Take ${w.name} away? Its people start when everyone else does.` } });

/** Weeks the bars go back, and how many waves they tell apart; the rest stand together. */
const WEEKS = 8;
const TOLD = 3;

/** Of the people who have Sprout now, who used it each week, by wave; and how many made a habit of it. */
function usedEachWeek(folk: readonly PersonUse[], waves: readonly Wave[], spans: readonly Span[], used: readonly ReadonlySet<string>[], today: string): Block {
  const has = folk.filter((u) => u.has);
  const shown = waves.filter((w) => begun(w.starts, today)).slice(0, TOLD).map((w) => w.name);
  const rest = has.filter((u) => !shown.includes(u.wave)).length;
  const names = [...shown.map((n) => ({ name: n, size: has.filter((u) => u.wave === n).length })), ...(rest || !shown.length ? [{ name: shown.length ? 'Everyone else' : 'Everyone', size: rest }] : [])];
  const at = new Map(has.map((u) => [u.id, shown.includes(u.wave) ? shown.indexOf(u.wave) : names.length - 1]));
  const habit = has.filter((u) => u.days >= 3).length;
  return section('used', 'Used it each week', [
    {
      kind: 'stack',
      says: 'Of the people who have Sprout now, who used it each week, by wave',
      names: names.map((n) => `${n.name}, ${count(n.size)} people`),
      bars: spans.map((span, i) => {
        const by = names.map(() => 0);
        for (const id of used[i]!) if (at.has(id)) by[at.get(id)!]!++;
        return { label: calendarDay(span.to, span.to), values: by };
      }),
    },
  ], { says: `${count(habit)} of ${count(has.length)} use it three days a week or more.` });
}

const plural = (n: number): string => `${count(n)} ${n === 1 ? 'person' : 'people'}`;

export const peoplePage: Page = async (a) => {
  const { ctx, p, s } = a;
  const db = ctx.dbRead;
  const today = dayOf();
  const spans = Array.from({ length: WEEKS }, (_, i) => lastDays(7, WEEKS - 1 - i, today));
  const [folk, weeks, want, title, members] = await Promise.all([
    usersOf(ctx, p.orgId, s, today),
    usedIn(db, p.orgId, spans),
    wantSignIn(db, p.orgId, today),
    appTitles(db, p.orgId),
    Promise.all(s.waves.map((w) => memberNames(db, p.orgId, w.who))),
  ]);
  const used = weeks.at(-1)!;
  const inWave = (name: string): PersonUse[] => folk.filter((u) => u.wave === name);
  const usedBy = (who: readonly PersonUse[]): Act => {
    const n = who.filter((u) => used.has(u.id)).length;
    return pill(n ? `${people(n)} used it this week` : 'Nobody used it this week', n ? 'ok' : 'quiet');
  };
  const waves = s.waves.map((w, i): Part => {
    const who = inWave(w.name);
    const live = begun(w.starts, today);
    const pilot = w.pilot ? ' Gets every new version first.' : '';
    const ready = readiness(who, want);
    const says = live ? `${plural(who.length)}, live since ${dayWords(w.starts!)}.${pilot}` : w.starts ? `${plural(who.length)}, ${who.length === 1 ? 'starts' : 'start'} ${dayWords(w.starts)}.${pilot}` : `${plural(who.length)}, no date yet.${pilot}`;
    const acts: Act[] = [...(live ? [usedBy(who)] : w.starts ? [pill(`${count(ready.ready)} of ${count(who.length)} ready`, ready.lacking.length ? 'warn' : 'ok')] : []), ...when<Act>(a.acts, { kind: 'form', label: w.starts ? 'Change' : 'Set a date', form: waveForm(w, members[i]!) })];
    return { kind: 'wave', state: live ? 'on' : w.starts ? 'soon' : 'none', title: w.name, says, acts };
  });
  const rest = folk.filter((u) => !u.wave);
  const restLive = s.rest === 'now' || (s.rest !== 'never' && begun(s.rest, today));
  const restWord = s.waves.length ? 'Everyone else' : 'Everyone';
  const restForm: Form = {
    method: 'PUT',
    url: `${API}/everyone-else`,
    fields: [
      { kind: 'choice', id: 'when', label: `${restWord} has Sprout`, value: s.rest === 'now' || s.rest === 'never' ? s.rest : 'day', options: [['now', 'Now'], ['day', 'From a day'], ['never', 'Not yet']] },
      { kind: 'date', id: 'day', label: 'The day', ...(s.rest === 'now' || s.rest === 'never' ? {} : { value: s.rest }) },
    ],
    save: 'Save',
  };
  waves.push({
    kind: 'wave',
    state: restLive ? 'on' : s.rest === 'never' ? 'none' : 'soon',
    title: restWord,
    says: `${plural(rest.length)}, ${restLive ? (s.rest === 'now' ? 'live now.' : `live since ${dayWords(s.rest)}.`) : s.rest === 'never' ? 'no date yet.' : `${rest.length === 1 ? 'starts' : 'start'} ${dayWords(s.rest)}.`}`,
    acts: [...when<Act>(restLive && rest.length, usedBy(rest)), ...when<Act>(a.acts, { kind: 'form', label: s.rest === 'never' ? 'Set a date' : 'Change', form: restForm })],
  });

  const next = s.waves.filter((w) => w.starts && !begun(w.starts, today)).sort((x, y) => (x.starts! < y.starts! ? -1 : 1))[0];
  const target = next ? inWave(next.name) : folk.filter((u) => u.has);
  const ready = readiness(target, want);
  const app = (id: string): string => (id === OWN_TOOLS ? 'Mail and files' : title(id));
  const lacks = ready.lacking.length;
  const say = (n: number): string => (next ? count(n) : people(n));
  const missing: Part[] = [
    bar('Ready', ready.ready, ready.people, count(ready.ready)),
    ...ready.signIn.map((x) => bar(`${app(x.app)} not signed in`, x.n, ready.people, say(x.n), 'warn')),
    ...when(ready.never, bar('Never opened Vantage', ready.never, ready.people, say(ready.never), 'warn')),
    ...when(lacks, row(`Send the ${say(lacks).toLowerCase()} what they are missing`, 'Each one gets their own link and nothing else.', ...when<Act>(a.acts, { kind: 'call', label: 'Send', main: true, method: 'POST', url: `${API}/ready`, body: next ? { wave: next.name } : {}, confirm: `Send ${lacks === 1 ? 'one person' : `${count(lacks)} people`} what they still lack? Each one gets it by mail or in their Inbox, as they chose.`, done: 'Sent to each of them.' }))),
  ];

  const text = (id: string, label: string, value: string, o: { readonly rows?: number; readonly hint?: string; readonly max: number }): Form => ({ method: 'PATCH', url: SETTINGS, into: 'set', fields: [{ kind: 'text', id, label, value, ...o }], save: 'Save' });
  const edit = (form: Form): Act[] => [...when<Act>(a.acts, { kind: 'form', label: 'Edit', form })];
  const starts = s.waves.length ? (next?.starts ?? '') : '';
  const groups = s.waves.flatMap((w, i) => (begun(w.starts, today) ? members[i]!.map((m) => ({ name: m.name, ref: m.ref })) : []));
  const take = (g: { readonly name: string; readonly ref: string }): Omit<Call, 'label'> => ({ method: 'PUT', url: `${API}/members`, body: { who: [g.ref], wave: '' }, confirm: `Take ${g.name} out? They have Sprout again when everyone else does.` });
  const mayUse: Act = {
    kind: 'chips',
    chips: restLive ? [...groups.map((g) => ({ text: g.name })), { text: restWord }] : groups.map((g) => ({ text: g.name, ...(a.acts ? { take: take(g) } : {}) })),
    ...(a.acts && s.waves.length && !restLive
      ? { add: { label: 'Add a group', form: { method: 'PUT', url: `${API}/members`, fields: [{ kind: 'who', id: 'who', label: 'Who may use it', value: [], from: ['team', 'person'], none: 'Pick a team or a person' }, { kind: 'choice', id: 'wave', label: 'With which wave', value: s.waves.find((w) => begun(w.starts, today))?.name ?? s.waves[0]!.name, options: s.waves.map((w) => [w.name, w.name] as const) }], save: 'Add' } } }
      : {}),
  };
  const others = s.rollout.others_see || (starts ? `Sprout starts for you on ${dayWords(starts)}.` : 'Sprout has not started for you yet.');
  const blocks: Block[] = [
    section('waves', 'Waves', waves),
    usedEachWeek(folk, s.waves, spans, weeks, today),
    ...when(target.length, section('ready', next ? `Getting ${next.name} ready` : 'Getting everyone ready', missing)),
    section('first', 'Their first day', [
      row('Welcome note', `${s.rollout.welcome ? `"${s.rollout.welcome}"` : 'Not written yet.'} From you, in the chat, the first time they open it.`, ...edit(text('rollout.welcome', 'The note they read first', s.rollout.welcome, { rows: 4, max: 600, hint: 'Like: Hello. Sprout can find a file, draft a reply, or look up a number. Nobody else reads your chats.' }))),
      row('Three things to try', `${s.rollout.try.length ? s.rollout.try.join('. ') : `Vantage's own: ${TRY_DEFAULT.join('. ')}`}.`.replace(/([.?!])\.$/, '$1').replace(/\?\./g, '?'), ...edit({ method: 'PATCH', url: SETTINGS, into: 'set', fields: [{ kind: 'lines', id: 'rollout.try', label: 'One to a line, three at most', value: s.rollout.try, rows: 3, hint: TRY_DEFAULT.join('\n') }], save: 'Save' })),
      row('Answers filled in for them', 'Their team and manager, from the directory. They can change them.', toggle('Answers filled in for them', 'rollout.fill_answers', s.rollout.fill_answers)),
      row('Bring their old chats over', 'Not built yet. It has its own item.', pill('Later', 'quiet')),
    ]),
    section('may', 'Who may use it', [
      row('People in these groups', groups.length || restLive ? undefined : 'Nobody yet. Start a wave, and its people have it from that day.', mayUse),
      row(`${restWord} ${s.waves.length ? 'sees' : 'who does not have it sees'}`, `"${others}"`, ...edit(text('rollout.others_see', 'What someone sees who does not have Sprout yet', s.rollout.others_see, { rows: 2, max: 300, hint: 'Left empty, it says the day they start.' }))),
    ]),
  ];
  const add: Act = { kind: 'form', label: 'Add a wave', main: true, form: { says: s.waves.length || s.rest !== 'now' ? 'Whoever you put in it leaves the wave they were in.' : `Everyone has Sprout now, and keeps it. Set "${restWord}" to "Not yet" to start it a wave at a time.`, method: 'POST', url: `${API}/waves`, fields: waveFields(undefined, []), save: 'Add the wave' } };
  return { title: 'Rollout waves', says: 'Who may use Sprout, and who gets it next.', acts: [...when(a.acts, add)], blocks, ...(await roster(a, 'team', 'person')) };
};
