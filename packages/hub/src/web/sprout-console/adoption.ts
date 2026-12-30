/** Who has Sprout, who uses it, and who stopped, always as groups: no page names who used it how much. */
import { calendarDay, dayOf } from '../../day.ts';
import { begun } from '../../sprout/rollout.ts';
import { bar, row, section, when, type Block, type Part } from './blocks.ts';
import { count, countsIn, dayFrom, FEW, FROM_WORDS, lastDays, people, peopleUse, share, usedIn, type PersonUse, type Span } from './facts.ts';
import { API, periods, type At, type Page } from './page-kit.ts';

const PERIODS = { week: { word: 'week', days: 7, bars: 8 }, month: { word: 'month', days: 30, bars: 6 }, quarter: { word: 'quarter', days: 91, bars: 4 } } as const;
export type Period = keyof typeof PERIODS;
export const periodOf = (p: string): Period => (p in PERIODS ? (p as Period) : 'week');

/** Waves the bars tell apart; the rest stand together. */
const WAVES = 3;
const REST = 'Everyone else';

const DID: readonly (readonly [string, string])[] = [['found', 'Found something'], ['drafted', 'Drafted a message'], ['looked', 'Looked up a number'], ['wrote', 'Wrote a page or deck'], ['changed', 'Changed tracked work'], ['ran', 'Ran a job']];

/** How long after a first day somebody must still be asking to have kept it. */
const KEPT_DAYS = 30;

/** Two weeks without it, after using it, is quiet. */
export const QUIET_DAYS = 14;
export const quietOnes = (folk: readonly PersonUse[], today = dayOf()): readonly PersonUse[] => folk.filter((u) => u.has && u.signed && u.last !== null && u.last < dayFrom(today, -QUIET_DAYS + 1));

/** Each group of people big enough to show, and how many of it used Sprout. */
async function byGroup({ ctx, p, s }: At, folk: readonly PersonUse[], used: ReadonlySet<string>): Promise<{ readonly title: string; readonly rows: readonly { readonly name: string; readonly n: number; readonly of: number }[] }> {
  const teams = await ctx.dbRead.query<{ id: string; name: string }>('select id, name from teams where org_id = $1 order by name', [p.orgId]);
  const has = folk.filter((u) => u.has);
  const sized = (groups: readonly { readonly name: string; readonly who: readonly PersonUse[] }[]) =>
    groups.filter((g) => g.who.length >= FEW).map((g) => ({ name: g.name, n: g.who.filter((u) => used.has(u.id)).length, of: g.who.length })).sort((a, b) => b.n / b.of - a.n / a.of || b.of - a.of).slice(0, 12);
  const rows = sized(teams.map((t) => ({ name: t.name, who: has.filter((u) => u.teams.includes(t.id)) })));
  if (rows.length) return { title: 'By team', rows };
  return { title: 'By wave', rows: sized([...s.waves.map((w) => ({ name: w.name, who: has.filter((u) => u.wave === w.name) })), { name: s.waves.length ? REST : 'Everyone', who: has.filter((u) => !u.wave) }]) };
}

export const adoptionPage: Page = async (a) => {
  const { ctx, p, s } = a;
  const db = ctx.dbRead;
  const today = dayOf();
  const { word, days, bars } = PERIODS[periodOf(a.period)];
  const spans: Span[] = Array.from({ length: bars }, (_, i) => lastDays(days, bars - 1 - i, today));
  const [folk, used, counts] = await Promise.all([peopleUse(db, p.orgId, s, today), usedIn(db, p.orgId, spans), countsIn(db, p.orgId, spans.at(-1)!)]);
  const has = folk.filter((u) => u.has);
  const waveOf = new Map(has.map((u) => [u.id, u.wave]));
  const live = s.waves.filter((w) => begun(w.starts, today));
  const shown = live.slice(0, WAVES).map((w) => w.name);
  const rest = folk.some((u) => u.has && !shown.includes(u.wave));
  const names = [...shown, ...(rest || !shown.length ? [shown.length ? REST : 'Everyone'] : [])];
  const size = (i: number): number => (i < shown.length ? has.filter((u) => u.wave === shown[i]).length : has.filter((u) => !shown.includes(u.wave)).length);
  const last = used.at(-1)!;
  const mine = has.filter((u) => last.has(u.id));
  const quiet = quietOnes(folk, today);
  const group = await byGroup(a, folk, last);
  const asked = FROM_WORDS.map(([key, label]) => ({ label, n: counts.n('from', key) }));
  const from = asked.reduce((t, x) => t + x.n, 0);
  const did = DID.map(([key, label]) => ({ label, n: counts.n('did', key) }));
  const most = Math.max(0, ...did.map((d) => d.n));
  // The two of Sprout's measures no other page holds (VAN-5032).
  const old = folk.filter((u) => u.first && u.first <= dayFrom(today, -KEPT_DAYS));
  const kept = old.length < FEW ? undefined : `${share(old.filter((u) => u.last! >= dayFrom(u.first!, KEPT_DAYS)).length, old.length)} of the people who started over ${KEPT_DAYS} days ago still used it ${KEPT_DAYS} days on.`;
  const turns = counts.n('turn');
  const none = (text: string): Part[] => [{ kind: 'words', text, quiet: true }];
  const blocks: Block[] = [
    section('used', `Used it each ${word}`, [
      {
        kind: 'stack',
        says: `Of the people who have Sprout now, who used it each ${word}, by wave`,
        names: names.map((n, i) => `${n}, ${count(size(i))} people`),
        bars: spans.map((span, i) => {
          const by = names.map(() => 0);
          for (const id of used[i]!) {
            const wave = waveOf.get(id);
            if (wave !== undefined) by[shown.includes(wave) ? shown.indexOf(wave) : names.length - 1]!++;
          }
          return { label: calendarDay(span.to, span.to), values: by };
        }),
      },
    ]),
    section('funnel', 'From invited to a habit', [
      ...(has.length
        ? [
            bar('Invited', has.length, has.length, count(has.length)),
            bar('Signed in', has.filter((u) => u.signed).length, has.length, count(has.filter((u) => u.signed).length)),
            bar('Asked something', has.filter((u) => u.first).length, has.length, count(has.filter((u) => u.first).length)),
            bar(`Used it this ${word}`, mine.length, has.length, count(mine.length)),
            bar('3 days a week or more', has.filter((u) => u.days >= 3).length, has.length, count(has.filter((u) => u.days >= 3).length)),
          ]
        : none('Nobody has Sprout yet. The first wave starts at People and rollout.')),
    ], kept ? { says: kept } : {}),
    {
      kind: 'pair',
      parts: [
        section('teams', `${group.title}, this ${word}`, group.rows.length ? group.rows.map((g) => bar(g.name, g.n, g.of, `${count(g.n)} of ${count(g.of)}`)) : none(`No team has ${FEW} people yet, and a smaller one would point at somebody.`)),
        section('where', 'Where they ask', from ? asked.map((x) => bar(x.label, x.n, Math.max(...asked.map((y) => y.n)), share(x.n, from))) : none(`Nobody asked anything this ${word}.`)),
      ],
    },
    section('did', `What it did for them this ${word}`, most ? did.map((d) => bar(d.label, d.n, most, count(d.n))) : none(`It did nothing yet this ${word}.`), { says: `Counted from the tools it used and the things it made. Nobody read the words.${turns ? ` ${share(counts.n('outside'), turns)} of answers used an app outside Vantage.` : ''}` }),
    ...when(
      quiet.length,
      section('quiet', `${people(quiet.length)} people went quiet`, [
        row(
          'They used it, then not for two weeks',
          `A team under ${FEW} people is never shown alone.`,
          ...when(a.acts, { kind: 'form' as const, label: 'Send them a tip', form: { says: 'It lands in each one’s own chat. You do not see who.', method: 'POST' as const, url: `${API}/notes`, base: { to: 'quiet' }, fields: [{ kind: 'text' as const, id: 'text', label: 'Your tip', rows: 3, max: 600, needed: true as const, value: 'Sprout can now find a file, draft a reply, or look up a number for you. Ask it for one thing you would do yourself today.' }], save: 'Send it', done: 'Sent to each of them.' } }),
        ),
      ]),
    ),
  ];
  return { title: 'Adoption', says: 'Who has it, who uses it, and who stopped.', acts: [periods('adoption', periodOf(a.period), [['week', 'Week'], ['month', 'Month'], ['quarter', 'Quarter']])], blocks };
};
