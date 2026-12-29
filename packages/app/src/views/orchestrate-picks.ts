/**
 * What the picked rows of Orchestrate would put in a plan (VAN-3180), pure:
 * a request turns into the builds that answer it, an epic picked on its own
 * into the work under it, and all of it brings the open work it waits on,
 * which goes first. Work another plan holds stays there: a new plan never
 * takes it. The bar at the foot, the map's card, and the new plan box all
 * say what this answers.
 */
import type { OrchestratePage } from '../../../hub/src/web/orchestrate-page-model.ts';
import type { WorkRow } from '../../../hub/src/web/orchestrate-work-model.ts';
import { splitOf, type StartSplit } from '../../../hub/src/web/start-words.ts';
import { PRIORITIES } from '../../../hub/src/web/worklist-model.ts';
import { and, count, hours, isNarrowed, todayHere, type InView, type Names } from './orchestrate-model.ts';
import { filterName } from './worklist/fields.ts';

/** A pick that is a place's work in no epic, by its lane. */
const LOOSE = 'loose:';
export const looseId = (lane: string): string => `${LOOSE}${lane}`;

export interface Picked {
  /** How many things are picked, in words: 27 requests picked. */
  readonly words: string;
  /** What of it goes in a plan, first to last. */
  readonly go: readonly string[];
  /** The rows picked, an epic on its own as the work under it. */
  readonly rows: readonly WorkRow[];
  /** What a press on Start does to what goes in a plan. */
  readonly start: StartSplit;
  /** One line on what a plan of it would hold. */
  readonly says: string;
}

const open = (r: WorkRow | undefined): r is WorkRow => r !== undefined && !r.closed && !r.off && !r.request && !r.epicItself;
const under = (rows: readonly WorkRow[], key: string): WorkRow[] => rows.filter((r) => open(r) && r.state !== 'aside' && (key.startsWith(LOOSE) ? !r.epic && r.lane === key.slice(LOOSE.length) : r.epic === key));

export function pickedOf(p: OrchestratePage, n: Names, keys: ReadonlySet<string>): Picked {
  const all = p.work?.rows ?? [];
  const epics = new Set([...(p.work?.epics ?? []).map((e) => e.key), ...[...n.byKey.values()].flatMap((r) => (r.epicItself ? [r.key] : []))]);
  const isEpic = (k: string): boolean => epics.has(k) || k.startsWith(LOOSE);
  const rows = [...keys].flatMap((k) => (isEpic(k) ? [] : (n.byKey.get(k) ?? [])));
  // An epic picked with work under it is that work's name; picked on its own it stands for all of it.
  const [names, whole] = [...keys].filter(isEpic).reduce<[string[], string[]]>((t, k) => (t[rows.some((r) => r.epic === k) ? 0 : 1].push(k), t), [[], []]);
  const asked = rows.filter((r) => r.request);
  const answers = [...new Set(asked.flatMap((r) => r.built ?? []))].flatMap((k) => (open(n.byKey.get(k)) ? [n.byKey.get(k)!] : []));
  const work = [...rows.filter((r) => !r.request), ...whole.flatMap((k) => under(all, k))];
  const would = [...new Map([...work.filter(open), ...answers].map((r) => [r.key, r])).values()];
  const held = would.filter((r) => r.plan && n.plan[r.plan]);
  // Work in a space the reader only reads goes in no plan of theirs.
  const barred = would.filter((r) => r.reads && !held.includes(r));
  const mine = would.filter((r) => !held.includes(r) && !barred.includes(r));
  const inIt = new Set(mine.map((r) => r.key));
  const first: WorkRow[] = [];
  for (const queue = [...mine]; queue.length; ) {
    for (const k of queue.shift()!.waits ?? []) {
      const w = n.byKey.get(k);
      if (!open(w) || w.plan || w.reads || inIt.has(k)) continue;
      inIt.add(k);
      first.push(w);
      queue.push(w);
    }
  }
  const rank = (r: WorkRow): number => (PRIORITIES.indexOf(r.priority ?? '') + 1 || 99);
  const go = [...first.reverse(), ...[...mine].sort((a, b) => rank(a) - rank(b))];
  const time = go.map((r) => minutes(p, r));
  const total = time.reduce<number>((t, m) => t + (m ?? 0), 0);
  const blank = time.filter((m) => m === undefined).length;
  const shut = rows.length - rows.filter(open).length - asked.length;
  const goes = asked.length && asked.length === rows.length && !whole.length ? `${count(answers.length, 'build')} answer${answers.length === 1 ? 's' : ''} them` : whole.length && !rows.length ? `${mine.length} ${mine.length === 1 ? 'is' : 'are'} in no plan` : `${mine.length} go${mine.length === 1 ? 'es' : ''} in a plan`;
  const planned = [...new Set(held.map((r) => n.plan[r.plan!]!.title))];
  return {
    words: `${pickedWords(rows, names.length, whole)} picked${whole.length && whole.length === keys.size ? `, ${count(work.length, 'item')}` : ''}`,
    go: go.map((r) => r.key),
    rows: [...rows, ...whole.flatMap((k) => under(all, k))],
    start: splitOf(go),
    says: [
      `${goes}${first.length ? `, and ${first.length} more must go first` : ''}.`,
      ...(held.length ? [`${held.length} ${held.length === 1 ? 'is' : 'are'} already in ${and(planned)}, and stay${held.length === 1 ? 's' : ''} there.`] : []),
      ...names.map((k) => `${k} is the epic they sit under, so it stays out.`),
      ...(barred.length ? [`${barred.length} ${barred.length === 1 ? 'is' : 'are'} in a space you only read, so ${barred.length === 1 ? 'it stays' : 'they stay'} out.`] : []),
      ...(shut ? [`${count(shut, 'closed item')} stay${shut === 1 ? 's' : ''} out.`] : []),
      ...(total ? [`About ${hours(total)} of agent work${blank ? `, with ${blank} not measured` : ''}.`] : go.length ? ['Nobody has measured work like it yet.'] : []),
    ].join(' '),
  };
}

/** What is picked, counted: requests, epics, or items. */
function pickedWords(rows: readonly WorkRow[], names: number, whole: readonly string[]): string {
  if (whole.length && !rows.length) {
    const loose = whole.filter((k) => k.startsWith(LOOSE)).length;
    return [...(whole.length > loose ? [count(whole.length - loose, 'epic')] : []), ...(loose ? ['work in no epic'] : [])].join(' and ');
  }
  return count(rows.length + names + whole.length, rows.every((r) => r.request) && !names && !whole.length ? 'request' : 'item');
}

/** Minutes of agent time work like this row took, where it was measured. */
export function minutes(p: OrchestratePage, r: WorkRow): number | undefined {
  const by = r.kind ? p.work?.minutes[r.kind] : undefined;
  return r.size && by ? Object.entries(by).find(([s]) => s.toLowerCase() === r.size!.toLowerCase())?.[1] : undefined;
}

/** What a new plan of the picks is called, and where it says it came from: the one epic picked, or the filter in force. */
export function newPlanOf(p: OrchestratePage, v: Pick<InView, 'view' | 'query' | 'added'>, n: Names, keys: ReadonlySet<string>): { readonly title: string; readonly from: string; readonly named: boolean } {
  const [one] = keys;
  if (keys.size === 1 && n.epic.has(one!)) return { title: n.epic.get(one!)!, from: `epic:${one}`, named: true };
  const inside = p.tab === 'map' && p.in && n.epic.has(p.in) ? p.in : undefined;
  if (inside) return { title: n.epic.get(inside)!, from: `epic:${inside}`, named: true };
  const name = filterName(p, v, todayHere());
  return { title: name ?? 'New plan', from: isNarrowed(v) ? `query:${v.query}` : `view:${v.view}`, named: name !== undefined };
}
