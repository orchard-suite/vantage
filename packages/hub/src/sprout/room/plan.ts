/**
 * How many servers a number of people need, which size holds them for the
 * least money, and what it costs (VAN-5105). Plain sums the page and the
 * agent's text share: it reads nothing, and imports nothing that runs. CPU
 * is in cores, memory in GB, money in US dollars.
 */

/** What one box keeps on its server, used or not. */
export interface BoxSize {
  readonly cpu: number;
  readonly memory: number;
}

export interface PlanServer {
  readonly name: string;
  readonly cores: number;
  readonly memory: number;
  /** Its price an hour; none where nobody wrote one. */
  readonly hour?: number;
  /** What is left on it for boxes, once the system and what runs on every server took theirs. */
  readonly room: BoxSize;
  /** The size that runs now: its room is measured, and the others' is worked out. */
  readonly now?: true;
}

/** Boxes people held, each stretch at its fullest, and how many people held them. */
export interface PlanPast {
  readonly days: number;
  readonly people: number;
  readonly builders: readonly number[];
  readonly chats: readonly number[];
}

/** All the sums start from. */
export interface PlanFacts {
  readonly servers: readonly PlanServer[];
  readonly builder: BoxSize;
  readonly chat: BoxSize;
  /** The warm boxes of a kind: at least `floor`, and `share` percent of those held. */
  readonly spares?: { readonly floor: number; readonly share: number };
  /** The fewest servers that stay up, and the most the cluster may run today. */
  readonly least: number;
  readonly most?: number;
  /** Builders that may work at once in the whole organization, and where that is changed. */
  readonly builders?: number;
  readonly limits: string;
  /** Cores the cloud lets the organization have. */
  readonly cores?: number;
  /** None until a day of it is kept. */
  readonly past?: PlanPast;
}

export interface Asked {
  readonly people: number;
  /** Everyone at the limit all day, or as people worked before. */
  readonly how: 'most' | 'past';
  /** The most one person has at once. */
  readonly builders: number;
  readonly chats: number;
  readonly builder: BoxSize;
}

export const askedFirst = (f: PlanFacts): Asked => ({ people: 10, how: 'most', builders: 5, chats: 2, builder: f.builder });

/** One stretch of the past, in minutes: also how long a server stands after its last box ended. */
export const STRETCH_MIN = 30;
const DAY = (24 * 60) / STRETCH_MIN;
export const HOURS_A_MONTH = 730;
/** A bigger server is worth this much more: fewer of them to look after. */
const NEAR_PRICE = 1.05;
/** Past this many cores, one lost server stops too many people for the small gain. */
const BIG = 16;
/** Sums of cores and gigabytes that should be whole are not always. */
const NEAR = 1e-9;

/** How many boxes of a size fit in a room. */
const fit = (room: BoxSize, box: BoxSize): number => Math.max(0, Math.floor(Math.min(box.cpu > 0 ? room.cpu / box.cpu : Infinity, box.memory > 0 ? room.memory / box.memory : Infinity) + NEAR));
const less = (room: BoxSize, box: BoxSize, n: number): BoxSize => ({ cpu: room.cpu - box.cpu * n, memory: room.memory - box.memory * n });

/** How many warm boxes of a kind stand beside those people hold: Graft's own rule. */
export const wants = (spares: PlanFacts['spares'], held: number): number => (spares ? Math.max(spares.floor, spares.share > 0 ? Math.ceil((held * spares.share) / 100) : 0) : 0);

/** Servers for so many boxes: builders first, chats in the room beside them, and the rest on servers of their own. Infinity where one does not fit. */
export function serversFor(room: BoxSize, builder: BoxSize, chat: BoxSize, builders: number, chats: number): number {
  const [each, alone] = [fit(room, builder), fit(room, chat)];
  if ((builders && !each) || (chats && !alone)) return Infinity;
  const full = each ? Math.floor(builders / each) : 0;
  const rest = builders - full * each;
  const beside = full * fit(less(room, builder, each), chat) + (rest ? fit(less(room, builder, rest), chat) : 0);
  return full + (rest ? 1 : 0) + Math.ceil(Math.max(0, chats - beside) / (alone || 1));
}

interface Held {
  readonly builders: readonly number[];
  readonly chats: readonly number[];
}

/** Hours a copy of the past starts early or late, so a second set of people does not work to the minute as the first. */
const shift = (i: number): number => (i ? (((i * 7) % 13) - 6) : 0);

/** The boxes so many people hold, stretch by stretch: one stretch where everyone is at the limit all day. */
export function held(f: PlanFacts, a: Asked): Held {
  const { past } = f;
  if (a.how === 'most' || !past) return { builders: [a.people * a.builders], chats: [a.people * a.chats] };
  const n = past.builders.length;
  const sums = { builders: Array<number>(n).fill(0), chats: Array<number>(n).fill(0) };
  // The same people again and again until there are enough of them, the last time in part.
  for (let i = 0, left = a.people; left > 0; i++, left -= past.people) {
    const part = Math.min(1, left / past.people);
    const by = Math.round((shift(i) * DAY) / 24);
    for (let at = 0; at < n; at++) {
      const from = (at + by + n) % n;
      sums.builders[at]! += Math.min(past.builders[from]!, a.builders * past.people) * part;
      sums.chats[at]! += Math.min(past.chats[from]!, a.chats * past.people) * part;
    }
  }
  return { builders: sums.builders.map((x) => Math.ceil(x - NEAR)), chats: sums.chats.map((x) => Math.ceil(x - NEAR)) };
}

/** One size, for so many people. */
export interface Choice {
  readonly server: PlanServer;
  /** Builders one holds; none where not one fits. */
  readonly each: number;
  readonly top: number;
  readonly average: number;
  readonly month?: number;
}

function choice(f: PlanFacts, a: Asked, h: Held, server: PlanServer): Choice {
  const need = h.builders.map((b, i) => {
    const c = h.chats[i]!;
    return Math.max(f.least, serversFor(server.room, a.builder, f.chat, b + wants(f.spares, b), c + wants(f.spares, c)));
  });
  // A server that nobody needs stands one more stretch before it goes.
  const up = need.map((v, i) => Math.max(v, need[i - 1] ?? 0));
  const average = up.reduce((s, v) => s + v, 0) / up.length;
  return { server, each: fit(server.room, a.builder), top: Math.max(...up), average, ...(server.hour === undefined ? {} : { month: average * server.hour * HOURS_A_MONTH }) };
}

/** What a choice is judged by: its cost, or its cores where no size has a price. */
const weigh = (c: Choice): number => c.month ?? c.average * c.server.cores;

/** The cheapest size that fits, or a bigger one that costs about the same. */
export function pick(all: readonly Choice[]): Choice | undefined {
  const fits = all.filter((c) => c.each > 0 && Number.isFinite(c.top));
  const priced = fits.filter((c) => c.month !== undefined);
  const from = [...(priced.length ? priced : fits)].sort((x, y) => weigh(x) - weigh(y) || y.server.cores - x.server.cores);
  const best = from[0];
  if (!best) return undefined;
  const near = from.filter((c) => c.server.cores <= BIG && weigh(c) <= weigh(best) * NEAR_PRICE);
  return near.sort((x, y) => y.server.cores - x.server.cores || weigh(x) - weigh(y))[0] ?? best;
}

export interface Plan {
  readonly asked: Asked;
  readonly choices: readonly Choice[];
  readonly pick?: Choice;
  /** The most of each kind people hold at once, and the warm ones beside them. */
  readonly builders: number;
  readonly chats: number;
  readonly warm: number;
  readonly warmBuilders: number;
}

export function planFor(f: PlanFacts, asked: Asked): Plan {
  const h = held(f, asked);
  const choices = f.servers.map((s) => choice(f, asked, h, s));
  const best = pick(choices);
  const [builders, chats] = [Math.max(...h.builders), Math.max(...h.chats)];
  return { asked, choices, ...(best ? { pick: best } : {}), builders, chats, warm: wants(f.spares, builders) + wants(f.spares, chats), warmBuilders: wants(f.spares, builders) };
}

export const count = (n: number, one: string): string => `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`;
export const usd = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;
/** Whether some of the servers go when nobody needs them. */
const moves = (c: Choice): boolean => c.average < c.top - 0.05;

/** The answer in a line. */
export const headline = (p: Plan): string =>
  p.pick ? `Buy ${count(p.pick.top, `${p.pick.server.name} server`)}${moves(p.pick) ? ' at most' : ''}${p.pick.month === undefined ? '' : `, about ${usd(p.pick.month)} a month`}` : 'No server listed here holds a builder this big';

/** What the answer rests on. */
export const because = (p: Plan): string =>
  !p.pick ? 'Lower what a builder keeps, or list a bigger server below.' : `${count(p.builders, 'builder')} and ${count(p.chats, 'chat')} at once, and ${count(p.warm, 'warm box').replace(/boxs$/, 'boxes')}, ready for the next to start. Each server holds ${count(p.pick.each, 'builder')}.${moves(p.pick) ? ` On average ${p.pick.average.toFixed(1)} run, and the rest switch off.` : ''}`;

export const howMany = (c: Choice): string => (!c.each ? 'None fit' : moves(c) ? `${c.average.toFixed(1)} on average, ${c.top} at most` : String(c.top));

/** A limit set today that is lower than the plan needs. */
export interface Short {
  readonly text: string;
  readonly href?: string;
}

export function shorts(f: PlanFacts, p: Plan): Short[] {
  const today = p.choices.find((c) => c.server.now);
  const cores = p.pick ? p.pick.top * p.pick.server.cores : 0;
  return [
    ...(f.most !== undefined && today?.each && today.top > f.most ? [{ text: `Today the cluster may run ${count(f.most, `${today.server.name} server`)}. This many people need ${today.top}, so some would wait.` }] : []),
    ...(f.builders !== undefined && p.builders > f.builders ? [{ text: `Only ${count(f.builders, 'builder')} may work at once in the whole organization, so the rest would wait.`, href: f.limits }] : []),
    ...(f.cores !== undefined && cores > f.cores ? [{ text: `This is ${cores.toLocaleString('en-US')} cores, and your cloud allows ${f.cores.toLocaleString('en-US')}. Ask it for more first.` }] : []),
  ];
}
