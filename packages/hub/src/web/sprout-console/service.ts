/** Whether Sprout is up, fast, and has room: each goal, each part's last 28 days, and what goes on right now. */
import { dayOf } from '../../day.ts';
import { dayWords } from '../../sprout/rollout.ts';
import { chatsOn } from '../../sprout/settings.ts';
import { HUB_APP, WEB_APP } from '../../sprout/watch/act-name.ts';
import { GOALS, openIncidents, pastIncidents, type Incident } from '../../sprout/watch/incidents.ts';
import { grouped } from '../../sprout/watch/problems.ts';
import { nowOf } from '../../sprout/watch/peaks.ts';
import { sproutHref } from '../sprout-paths.ts';
import { bar, link, pill, row, section, when, type Block, type Part, type Stat } from './blocks.ts';
import { appTitles, count, Counts, countsIn, daysIn, lastDays, seconds, share, type Tally } from './facts.ts';
import { incidentWords } from './needs.ts';
import { toggle, type Page } from './page-kit.ts';
import { nodesLine } from './running.ts';
import { failsIn, GRAVE, grave, troubleIn } from './trouble.ts';

/** How a share or a time stands beside its goal. */
const goalStat = (label: string, value: number | undefined, goal: number, say: (n: number) => string, better: 'more' | 'less', none: string): Stat =>
  value === undefined ? { label, value: none, says: `Goal is ${say(goal)}` } : { label, value: say(value), says: `Goal is ${say(goal)}`, tone: (better === 'more' ? value >= goal : value <= goal) ? 'ok' : 'bad' };
const asShare = (n: number): string => share(n, 1);

const DAYS = 28;
/** Fewest calls and fails in a day before a share of them says anything, and the share of answers that died that says a part was slow going. */
const CALLS = 5;
const FAILS = 3;
const SLOW = 0.03;
/** Apps the strips name, the most called first. */
const APPS = 8;

type Day = { readonly tone: 'ok' | 'warn' | 'bad' | 'none'; readonly says: string };
const WORD = { ok: 'Fine', warn: 'Slow', bad: 'In trouble', none: 'Not used' } as const;

/** One act's day. Fewer calls or fails than this say nothing of it. */
function actDay(n: number, fails: number, slow: boolean): Day {
  if (n < CALLS || fails < FAILS || fails / n < GRAVE) return { tone: 'ok', says: 'fine' };
  const of = `${count(fails)} of ${count(n)} calls failed`;
  return slow ? { tone: 'warn', says: `slow, ${of}` } : { tone: 'bad', says: `in trouble, ${of}` };
}

function strip(label: string, days: readonly string[], day: (d: string) => Day, trouble = false): Part {
  const all = days.map(day);
  const last = [...all].reverse().find((d) => d.tone !== 'none');
  return { kind: 'strip', label, days: all.map((d, i) => ({ tone: d.tone, says: `${i === all.length - 1 ? 'Today' : `${all.length - 1 - i} ${all.length - 1 - i === 1 ? 'day' : 'days'} ago`}: ${d.says}` })), says: trouble ? WORD.bad : last?.tone === 'bad' ? 'A bad day' : WORD[last?.tone ?? 'none'] };
}

const minutes = (i: Incident): number => Math.max(1, Math.round(((i.endedAt ?? new Date()).getTime() - i.beganAt.getTime()) / 60_000));
const long = (m: number): string => (m < 90 ? `${m} ${m === 1 ? 'minute' : 'minutes'}` : m < 2880 ? `${Math.round(m / 60)} hours` : `${Math.round(m / 1440)} days`);

export const servicePage: Page = async (a) => {
  const { ctx, p, s } = a;
  const db = ctx.dbRead;
  const span = lastDays(DAYS);
  const days = daysIn(span);
  const lately = lastDays(7);
  const [week, rows, title, open, past, fails, now, nodes] = await Promise.all([
    countsIn(db, p.orgId, lately),
    db.query<Tally & { day: string; what: string }>("select to_char(day, 'YYYY-MM-DD') as day, what, key, n, total from sprout_day_counts where org_id = $1 and day between $2::date and $3::date and what in ('act', 'job-act', 'dead', 'turn', 'ms-first', 'peak')", [p.orgId, span.from, span.to]),
    appTitles(db, p.orgId),
    openIncidents(db, p.orgId),
    pastIncidents(db, p.orgId, 8),
    failsIn(db, p.orgId, span),
    nowOf(db, p.orgId).then((m) => m.get(p.orgId)),
    nodesLine(a),
  ]);
  const inTrouble = new Set((await troubleIn(db, p.orgId, week, lately)).filter(grave).map((x) => x.app));
  const by = new Map(days.map((d) => [d, new Counts(rows.filter((r) => r.day === d))]));
  const apps = new Map<string, number>();
  for (const r of rows) if (r.what === 'act' || r.what === 'job-act') apps.set(r.key.split('/')[0]!, (apps.get(r.key.split('/')[0]!) ?? 0) + r.n);
  const shown = [...apps].filter(([app]) => app !== HUB_APP && app !== WEB_APP).sort((x, y) => y[1] - x[1]).slice(0, APPS).map(([app]) => app);
  // An act is slow where that is how it fails most: its rows come the most failed first.
  const slow = new Set([...grouped(fails, (f) => `${f.app}/${f.act}`)].filter(([, of]) => of[0]!.kind === 'slow').map(([key]) => key));
  /** An app's day is its worst act's: one that breaks is not hidden by many that work. */
  const appDay = (d: string, app: string): Day => {
    const acts = by.get(d)!.acts().filter((t) => t.key.startsWith(`${app}/`));
    if (!acts.length) return { tone: 'none', says: 'not used' };
    const all = acts.map((t) => actDay(t.n, t.total, slow.has(t.key)));
    return all.find((x) => x.tone === 'bad') ?? all.find((x) => x.tone === 'warn') ?? all[0]!;
  };
  const deadDay = (d: string, why: string, slow: boolean): Day => {
    const c = by.get(d)!;
    const n = c.answers();
    const dead = c.n('dead', why);
    if (!n) return { tone: 'none', says: 'not used' };
    if (dead >= 2 && dead / n >= SLOW) return { tone: dead / n >= GRAVE ? 'bad' : 'warn', says: `${count(dead)} of ${count(n)} answers died` };
    const first = c.time('ms-first');
    return slow && n >= CALLS && first !== undefined && first > 2 * GOALS.firstMs ? { tone: 'warn', says: `slow, ${seconds(first)} to the first word` } : { tone: 'ok', says: 'fine' };
  };
  const calls = week.calls();
  const parts = (['place', 'machine', 'setup', 'think'] as const).map((k) => ({ label: { place: 'Waits for a place', machine: 'Machine starts', setup: 'Reads its setup', think: 'Model thinks' }[k], ms: week.time(`ms-${k}`) }));
  const longest = Math.max(1, ...parts.map((x) => x.ms ?? 0));
  const first = week.time('ms-first');
  const today = by.get(dayOf())!;
  const most = Math.max(today.n('peak', 'open'), now?.open ?? 0);
  const limit = today.n('peak', 'model-limit');
  const blocks: Block[] = [
    {
      kind: 'stats',
      stats: [
        goalStat('Answers that finish', week.finished(), GOALS.finish, asShare, 'more', 'None yet'),
        goalStat('First word', first, GOALS.firstMs, seconds, 'less', 'None yet'),
        goalStat('Tool calls that work', calls.n ? 1 - calls.fails / calls.n : undefined, GOALS.calls, asShare, 'more', 'None yet'),
        { label: 'Chats open at once', value: count(most), says: 'The most today' },
      ],
    },
    section('parts', `Each part, last ${DAYS} days`, [
      strip('Model', days, (d) => deadDay(d, 'model', true)),
      strip('Chat machines', days, (d) => deadDay(d, 'machine', false)),
      strip('Vantage', days, (d) => appDay(d, HUB_APP), inTrouble.has(HUB_APP)),
      ...(apps.has(WEB_APP) ? [strip('The web', days, (d) => appDay(d, WEB_APP), inTrouble.has(WEB_APP))] : []),
      ...shown.map((app) => strip(title(app), days, (d) => appDay(d, app), inTrouble.has(app))),
      { kind: 'strip-legend' },
    ]),
    {
      kind: 'pair',
      parts: [
        section('where', first === undefined ? 'Where the wait goes' : `Where ${seconds(first).replace(/ s$/, ' seconds').replace(/ min$/, ' minutes')} goes`, first === undefined ? [{ kind: 'words', text: 'No answer was timed this week.', quiet: true }] : parts.map((x) => bar(x.label, x.ms ?? 0, longest, x.ms === undefined ? 'Not timed' : seconds(x.ms)))),
        section('now', 'Right now', [
          ...(nodes ? [nodes.part] : []),
          row('Chats open', undefined, { kind: 'words', text: count(now?.open ?? 0), strong: true }),
          row('Answers being written', undefined, { kind: 'words', text: count(now?.answering ?? 0), strong: true }),
          row('People waiting', undefined, { kind: 'words', text: count(now?.waiting ?? 0), strong: true }),
          row('Model limit used', 'Busiest hour today', { kind: 'words', text: limit ? `${limit}%` : 'Not told yet', strong: true }),
        ], nodes ? { acts: [nodes.act] } : {}),
      ],
    },
    section('tell', 'Tell an admin when', [
      row('A goal is missed for an hour', 'Lands in the Inbox, in the Admin lane.', toggle('A goal is missed for an hour', 'tell_admins.goals', s.tellAdmins.goals)),
      row('An app starts to fail more than usual', 'It learns what usual is from the days before.', toggle('An app starts to fail more than usual', 'tell_admins.apps', s.tellAdmins.apps)),
      row('People wait more than 30 seconds for a place', undefined, toggle('People wait more than 30 seconds for a place', 'tell_admins.waiting', s.tellAdmins.waiting)),
    ]),
    section(
      'past',
      'What went wrong before',
      past.length
        ? past.map((i) => {
            const w = incidentWords(i, title);
            const problem = i.kind === 'app' ? i.says : undefined;
            const day = dayWords(dayOf(i.beganAt));
            const lead = i.kind === 'app' ? w.title : `${w.title.charAt(0).toLowerCase()}${w.title.slice(1)}`;
            return row(`${day}: ${lead}`, [w.says, i.endedAt ? `Over after ${long(minutes(i))}.` : 'Still open.'].filter(Boolean).join(' '), ...when(problem, link('See it', sproutHref(`failures/${problem ?? ''}`))));
          })
        : [{ kind: 'words', text: 'Nothing yet. The hub keeps each stretch of trouble here.', quiet: true }],
    ),
  ];
  const live = chatsOn(s);
  const bad = open.some((i) => i.kind === 'goal' || i.kind === 'waiting');
  return { title: 'Service', says: 'Is it up, is it fast, and is there room?', acts: [!live ? pill('Off', 'quiet') : bad ? pill('In trouble', 'bad') : pill('Live', 'ok')], blocks };
};
