/**
 * The Friction room's model (VAN-3196): the hub's friction score for
 * whoever runs the hub. Six numbers at the top, each with what it is held
 * to (VAN-5067); then what to tune first, each line with the one setting
 * that changes it; then every kind of card with how it ends and what
 * makes it. A number with no target and no setting tells an admin
 * nothing, so each one here has both or says it has none. It lays out the
 * score the rows hold; it counts nothing.
 */
import type { FrictionChart, FrictionTile } from './friction-page.ts';
import { releaseMarks, sharePct } from './friction-page.ts';
import type { Need } from '../friction/cards.ts';
import type { HubDid } from '../friction/did.ts';
import type { Finders } from '../friction/finders.ts';
import { groupOf, WINDOWS, type Group, type HubScore } from '../friction/hub.ts';
import { actedShare, ENOUGH, waitWords, type KindLife } from '../friction/lives.ts';
import { headlineOf, RATE_DAYS, realOf, SHOWN_DAYS, type Day, type Headline } from '../friction/read.ts';
import type { PointRow } from '../friction/points.ts';
import { COUNT_DAYS, type Corrections } from '../sprout/corrections-read.ts';

/** What one press on a line does: turn a finder off or on, or open the page that holds the setting. */
export type RoomAct = { readonly kind: 'finder'; readonly finder: string; readonly to: 'off' | 'on'; readonly label: string } | { readonly kind: 'link'; readonly href: string; readonly label: string };

/** A tile of the room: its note reads as a warning when the number is past what it is held to. */
export interface RoomTile extends FrictionTile {
  readonly bad?: true;
}

export interface RoomTune {
  readonly title: string;
  readonly line: string;
  readonly act?: RoomAct;
}

export interface RoomKind {
  readonly what: string;
  readonly group: string;
  readonly open: number;
  readonly people: number;
  readonly acted: string;
  readonly wait: string;
  /** What makes the card, and where that is changed. */
  readonly setting: { readonly words: string; readonly href?: string };
}

export interface RoomFinder {
  readonly id: string;
  readonly about: string;
  readonly made: number;
  readonly acted: number;
  readonly dismissed: number;
  readonly ignored: number;
  readonly open: number;
  /** Why it is off, in a word; null while it runs. */
  readonly off: string | null;
  /** The press that turns it, for a reader who acts in the room; a retired finder has none. */
  readonly turn?: 'off' | 'on';
}

export interface FrictionRoomModel {
  readonly lead: string;
  /** The pickers on the title line: whose score, and over how many days. Each option is a link. */
  readonly teams: readonly RoomPick[];
  readonly windows: readonly RoomPick[];
  readonly tiles: readonly RoomTile[];
  readonly tune: readonly RoomTune[];
  readonly kinds: readonly RoomKind[];
  readonly chart: FrictionChart;
  /** Every friction point, summed across the hub or the team picked, beside its target; held to its start for the whole hub alone (VAN-3196). */
  readonly points: readonly PointRow[];
  /** What people turn Sprout back on, for the whole hub alone (ORC-4024): kinds and counts, never who. Null for one team, where a kind could point at a person. */
  readonly corrections: RoomCorrections | null;
  /** Null for a reader who may not see numbers about people (VAN-3094). */
  readonly persons: readonly { readonly name: string; readonly href: string; readonly teams: string; readonly real: number; readonly gate: number; readonly upkeep: number; readonly rate: string }[] | null;
  readonly finders: readonly RoomFinder[] | null;
  readonly did: { readonly lines: readonly (readonly [string, number])[]; readonly latest: readonly { readonly record: string; readonly when: string; readonly line: string }[] };
  readonly zone: string;
  /** The days the reader picked. */
  readonly window: number;
}

export interface RoomCorrections {
  /** The counts in one line. */
  readonly line: string;
  readonly rows: readonly { readonly what: string; readonly times: number; readonly before: number; readonly downs: number; readonly said: readonly string[] }[];
}

export interface RoomPick {
  readonly label: string;
  readonly href: string;
  readonly pressed: boolean;
}

/** What the model needs of the hub around the score. */
export interface RoomOpts {
  /** Whether the reader acts in the room: turns a finder off or on. */
  readonly acts: boolean;
  /** The page that holds who does each step in a space, by the space's name; nothing when no one space has the name. */
  readonly stepsHref: (space: string) => string | undefined;
}

export const FRICTION_ROOM = '/admin/friction';
export const personHref = (userId: string): string => `${FRICTION_ROOM}/people/${encodeURIComponent(userId)}`;
/** The window a reader sees before they pick one. */
export const DEFAULT_WINDOW = 7;
const roomHref = (team: string | null, window: number): string => {
  const q = new URLSearchParams({ ...(team ? { team } : {}), ...(window === DEFAULT_WINDOW ? {} : { days: `${window}` }) }).toString();
  return q ? `${FRICTION_ROOM}?${q}` : FRICTION_ROOM;
};

const GROUP_WORDS: Readonly<Record<Group, string>> = { real: 'truly needs a person', gate: 'their own move', upkeep: 'not theirs to do' };
const short = (day: string): string => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;
const rate = (n: number | null): string => (n === null ? 'not counted' : n.toFixed(1));
const pct = (a: number, b: number): string | null => (b ? `${Math.round((100 * a) / b)}%` : null);
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** The week that ended three weeks before the newest day, for a number to stand beside. */
const WEEKS_AGO = 3;
const before = (s: Pick<HubScore, 'days'>): Headline | null => (s.days.length >= WEEKS_AGO * 7 + RATE_DAYS ? headlineOf({ days: s.days.slice(0, -WEEKS_AGO * 7) }) : null);
const stoppedShare = (h: Headline): string | null => pct(h.runs.stopped, h.runs.stopped + h.runs.finished);
const cardsOf = (d: Day | undefined, g: Group): number | null => (d?.cards ? (g === 'real' ? realOf(d.cards) : d.cards[g]) : null);

/** How a day's upkeep cards stand against the day before the newest release, in words. */
function sinceRelease(s: HubScore): string | null {
  const now = cardsOf(s.days.at(-1), 'upkeep');
  const rel = [...s.releases].reverse().find((r) => r.day < s.today);
  const at = rel ? s.days.findIndex((d) => d.day === rel.day) : -1;
  const was = at > 0 ? cardsOf(s.days[at - 1], 'upkeep') : null;
  if (!rel || now === null || was === null) return null;
  return now === was ? `the same as before ${rel.version}` : `${now > was ? 'up' : 'down'} ${Math.abs(now - was)} since ${rel.version}`;
}

function tiles(s: HubScore): RoomTile[] {
  const now = headlineOf(s);
  const then = before(s);
  const today = s.days.at(-1);
  const upkeep = cardsOf(today, 'upkeep') ?? 0;
  const weekAgo = cardsOf(s.days.at(-1 - RATE_DAYS), 'upkeep');
  const unnamed = s.days.slice(-RATE_DAYS).reduce((n, d) => n + (d.steps['unnamed'] ?? 0), 0);
  const ago = `${WEEKS_AGO} weeks ago`;
  const notes = (...xs: readonly (string | null | false)[]): string => xs.filter(Boolean).join(' · ');
  const worse = (a: number | null, b: number | null | undefined): boolean => a !== null && b !== null && b !== undefined && a > b;
  const bad = (on: boolean): { readonly bad?: true } => (on ? { bad: true } : {});
  const stopped = (h: Headline): number | null => (h.runs.stopped + h.runs.finished ? h.runs.stopped / (h.runs.stopped + h.runs.finished) : null);
  return [
    { n: `${upkeep}`, what: 'cards that are not a person’s to do', note: notes('target 0', sinceRelease(s) ?? (weekAgo !== null && `${weekAgo} a week ago`)), ...bad(upkeep > 0) },
    { n: `${cardsOf(today, 'gate') ?? 0}`, what: 'cards that wait for a person’s own move', note: notes(`middle wait ${waitWords(s.waits.gate.wait)}`, s.waits.gate.oldest !== null && `oldest ${waitWords(s.waits.gate.oldest)}`) },
    { n: `${cardsOf(today, 'real') ?? 0}`, what: 'cards that truly need a person', note: notes(`middle wait ${waitWords(s.waits.real.wait)}`, s.waits.real.oldest !== null && `oldest ${waitWords(s.waits.real.oldest)}`) },
    { n: rate(now.chatRate), what: 'questions in chat per 100 messages', note: notes(then && then.chatRate !== null && `${ago} ${rate(then.chatRate)}`, s.middleRate !== null && `middle person ${rate(s.middleRate)}`), ...bad(worse(now.chatRate, then?.chatRate)) },
    { n: `${now.steps}`, what: 'steps asked of people', note: notes(then && `${ago} ${then.steps}`, unnamed ? `${unnamed} do not say why` : 'each says why'), ...bad(worse(now.steps, then?.steps)) },
    { n: stoppedShare(now) ?? 'none', what: "of the agents' work stopped before it finished", note: notes(then && stoppedShare(then) && `${ago} ${stoppedShare(then)}`, `${now.runs.stopped + now.runs.finished} pieces of work`), ...bad(worse(stopped(now), then && stopped(then))) },
  ];
}

/** The fewest verdicts that say nobody acts on a finder's cards, and the share under which that is so. */
const FINDER_VERDICTS = 5;
const FINDER_ACTED = 0.2;
/** A gate whose person says yes this often, over this many cards, is one nobody is weighing. */
const STAMP_CARDS = 10;
const STAMP_SHARE = 0.9;
/** How many lines the room asks an admin to tune first. */
const TUNE_MAX = 5;

function tune(s: HubScore, finders: Finders | null, o: RoomOpts): RoomTune[] {
  const out: (RoomTune & { readonly weight: number })[] = [];
  for (const f of finders ?? []) {
    const verdicts = f.acted + f.dismissed + f.ignored;
    if (f.off || verdicts < FINDER_VERDICTS || f.acted / verdicts >= FINDER_ACTED) continue;
    out.push({
      weight: 1000 + f.open,
      title: `Nobody acts on these cards: ${f.about}.`,
      line: `${plural(f.open, 'card')} open. Of ${verdicts} judged in ${SHOWN_DAYS} days, people acted on ${f.acted}.`,
      ...(o.acts ? { act: { kind: 'finder', finder: f.id, to: 'off', label: 'Turn the finder off' } as const } : {}),
    });
  }
  for (const k of s.kinds) {
    const named = k.ended - k.by.unknown;
    if (k.need === 'gate' && k.by.you >= STAMP_CARDS && k.by.you / named >= STAMP_SHARE && k.approved / k.by.you >= STAMP_SHARE) {
      const space = k.spaces[0];
      const href = space ? o.stepsHref(space) : undefined;
      out.push({
        weight: 500 + k.open,
        title: `A person's OK that is always yes: cards in "${k.what}"${space ? `, most in ${space}` : ''}.`,
        line: `${plural(k.open, 'card')} wait now, middle wait ${waitWords(k.wait)}. People approved ${k.approved} of the last ${k.by.you} as they stood.`,
        ...(href ? { act: { kind: 'link', href, label: 'Open who does each step there' } as const } : {}),
      });
    }
    const share = actedShare(k);
    if (k.need === 'upkeep' && share !== null && share >= 0.5 && k.open) {
      out.push({ weight: k.open, title: `People do the hub's upkeep by hand: "${k.what}".`, line: `${plural(k.open, 'card')} wait now. People or their agents ended ${sharePct(share)} of those that ended, so the work is real, and it should not reach a person.` });
    }
  }
  const unnamed = s.days.slice(-RATE_DAYS).reduce((n, d) => n + (d.steps['unnamed'] ?? 0), 0);
  if (unnamed) out.push({ weight: unnamed, title: 'Steps that do not say why.', line: `${plural(unnamed, 'step')} in ${RATE_DAYS} days name no reason a person must do them.` });
  return out.sort((a, b) => b.weight - a.weight).slice(0, TUNE_MAX).map(({ weight: _weight, ...t }) => t);
}

/** What makes a kind of card, and the page where an admin changes that. */
function settingOf(k: KindLife, o: RoomOpts): RoomKind['setting'] {
  const space = k.spaces[0];
  const href = space ? o.stepsHref(space) : undefined;
  switch (k.form) {
    case 'insight':
      return { words: 'an upkeep finder, turned on or off below', href: '#finders' };
    case 'move':
    case 'proposal':
      return space ? { words: `who does each step, in ${space}`, ...(href ? { href } : {}) } : { words: 'who does each step, in its space' };
    case 'freed':
      return { words: 'none: a person starts work' };
    case 'approval':
    case 'gate':
      return { words: 'none: a new connector, publication, or version waits for an admin' };
    default:
      return { words: groupOf(k.need) === 'real' ? 'none: it needs a person' : 'none yet' };
  }
}

/** The group a kind of card reads as: for upkeep, the lives say whether anyone acts on it. */
function groupWords(k: KindLife): string {
  const g = groupOf(k.need);
  if (!g) return 'unsorted';
  if (g !== 'upkeep') return GROUP_WORDS[g];
  const share = actedShare(k);
  return share === null ? GROUP_WORDS.upkeep : share < FINDER_ACTED ? 'not theirs to do: nobody acts on it' : 'not theirs to do: real work, wrong worker';
}

const ORDER: Readonly<Record<Group | 'unsorted', number>> = { upkeep: 0, gate: 1, unsorted: 2, real: 3 };

function chart(s: HubScore): FrictionChart {
  const days = s.days.slice(-s.window);
  const labels = days.map((d) => short(d.day));
  const series = (name: string, g: Group) => ({ name, values: days.map((d) => cardsOf(d, g)) });
  const marks = releaseMarks(days, s.releases);
  return {
    title: 'Cards waiting on people, each day',
    kind: 'stacked-bars',
    data: { labels, series: [series('Truly need a person', 'real'), series('Their own move', 'gate'), series('Not theirs to do, target 0', 'upkeep')], marks },
    note: 'A dashed line is a release of the hub. A day a person’s Inbox was not built counts the cards they held at its last build.',
    turned: s.turned.filter((t) => t.metric === 'upkeep' || t.metric === 'gate').map((t) => `${t.metric === 'upkeep' ? 'Cards that are not a person’s to do' : 'Cards that wait for a person’s own move'} turned the wrong way after ${t.versions.join(', ')} (${short(t.day)}): ${t.before.toFixed(1)} a day before, ${t.after.toFixed(1)} after.`),
  };
}

function correctionLine(c: Corrections): string {
  const share = (k: { readonly answers: number; readonly turnedBack: number }): string => pct(k.turnedBack, k.answers) ?? 'none';
  if (!c.answers) return `Sprout gave no answers in ${COUNT_DAYS} days.`;
  return `In ${COUNT_DAYS} days people turned back ${c.turnedBack} of Sprout's ${plural(c.answers, 'answer')} (${share(c)})${c.before.answers ? `; the ${COUNT_DAYS} days before, ${share(c.before)}` : ''}. ${plural(c.downs, 'thumbs down', 'thumbs down')}, ${plural(c.ups, 'thumbs up', 'thumbs up')}.`;
}

export function frictionRoomModel(s: HubScore, finders: Finders | null, did: HubDid, o: RoomOpts, points: readonly PointRow[], corrections: Corrections | null): FrictionRoomModel {
  const teamName = s.team ? s.teams.find((t) => t.id === s.team)?.name : undefined;
  return {
    lead: `What the hub and its agents cost ${plural(s.people, 'person', 'people')}${teamName ? ` in ${teamName}` : ''} in attention. Each person sees only their own.`,
    teams: [{ label: 'Whole hub', href: roomHref(null, s.window), pressed: !s.team }, ...s.teams.map((t) => ({ label: t.name, href: roomHref(t.id, s.window), pressed: t.id === s.team }))],
    windows: WINDOWS.map((w) => ({ label: `Last ${w} days`, href: roomHref(s.team, w), pressed: w === s.window })),
    tiles: tiles(s),
    tune: tune(s, finders, o),
    kinds: s.kinds
      .filter((k) => k.open || k.ended >= ENOUGH)
      .map((k) => ({ k, order: ORDER[groupOf(k.need) ?? 'unsorted'] }))
      .sort((a, b) => a.order - b.order || b.k.open - a.k.open)
      .map(({ k }) => ({ what: k.what, group: groupWords(k), open: k.open, people: k.people, acted: sharePct(actedShare(k)), wait: waitWords(k.wait), setting: settingOf(k, o) })),
    chart: chart(s),
    points,
    corrections: corrections && { line: correctionLine(corrections), rows: corrections.kinds.map((k) => ({ what: k.label, times: k.times, before: k.before, downs: k.downs, said: k.said })) },
    persons: s.persons ? s.persons.map((p) => ({ name: p.name, href: personHref(p.userId), teams: p.teams.join(', '), real: p.real, gate: p.gate, upkeep: p.upkeep, rate: rate(p.chatRate) })) : null,
    finders: finders
      ? finders.map((f) => {
          const retired = f.off?.reason.startsWith('Retired') ?? false;
          return { id: f.id, about: f.about === 'retired' ? f.id : f.about, made: f.made, acted: f.acted, dismissed: f.dismissed, ignored: f.ignored, open: f.open, off: f.off ? (retired ? 'retired' : f.off.reason.startsWith('Turned off by an admin') ? 'off, by an admin' : 'off, by the hub') : null, ...(o.acts && !retired ? { turn: f.off ? ('on' as const) : ('off' as const) } : {}) };
        })
      : null,
    did: {
      lines: [
        ['Wording fixes to records, one exact replacement', did.exact],
        ['Wording fixes to records, read by meaning', did.byMeaning],
        ['Of those fixes, records a person changed again within a week', did.changedAgain],
        ['Uses of a retired word it read and kept', did.kept],
        ['Findings it ended because they no longer held', did.ended],
        ['Finders it turned off because people left their cards', did.offByHub],
        ['Finders an admin turned off', did.offByAdmin],
      ],
      latest: did.latest.map((l) => ({ record: l.record, when: short(l.at.slice(0, 10)), line: l.line })),
    },
    zone: s.zone,
    window: s.window,
  };
}

/** The words for what a need is to a person, for the text form. */
export const needGroup = (need: Need): string => {
  const g = groupOf(need);
  return g ? GROUP_WORDS[g] : 'unsorted';
};
