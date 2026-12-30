/** What Sprout costs, what a bought seat would, and what it made; money by group alone, since what one person spends is not here. */
import { dayOf, monthKey, monthStart, timeZone } from '../../day.ts';
import { ACTED_DAYS, remindedIn, type Reminded } from '../../sprout/old-items.ts';
import type { SeatSettings } from '../../sprout/settings.ts';
import { bar, link, row, section, type Act, type Block, type Field, type Part } from './blocks.ts';
import { costEach, count, countsIn, dollars, FEW, peopleUse, share, usedIn, type PersonUse } from './facts.ts';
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

/** The month's daily chief of staff beside every other chat (VAN-5032); a side of too few people hides both, since the month's total would give it away. */
async function chiefBeside({ ctx, p }: At, old: Reminded): Promise<Block> {
  const rows = await ctx.dbRead.query<{ chief: boolean; people: number; answers: number; usd: number }>(
    'select chief, count(distinct user_id)::int as people, count(*)::int as answers, sum(cost_usd)::float8 as usd from sprout_turns where org_id = $1 and created_at >= $2 group by chief order by chief desc',
    [p.orgId, monthStart()],
  );
  const most = Math.max(0.01, ...rows.map((r) => r.usd));
  const parts: Part[] = !rows.length
    ? [{ kind: 'words', text: 'No answer yet this month.', quiet: true }]
    : rows.some((r) => r.people < FEW)
      ? [{ kind: 'words', text: `Fewer than ${FEW} people used one of the two this month, so its cost would point at somebody.`, quiet: true }]
      : rows.map((r) => bar(r.chief ? 'The daily chief' : 'Every other chat', r.usd, most, dollars(r.usd)));
  const shown = parts[0]?.kind === 'bar' && rows.length === 2;
  const items = (n: number): string => `${count(n)} old ${n === 1 ? 'item' : 'items'}`;
  return section('chief', 'The daily chief of staff, beside every other chat', parts, { says: `${shown ? `The chief gave ${count(rows[0]!.answers)} of the ${count(rows[0]!.answers + rows[1]!.answers)} answers. ` : ''}${old.mentioned ? `The chief brought ${items(old.mentioned)} back up this month, and people acted on ${count(old.acted)} within ${ACTED_DAYS} days.` : 'The chief brought no old item back up this month.'}` });
}

const seatBox = (label: string, text: string, seat: SeatSettings | undefined, fields: readonly Field[]): Act => ({ kind: 'value', label, text, form: { says: 'The hub cannot see what you bought, so an admin writes it here.', method: 'PATCH', url: SETTINGS, into: 'seat', base: { ...seat }, fields, save: 'Save' } });

const bars = (rows: readonly Spent[], empty: string): Part[] => (rows.length ? rows.map((r) => bar(r.name, r.usd, rows[0]!.usd, dollars(r.usd))) : [{ kind: 'words', text: empty, quiet: true }]);

export const costPage: Page = async (a) => {
  const { ctx, p, s } = a;
  const db = ctx.dbRead;
  const today = dayOf();
  const soFar = { from: dayOf(monthStart()), to: today };
  const [folk, counts, used] = await Promise.all([peopleUse(db, p.orgId, s, today), countsIn(db, p.orgId, soFar), usedIn(db, p.orgId, [soFar])]);
  const each = costEach(counts, used[0]!);
  const total = counts.total('turn');
  const answers = counts.answers();
  const lost = counts.total('dead');
  const read = counts.total('tokens', 'read');
  const tokens = read + counts.total('tokens', 'fresh');
  const seat = s.seat;
  const [groups, chief] = await Promise.all([byGroup(a, folk), remindedIn(db, p.orgId, monthKey(new Date()), timeZone()).then((old) => chiefBeside(a, old))]);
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
        { label: 'Each person', value: dollars(each.usd ?? 0), says: seat?.usd_month ? `A bought seat is $${seat.usd_month}` : 'Of those who used it', ...(seat?.usd_month && each.usd !== undefined ? { tone: each.usd <= seat.usd_month ? ('ok' as const) : ('bad' as const) } : {}) },
        { label: 'Each answer', value: dollars(answers ? total / answers : 0), says: `${count(answers)} this month` },
        { label: 'Lost to dead answers', value: dollars(lost), says: `${share(lost, total)} of the month` },
        { label: 'Read from memory', value: share(read, tokens), says: 'At a tenth of the price', ...(tokens ? { tone: read / tokens >= 0.8 ? ('ok' as const) : ('bad' as const) } : {}) },
      ],
    },
    { kind: 'pair', parts: [section('teams', groups.title, bars(groups.rows, `No group of ${FEW} people used it yet, and a smaller one would point at somebody.`)), section('models', 'By model', bars(byModel, 'No answer yet this month.'))] },
    chief,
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
  return { title: 'Cost and value', says: each.people ? `${dollars(total)} this month for ${count(each.people)} ${each.people === 1 ? 'person' : 'people'}.` : 'Nobody used it yet this month.', acts: [link('Download the month', '/api/v1/admin/sprout-use.csv'), link('Open Money', '/admin/money')], blocks };
};
