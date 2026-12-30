/**
 * The friction page's model (VAN-3196): the six numbers the top of the
 * page holds and nothing else (VAN-5067), then each measure by day as a
 * chart, the releases on its days, and what turned the wrong way after
 * one. It lays out the score the rows hold; it counts nothing.
 */
import type { ChartData, ChartKind } from '../../../render/src/chart/data.ts';
import type { Need } from '../friction/cards.ts';
import type { Finders } from '../friction/finders.ts';
import { agentAsked, headlineOf, METRICS, RATE_DAYS, type Day, type Metric, type Release, type Score } from '../friction/read.ts';
import { actedShare, waitWords } from '../friction/lives.ts';
import type { PointRow } from '../friction/points.ts';

export interface FrictionTile {
  readonly n: string;
  readonly what: string;
  readonly note?: string;
}

export interface FrictionChart {
  readonly title: string;
  readonly kind: ChartKind;
  readonly data: ChartData;
  /** Said under the chart: why a part is missing. */
  readonly note?: string;
  /** Each release after which this chart's number turned the wrong way, in words. */
  readonly turned: readonly string[];
}

export interface FrictionModel {
  readonly tiles: readonly FrictionTile[];
  readonly charts: readonly FrictionChart[];
  /** Each kind of card: how many wait now, how many ended in the days shown, the share its person or their agents ended, and its middle wait. */
  readonly kinds: readonly { readonly what: string; readonly need: string; readonly open: number; readonly ended: number; readonly acted: string; readonly wait: string }[];
  readonly steps: readonly { readonly kind: string; readonly n: number }[];
  /** Null when the finders could not be read. */
  readonly finders: readonly { readonly about: string; readonly made: number; readonly acted: number; readonly dismissed: number; readonly ignored: number; readonly off: string | null }[] | null;
  readonly releases: readonly { readonly version: string; readonly day: string }[];
  /** Every friction point, with the person's own numbers beside its target and its start (VAN-3196). */
  readonly points: readonly PointRow[];
  readonly zone: string;
  readonly days: number;
}

const NEED_WORDS: Readonly<Record<Need, string>> = { ruling: 'Ruling', choice: 'Choice', step: 'Step only you can do', person: "A person's ask", unsorted: 'Unsorted', gate: 'Waits for your own move', upkeep: 'Not yours to do' };
const ORDER: readonly Need[] = ['ruling', 'choice', 'step', 'person', 'unsorted', 'gate', 'upkeep'];

/** A step's need in the page's words. */
const STEP_WORDS: Readonly<Record<string, string>> = { body: 'You, there', 'sign-in': 'Your own sign-in', secret: 'A secret you hold', human: 'Another person', act: 'An act you keep', hands: 'Your hands, before presences', unnamed: 'Not named' };
const stepWords = (k: string): string => STEP_WORDS[k] ?? k;
/** How a step ended, in the page's words, in the order drawn. */
const STEP_ENDS: readonly (readonly [string, string])[] = [['found', 'The hub found it done'], ['tried', 'The agent that asked saw it done'], ['did', 'You said you did it'], ['not-needed', 'You ended it as not needed'], ['cannot', 'You said why you cannot'], ['withdrawn', 'Taken back by who asked']];

const short = (day: string): string => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;
const rate = (n: number | null): string => (n === null ? 'none' : n.toFixed(1));
const share = (a: number, b: number): string => (b ? `${Math.round((100 * a) / b)}%` : 'none');
/** A share in words; until enough cards ended to say, it says so. */
export const sharePct = (x: number | null): string => (x === null ? 'too few to say' : `${Math.round(100 * x)}%`);

function tiles(s: Score, finders: Finders | null): FrictionTile[] {
  const h = headlineOf(s);
  const verdicts = finders ? finders.reduce((n, f) => n + f.acted + f.dismissed + f.ignored, 0) : 0;
  const acted = finders ? finders.reduce((n, f) => n + f.acted, 0) : 0;
  const week = `the last ${RATE_DAYS} days`;
  return [
    h.cards
      ? { n: `${h.cards.real}`, what: 'cards truly need you', note: `of ${h.cards.real + h.cards.gate + h.cards.upkeep + h.cards.unsorted} on your Inbox; ${h.cards.gate} wait for your own move, ${h.cards.upkeep} are not yours to do${h.cards.unsorted ? `, ${h.cards.unsorted} unsorted` : ''}` }
      : { n: 'none yet', what: 'cards counted today', note: 'counted at your next Inbox build' },
    h.chatRate === null
      ? { n: 'not counted', what: 'questions in chat per 100 messages you typed', note: `${rate(h.itemRate)} on items` }
      : { n: rate(h.chatRate), what: 'questions in chat per 100 messages you typed', note: `${rate(h.itemRate)} on items, ${week}` },
    { n: `${h.steps}`, what: 'steps asked of you', note: week },
    { n: `${h.filedToday}`, what: 'items filed today', note: `${h.filed} in ${week}; ${share(h.changes.named, h.changes.made)} of changes name an item or a feature` },
    finders ? { n: share(acted, verdicts), what: 'of findings acted on', note: `${verdicts} findings judged, the last ${s.days.length} days` } : { n: 'not counted', what: 'of findings acted on', note: 'the finders could not be read' },
    { n: `${h.runs.stopped + h.runs.sentBack + h.runs.restarted}`, what: "times your agents' work stopped, was sent back, or started again", note: `${h.runs.finished} finished, ${week}` },
  ];
}

const series = (name: string, days: readonly Day[], f: (d: Day) => number | null) => ({ name, values: days.map(f) });

/** Each release as a mark on its day of a chart by day; a day with several names the newest and how many more. */
export function releaseMarks(days: readonly Day[], releases: readonly Release[]): { readonly at: number; readonly name: string }[] {
  const byDay = new Map<string, string[]>();
  for (const r of releases) (byDay.get(r.day) ?? byDay.set(r.day, []).get(r.day)!).push(r.version);
  return [...byDay].flatMap(([day, versions]) => {
    const at = days.findIndex((d) => d.day === day);
    return at < 0 ? [] : [{ at, name: versions.length > 1 ? `${versions.at(-1)} +${versions.length - 1}` : versions[0]! }];
  });
}

function turnedOf(s: Score, metrics: readonly Metric[]): string[] {
  return s.turned.filter((t) => metrics.includes(t.metric)).map((t) => `${METRICS[t.metric].words} turned the wrong way after ${t.versions.join(', ')} (${short(t.day)}): ${t.before.toFixed(1)} a day before, ${t.after.toFixed(1)} after.`);
}

function charts(s: Score): FrictionChart[] {
  const labels = s.days.map((d) => short(d.day));
  const stepKinds = [...new Set(s.days.flatMap((d) => Object.keys(d.steps)))].sort();
  const counted = s.days.some((d) => d.chat);
  return [
    {
      title: 'Cards waiting on you, by what they ask',
      kind: 'stacked-bars',
      data: { labels, series: ORDER.map((n) => series(NEED_WORDS[n], s.days, (d) => (d.cards ? d.cards[n] : null))), marks: releaseMarks(s.days, s.releases) },
      ...(s.days.some((d) => !d.cards) ? { note: 'A day with no bar had no Inbox build kept: the hub keeps cards from the day this page shipped.' } : {}),
      turned: turnedOf(s, ['upkeep', 'gate']),
    },
    {
      title: 'Questions per 100 messages you typed',
      kind: 'line',
      data: { labels, decimals: 1, series: [series('In chat', s.days, (d) => (d.chat?.told ? (100 * d.chat.asked) / d.chat.told : null)), series('Agents, on items', s.days, (d) => (d.typed ? (100 * agentAsked(d.items)) / d.typed : null))] },
      ...(counted ? {} : { note: 'Questions in chat are counted from the turns your laptop sends once its journal plugin says how many each turn asked.' }),
      turned: turnedOf(s, ['chatRate', 'itemRate']),
    },
    {
      title: 'Steps asked of you, by kind',
      kind: 'stacked-bars',
      data: { labels, series: (stepKinds.length ? stepKinds : ['unnamed']).map((k) => series(stepWords(k), s.days, (d) => d.steps[k] ?? 0)) },
      turned: turnedOf(s, ['steps']),
    },
    {
      title: 'How your steps ended',
      kind: 'stacked-bars',
      data: { labels, series: STEP_ENDS.map(([how, words]) => series(words, s.days, (d) => d.stepsEnded[how] ?? 0)) },
      turned: [],
    },
    {
      title: 'Items filed, and closed the day they were filed',
      kind: 'stacked-bars',
      data: { labels, series: [series('Closed the same day', s.days, (d) => d.sameDay), series('Still open or closed later', s.days, (d) => d.filed - d.sameDay)] },
      turned: [],
    },
    {
      title: 'Changes your agents made, by whether they name an item or a feature',
      kind: 'stacked-bars',
      data: { labels, series: [series('Name one', s.days, (d) => d.changes.named), series('Name neither', s.days, (d) => d.changes.made - d.changes.named)] },
      turned: turnedOf(s, ['named']),
    },
    {
      title: "How your agents' work ended",
      kind: 'stacked-bars',
      data: { labels, series: [series('Finished', s.days, (d) => d.runs.finished), series('Stopped', s.days, (d) => d.runs.stopped), series('Sent back', s.days, (d) => d.runs.sentBack), series('Restarted', s.days, (d) => d.runs.restarted)] },
      turned: turnedOf(s, ['stopped', 'restarted', 'sentBack']),
    },
  ];
}

export function frictionModel(s: Score, finders: Finders | null, points: readonly PointRow[]): FrictionModel {
  const steps = new Map<string, number>();
  for (const d of s.days) for (const [k, n] of Object.entries(d.steps)) steps.set(k, (steps.get(k) ?? 0) + n);
  return {
    tiles: tiles(s, finders),
    charts: charts(s),
    kinds: s.kinds.map((k) => ({ what: k.what, need: NEED_WORDS[k.need], open: k.open, ended: k.ended, acted: sharePct(actedShare(k)), wait: waitWords(k.wait) })),
    steps: [...steps].sort((a, b) => b[1] - a[1]).map(([kind, n]) => ({ kind: stepWords(kind), n })),
    finders: finders ? finders.map((f) => ({ about: f.about === 'retired' ? f.id : f.about, made: f.made, acted: f.acted, dismissed: f.dismissed, ignored: f.ignored, off: f.off ? (f.off.reason.startsWith('Retired') ? 'retired' : 'turned off') : null })) : null,
    releases: s.releases.map((r) => ({ version: r.version, day: short(r.day) })),
    points,
    zone: s.zone,
    days: s.days.length,
  };
}
