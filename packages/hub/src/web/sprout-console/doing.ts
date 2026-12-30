/** What Sprout did for people, what an answer costs, and its daily chief of staff beside every other chat: always as groups, since no page names who used it how much. */
import { monthStart } from '../../day.ts';
import { ACTED_DAYS, type Reminded } from '../../sprout/old-items.ts';
import { bar, section, type Block, type Part } from './blocks.ts';
import { costEach, count, type Counts, dayFrom, dollars, FEW, FROM_WORDS, share, type PersonUse } from './facts.ts';
import type { At } from './page-kit.ts';

const DID: readonly (readonly [string, string])[] = [['found', 'Found something'], ['drafted', 'Drafted a message'], ['looked', 'Looked up a number'], ['wrote', 'Wrote a page or deck'], ['changed', 'Changed tracked work'], ['ran', 'Ran a job']];

/** How long after a first day somebody must still be asking to have kept it. */
const KEPT_DAYS = 30;
const none = (text: string): Part[] => [{ kind: 'words', text, quiet: true }];

/** Of the people who started long enough ago, how many kept it (VAN-5032); nothing while they are few enough to point at somebody. */
export function keptLine(folk: readonly PersonUse[], today: string): string | undefined {
  const old = folk.filter((u) => u.first && u.first <= dayFrom(today, -KEPT_DAYS));
  return old.length < FEW ? undefined : `${share(old.filter((u) => u.last! >= dayFrom(u.first!, KEPT_DAYS)).length, old.length)} of the people who started over ${KEPT_DAYS} days ago still used it ${KEPT_DAYS} days on.`;
}

/** What it did for them, and where they asked. */
export function didBlock(counts: Counts, word: string): Block {
  const did = DID.map(([key, label]) => ({ label, n: counts.n('did', key) }));
  const most = Math.max(0, ...did.map((d) => d.n));
  const asked = FROM_WORDS.map(([key, label]) => ({ label, n: counts.n('from', key) }));
  const from = asked.reduce((t, x) => t + x.n, 0);
  const turns = counts.n('turn');
  return {
    kind: 'pair',
    parts: [
      section('did', `What it did for them this ${word}`, most ? did.map((d) => bar(d.label, d.n, most, count(d.n))) : none(`It did nothing yet this ${word}.`), { says: `Counted from the tools it used and the things it made. Nobody read the words, and no number here says hours saved: nobody can count that.${turns ? ` ${share(counts.n('outside'), turns)} of answers used an app outside Vantage.` : ''}` }),
      section('where', 'Where they ask', from ? asked.map((x) => bar(x.label, x.n, Math.max(...asked.map((y) => y.n)), share(x.n, from))) : none(`Nobody asked anything this ${word}.`)),
    ],
  };
}

/** What each person and each answer cost, what died took with it, and how much was read again at a tenth of the price. */
export function costBlock(counts: Counts, used: ReadonlySet<string>, seat: number | undefined, word: string): Block {
  const each = costEach(counts, used);
  const total = counts.total('turn');
  const answers = counts.answers();
  const lost = counts.total('dead');
  const read = counts.total('tokens', 'read');
  const tokens = read + counts.total('tokens', 'fresh');
  return {
    kind: 'stats',
    stats: [
      { label: `Cost for each person`, value: dollars(each.usd ?? 0), says: `This ${word}, of those who used it${seat ? `. A bought seat is $${seat} a month` : ''}` },
      { label: 'Cost of each answer', value: dollars(answers ? total / answers : 0), says: `${count(answers)} this ${word}` },
      { label: 'Lost to dead answers', value: dollars(lost), says: `${share(lost, total)} of the ${word}` },
      { label: 'Read from memory', value: share(read, tokens), says: 'At a tenth of the price', ...(tokens ? { tone: read / tokens >= 0.8 ? ('ok' as const) : ('bad' as const) } : {}) },
    ],
  };
}

/** The month's daily chief of staff beside every other chat (VAN-5032); a side of too few people hides both, since the month's total would give it away. */
export async function chiefBeside({ ctx, p }: At, old: Reminded): Promise<Block> {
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
