/**
 * Where to start, as Orchestrate says it (VAN-3180): the epics of the
 * place in view that may start whole, why the first of them comes first,
 * what any other one still needs, and the bands the map lays them in. The
 * hub works the order out (tracking/start-order.ts); this only words it.
 */
import type { EpicStart, StillNeeds } from '../../../hub/src/tracking/start-order.ts';
import type { OrchestratePage } from '../../../hub/src/web/orchestrate-page-model.ts';
import type { WorkEpic } from '../../../hub/src/web/orchestrate-work-model.ts';
import { and, count } from './orchestrate-model.ts';

/** An epic, and where it stands in the order. */
export interface EpicAt extends EpicStart {
  readonly at: WorkEpic;
}

/** The one place in view: the one the page is narrowed to, or the only one with open work. */
export function onePlace(p: OrchestratePage): string | undefined {
  const lanes = Object.keys(p.work?.said ?? {});
  return p.program ?? (lanes.length === 1 ? lanes[0] : undefined);
}

/** How many epics are named to start side by side. */
export const SIDE = 3;

/** The epics of one place, or of every place, first to start first. */
export function epicsIn(p: OrchestratePage, lane: string | undefined): readonly EpicAt[] {
  const by = new Map((p.work?.epics ?? []).map((e) => [e.key, e]));
  return (p.work?.starts ?? []).flatMap((s) => {
    const at = by.get(s.epic);
    return at && (!lane || at.lane === lane) ? [{ ...s, at }] : [];
  });
}

/** The ones that may start whole and that the reader may start or ask for: the lineup that steers the place first, then their own. */
export function mayStart(p: OrchestratePage, lane: string | undefined): readonly EpicAt[] {
  const place = new Map(((lane && p.lineups?.[lane]) || p.lineup?.keys || []).map((k, i) => [k, i]));
  const last = place.size;
  return epicsIn(p, lane)
    .filter((e) => e.clean && (!e.at.reads || !!e.at.yes))
    .sort((a, b) => (place.get(a.epic) ?? last) - (place.get(b.epic) ?? last));
}

/** The ones Start here names in one place, which the map fills with color: the same ones with every place in view as with that one alone. */
export const namedStarts = (p: OrchestratePage, lane: string): readonly EpicAt[] => mayStart(p, lane).slice(0, SIDE);

/** "45 wait behind it"; nothing where none does. */
export const behindWords = (e: Pick<EpicStart, 'behind'>): string => (e.behind ? `${e.behind.toLocaleString('en-US')} ${e.behind === 1 ? 'waits' : 'wait'} behind it` : '');

/** Why it comes first: every other epic of its place waits on it, or how much waits behind it. */
export function whyFirst(p: OrchestratePage, e: EpicAt): string {
  const others = epicsIn(p, e.at.lane).filter((o) => o.epic !== e.epic);
  const name = p.lanes.find((l) => l.id === e.at.lane)?.name;
  if (name && others.length && others.every((o) => o.after.includes(e.epic))) return others.length === 1 ? `The other ${name} epic waits on it.` : `All ${others.length} other ${name} epics wait on it.`;
  return `${e.behind ? `${count(e.behind, 'part')} ${e.behind === 1 ? 'waits' : 'wait'} behind it` : 'Nothing it needs is outside it'}.`;
}

/** What of an epic a builder could take now: "all 5 parts can start". */
export const canStart = (e: Pick<EpicStart, 'free' | 'parts'>): string => (e.free === e.parts ? (e.parts === 1 ? 'its 1 part can start' : `all ${e.parts} parts can start`) : `${e.free} of its ${e.parts} parts can start now`);

/** Keys of one kind after the first drop what they share: "CORE-2, 1, and 3". */
export function shortKeys(keys: readonly string[]): string {
  const stem = /^.+-(?=\d+$)/.exec(keys[0] ?? '')?.[0];
  const said = keys.map((k, i) => (i && stem && k.startsWith(stem) ? k.slice(stem.length) : k));
  return said.length < 3 ? said.join(' and ') : `${said.slice(0, -1).join(', ')}, and ${said.at(-1)}`;
}

/** "needs CORE-2, 1, and 3": the epics that hold what one still needs, or how much of it is in none. */
export function needWords(n: StillNeeds): string {
  if (n.epics.length) return `needs ${shortKeys(n.epics.map((x) => x.key))}`;
  const named = n.loose.flatMap((k) => k ?? []);
  return named.length && named.length === n.loose.length && named.length < 4 ? `needs ${shortKeys(named)}` : `needs ${count(n.parts, 'part')} from outside it`;
}

/** The map's bands, first to last: what may start whole, then what opens as the one before it ships. */
export interface EpicBand {
  readonly name: string;
  /** What it comes after. */
  readonly says: string;
  readonly epics: readonly EpicAt[];
}

const NAMES = ['Next', 'Then', 'Last'];

export function bandsOf(epics: readonly EpicAt[]): readonly EpicBand[] {
  const now = epics.filter((e) => e.clean || e.step === 1);
  const rest = epics.filter((e) => !now.includes(e));
  // Steps past the third say the same thing to a reader: they wait on the most.
  const steps = [...new Set(rest.map((e) => e.step))].sort((a, b) => a - b);
  const groups = NAMES.map((_, i) => rest.filter((e) => (i < 2 ? e.step === steps[i] : steps.indexOf(e.step) >= 2))).filter((g) => g.length);
  const first = now.some((e) => e.clean) ? 'Start now' : 'Moving now';
  let before = now;
  return [
    ...(now.length ? [{ name: first, says: '', epics: now }] : []),
    ...groups.map((g, i): EpicBand => {
      const on = before.filter((b) => g.some((e) => e.after.includes(b.epic))).map((b) => b.epic);
      before = g;
      return { name: NAMES[i]!, says: i < 2 && on.length && on.length < 3 ? `after ${and(on)}` : 'after those', epics: g };
    }),
  ];
}

/** What Put this first would hold: each part of the place's other epics that nobody started and that waits on none of the others, since the rest wait on those. What the epic itself needs is never held behind it. */
export function heldBehind(p: OrchestratePage, e: EpicAt): { readonly keys: readonly string[]; readonly epics: number } {
  const others = new Set(epicsIn(p, e.at.lane).flatMap((o) => (o.epic === e.epic || e.after.includes(o.epic) ? [] : [o.epic])));
  const rows = (p.work?.rows ?? []).filter((r) => r.epic && others.has(r.epic) && !r.off && !r.request && !r.epicItself && !r.closed && !r.reads && !r.started && (r.state === 'ready' || r.state === 'waiting'));
  const held = new Set(rows.flatMap((r) => [r.key, r.epic!]));
  const roots = rows.filter((r) => !(r.waits ?? []).some((w) => w === e.epic || held.has(w)));
  return { keys: roots.map((r) => r.key), epics: new Set(roots.map((r) => r.epic)).size };
}
