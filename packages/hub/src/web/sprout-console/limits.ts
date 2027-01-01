/** What Sprout may spend, for a person, an answer, and the organization, and what happens when a limit is near. */
import { dayOf, monthKey, monthStart } from '../../day.ts';
import { hubPolicy, turnCapsOf } from '../../hub-settings.ts';
import { orgLimits, personLimits, WARN_AT } from '../../revise/limits.ts';
import { spentSince } from '../../revise/usage.ts';
import { row, section, when, type Act, type Block, type Field, type Part } from './blocks.ts';
import { count, countsIn, dollars, FEW, lastDays } from './facts.ts';
import { API, roster, SETTINGS, toggle, type Page } from './page-kit.ts';

/** Dollars as a person writes a limit: $10, $2.50. */
const limit = (n: number | null): string => (n === null ? 'No limit' : Number.isInteger(n) ? `$${n.toLocaleString('en-US')}` : `$${n.toFixed(2)}`);

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** An answer to somebody who pressed Ask for more: a limit of their own, or no for now. */
export const askActs = (ask: string, name: string, words = { raise: 'Raise', no: 'Not now' }): readonly Act[] => [
  {
    kind: 'form',
    label: words.raise,
    main: true,
    form: { says: 'Their own limit, in place of the one everyone has. Left empty, that part stays as it is for everyone.', method: 'PUT', url: `${API}/asks/${ask}`, base: { give: true }, fields: [{ kind: 'number', id: 'daily', label: 'A day', unit: 'dollars', min: 0, none: true }, { kind: 'number', id: 'monthly', label: 'A month', unit: 'dollars', min: 0, none: true }], save: 'Raise it' },
  },
  { kind: 'call', label: words.no, method: 'PUT', url: `${API}/asks/${ask}`, body: { give: false }, confirm: `Tell ${name} no for now?` },
];

export const limitsPage: Page = async (a) => {
  const { ctx, p, s } = a;
  const db = ctx.dbRead;
  const now = new Date();
  const month = `${monthKey(now)}-01`;
  const [limits, spent, policy, week, most, asks, own, people] = await Promise.all([
    orgLimits(db, ctx.config, p.orgId),
    spentSince(db, p.orgId, undefined, monthStart(now)),
    hubPolicy({ db, config: ctx.config }, p.orgId),
    countsIn(db, p.orgId, lastDays(7)),
    // The most any one person reached, and never whose it was.
    db.query<{ day: number | null; month: number | null; people: number }>('select max(d.day)::float8 as day, max(d.month)::float8 as month, count(*)::int as people from (select max(usd) as day, sum(usd) as month from sprout_person_days where org_id = $1 and day >= $2::date group by user_id) d', [p.orgId, month]).then((r) => r[0]!),
    db.query<{ id: string; name: string; at: Date }>("select a.id, coalesce(u.display_name, u.email, u.subject) as name, a.at from sprout_limit_asks a join users u on u.id = a.user_id where a.org_id = $1 and a.state = 'open' order by a.at", [p.orgId]),
    personLimits(db, p.orgId),
    roster(a, 'person'),
  ]);
  const caps = turnCapsOf(policy);
  const day = Number(dayOf(now).slice(8));
  const length = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  const pace = (spent / day) * length;
  const org = limits.orgMonthlyUsd;
  const used = org ? (spent / org) * 100 : 0;
  const cut = week.n('limit', 'steps') + week.n('limit', 'cost');
  const box = (id: string, label: string, value: number | null, o: { readonly none?: true; readonly step?: number; readonly unit?: string; readonly max?: number } = {}): Act => ({
    kind: 'value',
    label,
    text: o.unit ? `${count(value ?? 0)} ${o.unit}` : limit(value),
    ...(a.acts ? { form: { method: 'PATCH', url: SETTINGS, into: 'set', fields: [{ kind: 'number', id, label, min: o.unit ? 1 : 0, step: o.step ?? 1, unit: o.unit ?? 'dollars', ...(o.max ? { max: o.max } : {}), ...(value === null ? {} : { value }), ...(o.none ? { none: true as const } : {}) }], save: 'Save' } } : {}),
  });
  const anyone = (n: number | null): string => (most.people >= FEW && n !== null ? `Most anyone used: ${dollars(n)}` : 'Too few people used it to say the most');
  const orgBox = box('limits.org_monthly_usd', 'The organization, a month', org, { none: true, step: 50 });
  const month1: Part[] = org
    ? [{ kind: 'meter', parts: [{ pct: Math.min(100, used), name: 'Spent', fill: used >= WARN_AT * 100 ? 'warn' : 'yours' }], says: `${dollars(spent)} of ${limit(org)}. At this pace you end near ${dollars(pace)}.` }]
    : [{ kind: 'words', text: `${dollars(spent)}, with no limit set. At this pace you end near ${dollars(pace)}.` }];
  const everyone = (n: number | null, span: string): string => `${n === null ? 'no limit' : limit(n)} a ${span}, as everyone`;
  const theirs = (n: number | null | undefined, all: number | null, span: string): string => (n == null ? everyone(all, span) : `${limit(n)} a ${span}`);
  const asAll = (n: number | null): string => `${limit(n)}, as everyone`;
  const boxes = (day?: number | null, month?: number | null): readonly Field[] => [
    { kind: 'number', id: 'daily', label: 'A day', unit: 'dollars', min: 1, none: true, hint: asAll(limits.dailyUsd), ...(day == null ? {} : { value: day }) },
    { kind: 'number', id: 'monthly', label: 'A month', unit: 'dollars', min: 1, none: true, hint: asAll(limits.monthlyUsd), ...(month == null ? {} : { value: month }) },
  ];
  const OWN = `${API}/limits/people`;
  const held = own.filter((o) => o.dailyUsd != null || o.monthlyUsd != null);
  const persons = held.map((o) =>
    row(o.name, `${cap(theirs(o.dailyUsd, limits.dailyUsd, 'day'))}. ${cap(theirs(o.monthlyUsd, limits.monthlyUsd, 'month'))}.`, ...when<Act>(a.acts, {
      kind: 'form',
      label: 'Change',
      form: { method: 'PUT', url: OWN, base: { who: o.userId }, fields: boxes(o.dailyUsd, o.monthlyUsd), save: 'Save', remove: { label: "Use everyone's", method: 'DELETE', url: `${OWN}/${o.userId}` } },
    })),
  );
  const blocks: Block[] = [
    ...when(
      asks.length,
      section('asks', 'They ask for more', asks.map((x) => row(x.name, 'Reached a limit, and pressed Ask for more.', ...when<Act>(a.acts, ...askActs(x.id, x.name))))),
    ),
    section('month', 'This month', month1),
    section('person', 'For each person', [row('A day', anyone(most.day), box('limits.daily_usd', 'Each person, a day', limits.dailyUsd, { none: true })), row('A month', anyone(most.month), box('limits.monthly_usd', 'Each person, a month', limits.monthlyUsd, { none: true, step: 5 }))], { says: 'Counts Sprout chats on any computer, and small helpers like Explain. Builders count on their space.' }),
    section('own', 'People with their own limit', persons.length ? persons : [{ kind: 'words', text: 'Nobody. Everyone has the limit above.', quiet: true }], {
      acts: when<Act>(a.acts, { kind: 'form', label: 'Add a person', form: { method: 'PUT', url: OWN, fields: [{ kind: 'person', id: 'who', label: 'Person', hint: 'Find a person' }, ...boxes()], save: 'Save' } }),
    }),
    section('answer', 'How much one stretch may take', [
      row('A Sprout answer', cut ? `${count(cut)} ${cut === 1 ? 'was' : 'were'} cut short this week` : 'None was cut short this week', box('turns.turn_usd', 'A Sprout answer', caps.turn_usd), box('turns.turn_steps', 'Steps in a Sprout answer', caps.turn_steps, { unit: 'steps', max: 200 })),
      row('A Sprout answer, up to', 'It gets this when it is still getting somewhere', box('turns.big_job_usd', 'A Sprout answer, up to', caps.big_job_usd), box('turns.big_job_steps', 'Steps in a long answer, and for a builder', caps.big_job_steps, { unit: 'steps', max: 2000 })),
      row('A builder', 'An agent at work on an item. One cut short goes on by itself.', box('turns.builder_usd', 'A builder', caps.builder_usd)),
    ], { says: 'Each stops at its dollars or its steps, whichever comes first. An answer says so to its person, and a builder starts again. A step is one thing it does, such as opening a file.' }),
    section('org', 'For the organization', [row('A month', 'Only a Platform admin changes this', a.platform ? orgBox : { kind: 'value', label: 'The organization, a month', text: limit(org) })]),
    section('edge', 'At a limit', [
      row('Tell the person when it resets', undefined, toggle('Tell the person when it resets', 'at_limit.say_reset', s.atLimit.say_reset, { fixed: !a.acts })),
      row('Let them ask you for more', 'It lands in the Inbox, in the Admin lane.', toggle('Let them ask you for more', 'at_limit.may_ask', s.atLimit.may_ask, { fixed: !a.acts })),
      row('Tell admins at 80%', undefined, toggle('Tell admins at 80%', 'tell_admins.budget', s.tellAdmins.budget, { fixed: !a.acts })),
    ]),
  ];
  return { title: 'Limits for everyone', says: 'What Sprout may spend, and what happens at the edge.', acts: [], blocks, ...people };
};
