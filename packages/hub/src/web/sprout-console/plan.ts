/**
 * Plan servers (VAN-5105): how many servers a number of people need, which
 * size holds them for the least money, and what it costs. The page is handed
 * what the sums start from: what a box keeps, the warm ones, and the limits
 * of today from what the shared host last told, how people worked from the
 * stretches Running now keeps, and the sizes an admin listed. The reader
 * sets the rest, and the sums are the same here and in the app
 * (sprout/room/plan.ts). It changes nothing but that list.
 */
import { askedFirst, because, count, headline, howMany, planFor, shorts, STRETCH_MIN, usd, type BoxSize, type PlanFacts, type PlanPast } from '../../sprout/room/plan.ts';
import { GB, heldSince, SLOT_DAYS } from '../../sprout/room/keep.ts';
import { planServers } from '../../sprout/room/servers.ts';
import { builderSeats } from '../../tracking/fuse.ts';
import { MONEY_LIMITS } from '../money-paths.ts';
import { sproutHref } from '../sprout-paths.ts';
import { link, section, type Act, type ConsolePage } from './blocks.ts';
import { SETTINGS, type At, type Page } from './page-kit.ts';
import { roomFacts } from './running.ts';

/** What a box keeps, where the shared host makes none of its kind yet. */
const BUILDER: BoxSize = { cpu: 1.5, memory: 8 };
const CHAT: BoxSize = { cpu: 0.125, memory: 1.25 };
const DAY_MS = 86_400_000;

const tenth = (x: number): number => Math.round(x * 10) / 10;
const sizeOf = (s: { readonly cpu: number; readonly memory: number } | undefined, none: BoxSize): BoxSize => (s ? { cpu: s.cpu, memory: tenth(s.memory / GB) } : none);

/** How people worked, from the first stretch kept until now; none under a day of it. */
async function pastOf({ ctx, p }: Pick<At, 'ctx' | 'p'>): Promise<PlanPast | undefined> {
  const now = Date.now();
  const { from, people, halves } = await heldSince(ctx.dbRead, p.orgId, new Date(now - SLOT_DAYS * DAY_MS));
  if (!from || !people || now - from.getTime() < DAY_MS) return undefined;
  const n = Math.floor((now - from.getTime()) / (STRETCH_MIN * 60_000)) + 1;
  // A half hour nobody told of is one with nobody in it.
  const [builders, chats] = [Array<number>(n).fill(0), Array<number>(n).fill(0)];
  for (const h of halves) if (h.at < n) [builders[h.at], chats[h.at]] = [h.builders, h.chats];
  return { days: Math.max(1, Math.round((now - from.getTime()) / DAY_MS)), people, builders, chats };
}

export const planPage: Page = async (a): Promise<ConsolePage> => {
  const { ctx, p, s } = a;
  const [found, seats, past] = await Promise.all([roomFacts(a), builderSeats(ctx.dbRead, p.orgId), pastOf(a)]);
  const room = found?.kept.room;
  const lines = s.capacity?.servers ?? [];
  const servers = planServers(room, lines);
  const whole = [...seats.limits].filter(([scope]) => seats.seats(null).includes(scope)).map(([, n]) => n);
  const cores = s.capacity?.cores_max ?? null;
  const facts: PlanFacts = {
    servers,
    builder: sizeOf(found?.facts.builder, BUILDER),
    chat: sizeOf(found?.facts.chat, CHAT),
    ...(room?.spares ? { spares: room.spares } : {}),
    least: Math.max(1, room?.scale?.min ?? 1),
    ...(room?.scale ? { most: room.scale.max } : {}),
    ...(whole.length ? { builders: Math.min(...whole) } : {}),
    limits: MONEY_LIMITS,
    ...(cores === null ? {} : { cores }),
    ...(past ? { past } : {}),
  };
  const change: Act = {
    kind: 'form',
    label: 'Change',
    form: {
      says: 'Copy these from your cloud’s price list, and add the price of the disk. Put the size that runs today first.',
      method: 'PATCH',
      url: SETTINGS,
      into: 'set',
      fields: [
        { kind: 'lines', id: 'capacity.servers', label: 'Sizes to choose from, one to a line, five at most', rows: 5, value: lines, hint: 'Medium: 4 cores, 32 GB, $0.30 an hour' },
        { kind: 'number', id: 'capacity.cores_max', label: 'The most cores your cloud allows you', min: 1, step: 1, unit: 'cores', none: true, hint: 'Not known', ...(cores === null ? {} : { value: cores }) },
      ],
      save: 'Save',
    },
  };
  return {
    title: 'Plan servers',
    says: 'How many servers Sprout needs as more people join, which size, and what they cost.',
    acts: [link('Running now', sproutHref('service/running'))],
    blocks: [
      ...(servers.length ? [section('plan', '', [{ kind: 'plan', facts }])] : [{ kind: 'note' as const, text: 'Nothing here tells of a server yet. List the sizes you could buy below, and the plan shows here.' }]),
      section('sizes', 'Sizes to choose from', lines.length ? [{ kind: 'table', head: [{ text: 'Server' }, { text: 'Cores', n: true }, { text: 'Memory', n: true }, { text: 'An hour', n: true }], rows: servers.map((x) => [{ text: x.name, ...(x.now ? { small: 'Runs today' } : {}) }, { text: String(x.cores) }, { text: `${x.memory} GB` }, { text: x.hour === undefined ? 'No price' : `$${x.hour.toFixed(Number(x.hour.toFixed(2)) === x.hour ? 2 : 3)}` }]) }] : [{ kind: 'words', text: 'None are listed, so the plan uses the servers that run today and shows no cost.', quiet: true }], {
        says: `What fits on the size that runs today is measured. For the others it is worked out from their cores and memory.${cores === null ? '' : ` Your cloud allows ${cores.toLocaleString('en-US')} cores.`}`,
        ...(a.acts ? { acts: [change] } : {}),
      }),
    ],
  };
};

/** The plan as an agent reads it: the page's own first numbers, for a few sizes of a crowd. */
export function planText(f: PlanFacts): string[] {
  const first = askedFirst(f);
  const says = (how: 'most' | 'past'): string[] => {
    const plans = [1, 10, 15, 30, 50, 100].map((people) => planFor(f, { ...first, people, how }));
    return ['', '| People | Buy | Builders at the peak | Chats at the peak | Kept warm | Cost a month |', '|---|---|---|---|---|---|', ...plans.map((p) => `| ${p.asked.people} | ${p.pick ? `${howMany(p.pick)} × ${p.pick.server.name}` : 'None fit'} | ${p.builders} | ${p.chats} | ${p.warm} | ${p.pick?.month === undefined ? 'No price' : usd(p.pick.month)} |`), ''];
  };
  const ten = planFor(f, first);
  return [
    `For 10 people, each with ${first.builders} builders and ${first.chats} chats all day: ${headline(ten)}. ${because(ten)}`,
    ...shorts(f, ten).map((s) => `- ${s.text}${s.href ? ` [Change it](${s.href})` : ''}`),
    `A builder keeps ${f.builder.cpu} cores and ${f.builder.memory} GB; a chat keeps ${f.chat.cpu} cores and ${f.chat.memory} GB.`,
    ...ten.choices.map((c) => `- ${c.server.name} (${c.server.cores} cores, ${c.server.memory} GB${c.server.now ? ', runs today' : ''}): holds ${count(c.each, 'builder')} each; for 10 people ${howMany(c)}${c.month === undefined ? '' : `, ${usd(c.month)} a month`}`),
    '',
    `Everyone at the limit, all day, with ${first.builders} builders and ${first.chats} chats each:`,
    ...says('most'),
    ...(f.past ? [`The way ${f.past.people === 1 ? 'the one person' : `the ${f.past.people} people`} who used it worked, over the last ${f.past.days === 1 ? 'day' : `${f.past.days} days`}:`, ...says('past')] : []),
  ];
}
