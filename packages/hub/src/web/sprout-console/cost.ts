/** What Sprout costs, what a bought seat would, and what it made; money by group alone, since what one person spends is not here. */
import { dayOf, monthKey, monthStart } from '../../day.ts';
import type { SeatSettings } from '../../sprout/settings.ts';
import { bar, link, row, section, type Act, type Block, type Field, type Part } from './blocks.ts';
import { count, countsIn, dollars, FEW, peopleUse, share, type PersonUse } from './facts.ts';
import { SETTINGS, type At, type Page } from './page-kit.ts';

interface Spent {
  readonly name: string;
  readonly usd: number;
}

/** What each group of people cost this month: by team, or by wave where no team is big enough to show. */
async function byGroup({ ctx, p, s }: At, folk: readonly PersonUse[]): Promise<{ readonly title: string; readonly rows: readonly Spent[] }> {
  const teams = await ctx.dbRead.query<{ id: string; name: string }>('select id, name from teams where org_id = $1 order by name', [p.orgId]);
  const sized = (groups: readonly { readonly name: string; readonly who: readonly PersonUse[] }[]): Spent[] =>
    groups.filter((g) => g.who.length >= FEW).map((g) => ({ name: g.name, usd: g.who.reduce((t, u) => t + u.usd, 0) })).filter((g) => g.usd > 0).sort((a, b) => b.usd - a.usd).slice(0, 10);
  const rows = sized(teams.map((t) => ({ name: t.name, who: folk.filter((u) => u.teams.includes(t.id)) })));
  if (rows.length) return { title: 'By team', rows };
  return { title: 'By wave', rows: sized([...s.waves.map((w) => ({ name: w.name, who: folk.filter((u) => u.wave === w.name) })), { name: s.waves.length ? 'Everyone else' : 'Everyone', who: folk.filter((u) => !u.wave) }]) };
}

/** A model by the name people know it: claude-opus-5 is Opus. */
export function modelWord(model: string): string {
  const word = /(opus|sonnet|haiku|fable)/i.exec(model)?.[1] ?? model;
  return word.charAt(0).toUpperCase() + word.slice(1);
}

const seatBox = (label: string, text: string, seat: SeatSettings | undefined, fields: readonly Field[]): Act => ({ kind: 'value', label, text, form: { says: 'The hub cannot see what you bought, so an admin writes it here.', method: 'PATCH', url: SETTINGS, into: 'seat', base: { ...seat }, fields, save: 'Save' } });

const bars = (rows: readonly Spent[], empty: string): Part[] => (rows.length ? rows.map((r) => bar(r.name, r.usd, rows[0]!.usd, dollars(r.usd))) : [{ kind: 'words', text: empty, quiet: true }]);

export const costPage: Page = async (a) => {
  const { ctx, p, s } = a;
  const db = ctx.dbRead;
  const today = dayOf();
  const [folk, counts] = await Promise.all([peopleUse(db, p.orgId, s, today), countsIn(db, p.orgId, { from: dayOf(monthStart()), to: today })]);
  const users = folk.filter((u) => u.last !== null && u.last >= `${monthKey(new Date())}-01`);
  const total = counts.total('turn');
  const answers = counts.answers();
  const lost = counts.total('dead');
  const read = counts.total('tokens', 'read');
  const tokens = read + counts.total('tokens', 'fresh');
  const seat = s.seat;
  const each = users.length ? total / users.length : 0;
  const groups = await byGroup(a, folk);
  const models = new Map<string, number>();
  for (const m of counts.all('model')) models.set(modelWord(m.key), (models.get(modelWord(m.key)) ?? 0) + m.total);
  const byModel = [...models].map(([name, usd]) => ({ name, usd })).filter((m) => m.usd > 0).sort((x, y) => y.usd - x.usd);
  const made = [{ label: 'Messages drafted', n: counts.n('did', 'drafted') }, { label: 'Pages and decks', n: counts.n('did', 'wrote') }, { label: 'Work items changed', n: counts.n('did', 'changed') }];
  const most = Math.max(0, ...made.map((m) => m.n));
  const tried = folk.filter((u) => u.has && u.first).length;
  const has = folk.filter((u) => u.has).length;
  const held = seat?.bought === undefined ? undefined : Math.max(0, seat.bought - (seat.not_renewed ?? 0));
  const blocks: Block[] = [
    {
      kind: 'stats',
      stats: [
        { label: 'Each person', value: dollars(each), says: seat?.usd_month ? `A bought seat is $${seat.usd_month}` : 'Of those who used it', ...(seat?.usd_month && users.length ? { tone: each <= seat.usd_month ? ('ok' as const) : ('bad' as const) } : {}) },
        { label: 'Each answer', value: dollars(answers ? total / answers : 0), says: `${count(answers)} this month` },
        { label: 'Lost to dead answers', value: dollars(lost), says: `${share(lost, total)} of the month` },
        { label: 'Read from memory', value: share(read, tokens), says: 'At a tenth of the price', ...(tokens ? { tone: read / tokens >= 0.8 ? ('ok' as const) : ('bad' as const) } : {}) },
      ],
    },
    { kind: 'pair', parts: [section('teams', groups.title, bars(groups.rows, `No group of ${FEW} people used it yet, and a smaller one would point at somebody.`)), section('models', 'By model', bars(byModel, 'No answer yet this month.'))] },
    section('seats', 'Seats you can let go', [
      row(
        `${count(tried)} of ${count(has)} have tried Sprout`,
        held === undefined ? 'Write how many seats of the bought assistant you hold, and this says what they still cost.' : `You still pay for ${count(held)} ${held === 1 ? 'seat' : 'seats'} of ${seat?.name ?? 'the bought assistant'}${seat?.usd_month ? `, ${dollars(held * seat.usd_month)} a month` : ''}.`,
        seatBox('Seats you bought', held === undefined ? 'Not written' : `${count(held)} seats`, seat, [
          { kind: 'number', id: 'bought', label: 'Seats you bought', min: 0, step: 1, ...(seat?.bought === undefined ? {} : { value: seat.bought }) },
          { kind: 'number', id: 'not_renewed', label: 'Seats you let go since', min: 0, step: 1, value: seat?.not_renewed ?? 0 },
        ]),
      ),
      row(
        'What a bought seat costs',
        'An admin typed in the price and the count.',
        seatBox('What a bought seat costs', seat?.usd_month ? `$${seat.usd_month}` : 'Not written', seat, [
          { kind: 'text', id: 'name', label: 'The assistant you bought', max: 100, ...(seat?.name ? { value: seat.name } : {}) },
          { kind: 'number', id: 'usd_month', label: 'One seat a month', unit: '$', min: 1, step: 0.01, ...(seat?.usd_month === undefined ? {} : { value: seat.usd_month }) },
        ]),
      ),
    ]),
    section('made', 'What it made this month', most ? made.map((m) => bar(m.label, m.n, most, count(m.n))) : [{ kind: 'words', text: 'Nothing yet this month.', quiet: true }]),
    { kind: 'note', text: 'There is no "hours saved" here. Nobody can count that, so any number would be a guess.' },
  ];
  return { title: 'Cost and value', says: users.length ? `${dollars(total)} this month for ${count(users.length)} ${users.length === 1 ? 'person' : 'people'}.` : 'Nobody used it yet this month.', acts: [link('Open Money', '/admin/money')], blocks };
};
