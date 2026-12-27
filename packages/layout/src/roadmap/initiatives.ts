/**
 * How an initiative reads on Orchestrate and on its own page (VAN-3180,
 * VAN-5063, VAN-3181): its open parts in the lineup they run, the parts
 * a start from the top takes, what it waits on outside itself and what
 * waits on it, how it stands in a word, and the agent work it has left.
 * Every look and sheet reads these, so they agree.
 */
import type { ScheduleCard, ScheduleData, ScheduleProgram, ScheduleStream } from './schedule.ts';
import { WRITTEN_TITLE_MAX } from '@vantage/model/too-long';

/** Agent time a card still takes: what is left of the one at work, else its likely time. */
export const timeLeft = (c: ScheduleCard): number => (c.live ? Math.max(0, c.end - c.start) : c.time.likely);

/**
 * An initiative's open parts in the order they run (VAN-5063 point 4): the
 * one at work first, then as the hub plans them, each after every part it
 * waits on inside the initiative.
 */
export function runOf(p: ScheduleProgram, key: string): ScheduleCard[] {
  const planned = Object.values(p.cards)
    .filter((c) => c.stream === key && c.key !== key)
    .sort((a, b) => Number(Boolean(b.live)) - Number(Boolean(a.live)) || a.start - b.start || a.rank - b.rank);
  const inside = new Set(planned.map((c) => c.key));
  const out: ScheduleCard[] = [];
  const placed = new Set<string>();
  const ready = (c: ScheduleCard): boolean => c.waitsOn.every((w) => !inside.has(w) || placed.has(w));
  while (out.length < planned.length) {
    // A wait that loops inside the initiative takes the plan's order, so every part is placed once.
    const next = planned.find((c) => !placed.has(c.key) && ready(c)) ?? planned.find((c) => !placed.has(c.key))!;
    out.push(next);
    placed.add(next.key);
  }
  return out;
}

/** The parts from the initiative's first up to this one: what a start from the top orders (VAN-5063 point 2). */
export function chainTo(p: ScheduleProgram, key: string): ScheduleCard[] {
  const card = p.cards[key];
  if (!card) return [];
  if (!card.stream) return [card];
  const run = runOf(p, card.stream);
  const at = run.findIndex((c) => c.key === key);
  return at < 0 ? [card] : run.slice(0, at + 1).filter((c) => !c.live);
}

/** Whether a card is a part in the middle: an open part of its initiative runs before it, so it starts only from the top. */
export function inMiddle(p: ScheduleProgram, key: string): boolean {
  const card = p.cards[key];
  if (!card?.stream) return false;
  const run = runOf(p, card.stream);
  return run.findIndex((c) => c.key === key) > 0;
}

/** One wait that crosses an initiative's edge. */
export interface Crossing {
  /** The part on this side. */
  readonly part: string;
  /** The item on the other side, by key. */
  readonly key: string;
  readonly title?: string;
  readonly url?: string;
  /** The initiative it belongs to, when the schedule knows one. */
  readonly stream?: string;
}

/** A card anywhere in the schedule, with its program. */
function cardIn(d: ScheduleData, key: string): ScheduleCard | undefined {
  for (const p of d.programs) if (p.cards[key]) return p.cards[key];
  return undefined;
}

/** What an initiative's open parts wait on outside it, in run order. */
export function waitsOutside(d: ScheduleData, p: ScheduleProgram, key: string): Crossing[] {
  const run = runOf(p, key);
  const inside = new Set(run.map((c) => c.key));
  return run.flatMap((c) =>
    c.waitsOn
      .filter((w) => !inside.has(w))
      .map((w) => {
        const o = cardIn(d, w);
        const n = o ? undefined : p.names?.[w];
        if (n) return { part: c.key, key: w, title: n.title, ...(n.url ? { url: n.url } : {}) };
        return { part: c.key, key: w, ...(o ? { title: o.short ?? o.title, ...(o.url ? { url: o.url } : {}), ...(o.stream ? { stream: o.stream } : {}) } : {}) };
      }),
  );
}

/** What waits on an initiative from outside it: each open item elsewhere that waits on one of its parts. */
export function waitedBy(d: ScheduleData, key: string): Crossing[] {
  const out: Crossing[] = [];
  for (const p of d.programs) {
    const mine = new Set(Object.values(p.cards).filter((c) => c.stream === key).map((c) => c.key));
    for (const q of d.programs)
      for (const c of Object.values(q.cards))
        if (c.stream !== key)
          for (const w of c.waitsOn) if (mine.has(w)) out.push({ part: w, key: c.key, title: c.short ?? c.title, ...(c.url ? { url: c.url } : {}), ...(c.stream ? { stream: c.stream } : {}) });
  }
  return out;
}

/** How an initiative stands, in a word and a tone. */
export interface Standing {
  readonly word: 'Moving' | 'Paused' | 'Blocked' | 'Not started';
  readonly tone: 'ok' | 'warn' | 'bad' | 'quiet';
}

/** Moving while a builder or a person is on a part, or a builder is on its way to one, or on the initiative itself; paused when one was started and rests; blocked when the first part waits on something outside or asks a question; else not started. */
export function standingOf(run: readonly ScheduleCard[], own?: Pick<ScheduleStream, 'held' | 'started'>): Standing {
  if (own?.held || run.some((c) => c.live || c.held || c.starting?.step === 'opening')) return { word: 'Moving', tone: 'ok' };
  if (own?.started || run.some((c) => c.class === 'in-progress')) return { word: 'Paused', tone: 'warn' };
  const first = run[0];
  const inside = new Set(run.map((c) => c.key));
  if (first && (first.waitsOn.some((w) => !inside.has(w)) || first.says?.includes('asks a question'))) return { word: 'Blocked', tone: 'bad' };
  return { word: 'Not started', tone: 'quiet' };
}

/** The agent work an initiative has left, likely and late, one part after another. */
export function workLeft(run: readonly ScheduleCard[]): { readonly likely: number; readonly late: number } {
  return run.reduce((n, c) => ({ likely: n.likely + timeLeft(c), late: n.late + (c.live ? Math.max(0, c.lateEnd - c.start) : c.time.late) }), { likely: 0, late: 0 });
}

/** An initiative's parts done of its total: the shipped and every open part, past the ones the answer draws. */
export function partsOf(s: ScheduleStream, run: readonly ScheduleCard[]): { readonly done: number; readonly total: number } {
  return { done: s.shipped, total: s.shipped + Math.max(s.open, run.length) };
}

/** What a start says, cut to fit a written title: `Build <name>`, or up to the part it stops at. Every start of an epic, whole or from the top, says it this way. */
export const startTitle = (name: string, upTo?: string): string => {
  const t = upTo ? `Build ${name} up to ${upTo}` : `Build ${name}`;
  return t.length > WRITTEN_TITLE_MAX ? `${t.slice(0, WRITTEN_TITLE_MAX - 1).trimEnd()}…` : t;
};

/** The start a sheet would make (VAN-3211): what the person says as they start it, and the items it starts, in the order they run. */
export interface StartAsk {
  readonly title: string;
  readonly goals: readonly string[];
}

/** What starting an initiative whole, or from the top up to one part, would do (VAN-5063). */
export interface StartPlan {
  readonly stream: ScheduleStream;
  /** The part a start from the top runs up to; none starts the initiative whole. */
  readonly upTo?: ScheduleCard;
  /** The open parts the start runs, in order. */
  readonly parts: readonly ScheduleCard[];
  /** Agent time, likely and late, one part after another. */
  readonly likely: number;
  readonly late: number;
  /** What those parts wait on outside the initiative. */
  readonly outside: readonly Crossing[];
  /** Parts already started, which go on as they are, by the key of the work that started them. */
  readonly held: readonly { readonly key: string; readonly by: string }[];
  /** The start to make; none when it cannot start, and `why` says so. */
  readonly ask?: StartAsk;
  readonly why?: string;
}

/** Plans the start of an initiative, whole, or from its top up to `upTo`; none when the schedule has no such initiative. */
export function startPlan(d: ScheduleData, p: ScheduleProgram, stream: string, upTo?: string): StartPlan | undefined {
  const s = p.streams.find((x) => x.key === stream);
  if (!s) return undefined;
  const to = upTo ? p.cards[upTo] : undefined;
  const parts = to ? chainTo(p, to.key) : runOf(p, stream);
  const holder = new Map(p.lanes.flatMap((l) => (l.kind === 'started' && l.key ? l.cards.map((k) => [k, l.key!] as const) : [])));
  const held = parts.flatMap((c) => (holder.has(c.key) && holder.get(c.key) !== s.startedBy?.key ? [{ key: c.key, by: holder.get(c.key)! }] : []));
  const mine = new Set(parts.map((c) => c.key));
  const outside = waitsOutside(d, p, stream).filter((w) => mine.has(w.part));
  const { likely, late } = workLeft(parts);
  const base = { stream: s, ...(to ? { upTo: to } : {}), parts, likely, late, outside, held };
  const name = s.short ?? s.title;
  const why = !p.steer
    ? `You may not steer ${p.name}.`
    : s.startedBy
      ? `${s.startedBy.key} (${s.startedBy.title}) started work of this epic. Each part starts when nothing it waits on is open, with a builder of its own.`
      : !parts.length
        ? 'Every part up to it is at work now.'
        : undefined;
  if (why) return { ...base, why };
  const goals = to ? parts.filter((c) => !holder.has(c.key)).map((c) => c.key) : [stream];
  if (!goals.length) return { ...base, why: 'Every part up to it is started already.' };
  return { ...base, ask: { title: startTitle(name, to?.key), goals } };
}
