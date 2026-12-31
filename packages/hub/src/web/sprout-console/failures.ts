/** What broke, why, for how many, and what fixes it: every problem in one table, and one problem up close. */
import { calendarDay, dayOf } from '../../day.ts';
import { notFound } from '../../http.ts';
import { switches } from '../../live/switches.ts';
import { dayWords } from '../../sprout/rollout.ts';
import type { FailKind } from '../../sprout/watch/fail-kind.ts';
import { HUB_APP, WEB_APP } from '../../sprout/watch/act-name.ts';
import { doorsFor, givenWith } from '../../sprout/watch/problem-acts.ts';
import { actDays, problemOf, type Problem } from '../../sprout/watch/problems.ts';
import { sproutHref } from '../sprout-paths.ts';
import { bar, link, pill, row, section, when, type Act, type Block, type Cell, type ConsolePage, type Part } from './blocks.ts';
import { actWords, appTitles, count, countsIn, dayFrom, daysIn, DEAD_WORDS, FAIL_WORDS, FEW, lastDays, people, share } from './facts.ts';
import { API, periods, type At, type Page } from './page-kit.ts';
import { actsName, failsIn, howOften, kindsIn, kindWords, problemName, since, startOf, troubleIn, verb, withVersion } from './trouble.ts';

const sentenceOf = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const none = (text: string): Part[] => [{ kind: 'words', text, quiet: true }];

export const failuresPage: Page = async (a) => {
  const { ctx, p } = a;
  const db = ctx.dbRead;
  const month = a.period === 'month';
  const n = month ? 30 : 7;
  const span = lastDays(n);
  const word = month ? 'month' : 'week';
  const [counts, fails, kinds, title] = await Promise.all([countsIn(db, p.orgId, span), failsIn(db, p.orgId, span), kindsIn(db, p.orgId, span), appTitles(db, p.orgId)]);
  const trouble = await troubleIn(db, p.orgId, counts, span);
  const calls = counts.calls();
  const failed = fails.reduce((t, f) => t + f.n, 0);
  const all = Math.max(calls.n, failed);
  const past = fails.reduce((t, f) => t + f.past, 0);
  const felt = fails.reduce((t, f) => t + f.felt, 0);
  const jobs = fails.reduce((t, f) => t + f.jobs, 0);
  const odd = fails.filter((f) => !trouble.some((t) => t.app === f.app && t.kind === f.kind && t.acts.includes(f.act)));
  const oddN = odd.reduce((t, f) => t + f.n, 0);
  const dead = counts.n('dead');
  const fresh = trouble.filter((t) => Date.now() - t.beganAt.getTime() < 3 * 86_400_000).length;
  const rows: Cell[][] = [
    ...trouble.map((t): Cell[] => {
      const version = withVersion(t, title);
      return [
        { text: `${title(t.app)}: ${actsName(t)}`, strong: true, href: sproutHref(`failures/${t.id}`), small: `Since ${since(t)}${version ? `, with ${version}` : ''}${t.state === 'fixing' ? '. Being fixed.' : ''}` },
        { text: kindWords(t.kind as FailKind, title(t.app)) },
        { text: `${count(t.fails)} of ${count(t.calls)}` },
        { text: t.people ? people(t.people) : t.jobs ? 'Jobs only' : '' },
      ];
    }),
    ...when<Cell[]>(oddN, [{ text: 'One-offs', strong: true, small: 'No pattern yet' }, { text: odd.length === 1 ? kindWords(odd[0]!.kind, title(odd[0]!.app)) : 'Mixed' }, { text: count(oddN) }, { text: '' }]),
  ];
  const why = counts.all('dead').map((t) => ({ label: DEAD_WORDS[t.key as keyof typeof DEAD_WORDS] ?? 'Something else', n: t.n }));
  const blocks: Block[] = [
    {
      kind: 'stats',
      stats: [
        { label: 'Sprout got past it', value: count(past), says: 'It tried another way', ...(past ? { tone: 'ok' as const } : {}) },
        { label: 'People felt it', value: count(felt), says: 'The answer came up short', ...(felt ? { tone: 'bad' as const } : {}) },
        { label: 'Problems open', value: count(trouble.length), says: fresh ? `${fresh} ${fresh === 1 ? 'is' : 'are'} new` : trouble.length ? 'None is new' : 'Nothing keeps failing' },
        { label: 'Answers that died', value: count(dead), says: `of ${count(counts.answers())}` },
      ],
    },
    section('problems', 'Problems, worst first', rows.length ? [{ kind: 'table', head: [{ text: 'What broke' }, { text: 'Why' }, { text: 'Failed', n: true }, { text: 'People', n: true }], rows }] : none(`No tool call failed this ${word}.`)),
    section('why', 'Why calls fail', kinds.length ? kinds.map((k) => bar(FAIL_WORDS[k.kind] ?? FAIL_WORDS.other, k.n, kinds[0]!.n, count(k.n), 'bad')) : none(`Nothing to tell apart this ${word}.`)),
    ...when(why.length, section('dead', 'Why answers died', why.map((x) => bar(x.label, x.n, why[0]!.n, count(x.n), 'bad')))),
  ];
  return {
    title: 'Failures',
    says: '',
    facts: failed ? `${count(failed)} of ${count(all)} tool calls failed this ${word}. That is ${share(failed, all)}.${jobs ? ` ${jobs === failed ? 'All' : count(jobs)} of them ${jobs === 1 ? 'was' : 'were'} in background jobs.` : ''}` : calls.n ? `None of ${count(calls.n)} tool calls failed this ${word}.` : `Sprout called no tool this ${word}.`,
    acts: [periods('failures', word, [['week', 'Week'], ['month', 'Month']])],
    blocks,
  };
};

/** The fields calls sent, each by its name and the kind of its value, and how often the app named it. */
async function sentOf({ ctx, p }: At, it: Problem, from: Date): Promise<readonly { readonly name: string; readonly kind: string; readonly n: number; readonly bad: number }[]> {
  return ctx.dbRead.query<{ name: string; kind: string; n: number; bad: number }>(
    `select f->>'name' as name, mode() within group (order by f->>'kind') as kind, count(*)::int as n, count(*) filter (where (f->>'bad')::boolean)::int as bad
       from sprout_tool_fails t, jsonb_array_elements(t.fields) f where t.org_id = $1 and t.app = $2 and t.kind = $3 and t.act = any($4::text[]) and t.at >= $5 group by 1 order by count(*) filter (where (f->>'bad')::boolean) desc, count(*) desc, 1 limit 8`,
    [p.orgId, it.app, it.kind, it.acts, from],
  );
}

/** How many calls of an act failed in some days, of how many. */
const rate = (days: readonly { readonly calls: number; readonly fails: number }[]): string => {
  const calls = days.reduce((t, d) => t + d.calls, 0);
  return calls ? share(days.reduce((t, d) => t + d.fails, 0), calls) : '';
};

const CODE_WORDS: Readonly<Record<string, string>> = { '400': 'bad request', '401': 'not signed in', '403': 'not allowed', '404': 'not found', '408': 'too slow', '409': 'changed since', '422': 'could not read it', '429': 'too many at once', '500': 'the app broke', '502': 'the app was down', '503': 'the app was down', '504': 'too slow' };

/** The days one problem's chart draws. */
const CHART_DAYS = 14;

export async function problemPage(a: At, id: string): Promise<ConsolePage> {
  const { ctx, p } = a;
  const db = ctx.dbRead;
  const it = await problemOf(db, p.orgId, id);
  if (!it) throw notFound('that problem');
  const today = dayOf();
  const from = startOf(lastDays(7).from);
  const recent = it.beganAt < from ? from : it.beganAt;
  const [title, days, sent, codes, each, counts, felt, on, doors, given] = await Promise.all([
    appTitles(db, p.orgId),
    actDays(db, p.orgId, it, dayFrom(today, -60)),
    sentOf(a, it, recent),
    db.query<{ code: string | null; kind: FailKind; n: number }>('select code, kind, count(*)::int as n from sprout_tool_fails where org_id = $1 and app = $2 and kind = $3 and act = any($4::text[]) and at >= $5 group by code, kind order by count(*) desc limit 4', [p.orgId, it.app, it.kind, it.acts, recent]),
    db.query<{ act: string; n: number }>('select act, count(*)::int as n from sprout_tool_fails where org_id = $1 and app = $2 and kind = $3 and act = any($4::text[]) and at >= $5 group by act order by count(*) desc, act', [p.orgId, it.app, it.kind, it.acts, from]),
    countsIn(db, p.orgId, lastDays(7)),
    db.query<{ people: number; teams: number; ever: number; jobs: number }>(
      `select count(distinct f.user_id) filter (where f.at >= $5 and not f.job)::int as people, count(distinct m.team_id) filter (where f.at >= $5 and not f.job)::int as teams,
              count(distinct f.user_id) filter (where not f.job)::int as ever, count(distinct f.id) filter (where f.at >= $5 and f.job)::int as jobs
         from sprout_tool_fails f left join team_members m on m.user_id = f.user_id where f.org_id = $1 and f.app = $2 and f.kind = $3 and f.act = any($4::text[]) and f.at >= least($5, $6)`,
      [p.orgId, it.app, it.kind, it.acts, from, it.beganAt],
    ),
    switches(db, p.orgId),
    a.acts && it.state !== 'closed' ? doorsFor(db, p, it.app) : [],
    givenWith(db, p.orgId, it),
  ]);
  const app = title(it.app);
  const name = problemName(it, title);
  const span = daysIn(lastDays(CHART_DAYS));
  const by = new Map(days.map((d) => [d.day, d]));
  const began = dayOf(it.beganAt);
  const week = days.filter((d) => d.day >= lastDays(7).from);
  const [calls, fails] = [week.reduce((t, d) => t + d.calls, 0), week.reduce((t, d) => t + d.fails, 0)];
  const hit = felt[0] ?? { people: 0, teams: 0, ever: 0, jobs: 0 };
  const open = it.state !== 'closed';
  const called = new Map(counts.acts().map((t) => [t.key, t.n]));
  // People are told of the app where several of its calls fail: a list of calls says nothing to them.
  const toThem = it.acts.length > 1 ? app : name;
  const at = span.indexOf(began);
  const switched = on.find((s) => s.template === it.app);
  const own = switched !== undefined;
  const code = (c: (typeof codes)[number]): string => {
    const status = /^\d{3}/.exec(c.code ?? '')?.[0];
    const own = (c.code ?? '').replace(/^\d{3}\s?/, '');
    return [status, own || (status ? CODE_WORDS[status] : '')].filter(Boolean).join(', ') || FAIL_WORDS[c.kind];
  };
  const said = (n: string): Act => ({ kind: 'form', label: 'Write it', form: { says: `Sprout tells each of them in their own chat. You do not see who.`, method: 'POST', url: `${API}/notes`, base: { to: `problem:${it.id}` }, fields: [{ kind: 'text', id: 'text', label: 'What to tell them', rows: 3, max: 600, needed: true, value: n }], save: 'Send it', done: 'Sprout told each of them.' } });
  const fixes: Part[] = [
    ...when(open && given, row(`Go back to ${app} tools version ${it.before}`, 'Everyone gets it in their next chat. You can undo this.', { kind: 'call', label: 'Go back', main: true, method: 'POST', url: `${API}/problems/${it.id}/back`, confirm: `Go back to version ${it.before} of ${app} tools for everyone?`, done: `Everyone gets version ${it.before} in their next chat.` })),
    ...when(hit.ever, row(hit.ever < FEW ? 'Tell the people it hit' : `Tell the ${count(hit.ever)} people`, 'Sprout tells each one in their own chat. You do not see who.', said(open ? `${toThem} has been failing. We know, and it is being fixed. You did nothing wrong.` : `${toThem} failed for you lately. It works again.`))),
    ...when(open && doors.length, row(`Send it to the owner of ${app}${it.app === HUB_APP || it.app === WEB_APP ? '' : ' tools'}`, 'Files one item with these numbers on it.', { kind: 'form', label: 'Send', form: { method: 'POST', url: `${API}/problems/${it.id}/owner`, fields: [{ kind: 'choice', id: 'kind', label: 'Whose list of requests', value: doors[0]?.kind ?? '', options: doors.map((d) => [d.kind, d.name] as const) }], save: 'Send it' } })),
    ...when(open && own && switched.on, row(`Turn ${app} off for now`, 'Sprout says so when someone asks for it.', { kind: 'call', label: 'Turn off', method: 'POST', url: `${API}/problems/${it.id}/off`, confirm: `Turn ${app} off for everyone? Sprout reaches nothing in it until you turn it on again.`, done: `${app} is off.` })),
    ...when(open, row(it.state === 'fixing' ? 'Someone is on it' : 'Say that someone is on it', it.state === 'fixing' ? 'It closes by itself when calls work again.' : 'It leaves what needs you, and closes by itself when calls work again.', { kind: 'call', label: it.state === 'fixing' ? 'Nobody is' : 'Being fixed', quiet: true, method: 'POST', url: `${API}/problems/${it.id}/state`, body: { state: it.state === 'fixing' ? 'open' : 'fixing' } })),
  ];
  const before = days.filter((d) => d.day < began);
  const after = days.filter((d) => d.day >= began);
  const blocks: Block[] = [
    section('days', `Share of calls that failed, by day`, [
      {
        kind: 'days',
        says: `Share of ${it.acts.length > 1 ? `those ${app}` : name} calls that failed each day`,
        days: span.map((day) => {
          const d = by.get(day);
          const pct = d?.calls ? (d.fails / d.calls) * 100 : 0;
          return { label: calendarDay(day, day), value: pct, says: d?.calls ? `${share(d.fails, d.calls)}, ${count(d.fails)} of ${count(d.calls)}` : 'Nobody called it', ...(d && d.fails > 0 && day >= began ? { bad: true as const } : {}) };
        }),
        ...(at >= 0 ? { mark: { at, says: withVersion(it, title) ? `${withVersion(it, title)} went live` : 'It began' } } : {}),
      },
    ]),
    ...when(
      it.acts.length > 1 && each.length,
      section('calls', 'Which calls', each.map((x) => bar(sentenceOf(actWords(x.act)), x.n, each[0]!.n, `${count(x.n)} of ${count(Math.max(called.get(`${it.app}/${x.act}`) ?? 0, x.n))}`, 'bad')), { says: 'They fail the same way, so they are one problem.' }),
    ),
    {
      kind: 'pair',
      parts: [
        section('sent', 'What Sprout sent', sent.length ? [...sent].sort((x, y) => x.name.localeCompare(y.name)).map((f) => row(f.name, f.bad ? `${f.kind.charAt(0).toUpperCase()}${f.kind.slice(1)} ${app} does not read.` : `${f.kind.charAt(0).toUpperCase()}${f.kind.slice(1)}. Fine.`, f.bad ? pill('refused', 'bad') : pill('ok', 'ok'))) : none('It sent no fields.'), { says: 'The names and kinds of the fields. Never the values.' }),
        section('answered', `What ${app} answered`, [
          ...codes.map((c) => row(code(c), `${count(c.n)} ${c.n === 1 ? 'time' : 'times'}. ${c.code ? `${app}'s own code for it.` : 'It gave no code.'}`)),
          ...(it.version !== null && it.before !== null ? [row(`Version ${it.before}`, rate(before) ? `Failed ${rate(before)} of the time.` : 'Nobody called it.'), row(`Version ${it.version}`, rate(after) ? `Fails ${rate(after)} of the time.` : 'Not counted yet.')] : [row(`Before ${dayWords(began)}`, rate(before) ? `Failed ${rate(before)} of the time.` : 'Nobody called it.'), row('Since then', rate(after) ? `Fails ${rate(after)} of the time.` : 'Not counted yet.')]),
        ]),
      ],
    },
    ...when(fixes.length, section('fix', open ? 'Fix it' : 'What is left', fixes)),
    { kind: 'back', label: 'Back to failures', href: sproutHref('failures') },
  ];
  return {
    title: open ? `${name} ${verb(it, 'fails', 'fail')} ${howOften(fails, calls)}` : `${name} ${verb(it, 'works', 'work')} again`,
    says: '',
    facts: open ? `${count(fails)} of ${count(calls)} calls this week${hit.jobs && !hit.people ? ', all in background jobs' : ''}. ${hit.people ? `${people(hit.people)} people${hit.teams > 1 && hit.people >= FEW ? ` in ${hit.teams} teams` : ''}${hit.jobs ? ', and background jobs' : ''}.` : ''}`.trim() : `It broke on ${dayWords(began)} and closed ${it.closedAt ? `on ${dayWords(dayOf(it.closedAt))}` : ''}.`,
    acts: [it.state === 'closed' ? pill('Fixed', 'ok') : it.state === 'fixing' ? pill('Being fixed', 'warn') : pill(Date.now() - it.beganAt.getTime() < 14 * 86_400_000 ? 'New' : 'Open', 'bad')],
    blocks,
  };
}
