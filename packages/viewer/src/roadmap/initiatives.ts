/**
 * The Initiatives look (VAN-3180): each program is a band of its
 * initiatives, numbered in its lineup (VAN-5055), or grouped by horizon
 * across programs. An initiative is one line: its parts as a chain of
 * chips, the newest shipped first, then each open part in the order they
 * run, marked at work, next, planned, paused, or waiting on
 * work outside. The line says how it stands in a word, its parts done of
 * the total, the agent time it likely still takes, and what it waits on
 * outside itself, by name. Each line has one act: Start starts the
 * initiative whole, Open opens the plan or item that started it, and
 * Answer opens the part that asks a question; a chip starts its part from
 * the top (VAN-5063). Opening a line lists what runs next, what shipped
 * and when, and what crosses other work; what shipped opens to its full
 * history (VAN-3051).
 */
import { dayIn, minutesText, partsOf, runOf, standingOf, waitedBy, waitsOutside, workLeft, type Crossing, type ScheduleCard, type ScheduleData, type ScheduleProgram, type ScheduleStream } from '@vantage/layout/core';
import { h } from '../dom.ts';
import { matches, type Find } from './schedule.ts';
import type { ShelfPage } from './shelf.ts';

export interface InitiativesHost {
  readonly data: ScheduleData;
  /** Only this program, when the filter names one. */
  readonly program?: string;
  /** Only initiatives the reader's find matches, by their own key or title or a part's. */
  readonly words?: Find;
  /** The line opened to its three lists. */
  readonly opened?: string;
  /** Opens or closes a line. */
  toggle(stream: string): void;
  /** Everything an epic shipped, once its shelf is open, and what opens it or reads on (VAN-3051). */
  readonly shelf?: { of(epic: string): ShelfPage | undefined; open(epic: string): void };
  /** Opens the start sheet: the initiative whole, or from its top up to `upTo`. */
  start?(program: string, stream: string, upTo?: string): void;
  /** The bands: each program in its lineup, or each horizon across programs. */
  readonly group?: InitiativesGroup;
  regroup?(g: InitiativesGroup): void;
}

export const INITIATIVES_GROUPS = [
  ['program', 'Program'],
  ['horizon', 'Horizon'],
] as const;
export type InitiativesGroup = (typeof INITIATIVES_GROUPS)[number][0];

/** How many shipped parts a chain shows before its open ones, and how many chips in all before it counts the rest. */
const SHIPPED_CHIPS = 2;
const CHIPS = 6;
/** The horizons a team names most, in the order they come; any other follows in the order it is met. */
const HORIZONS = ['now', 'next', 'later'];

/** How many parts each list of an opened line shows before it counts the rest. */
const LISTED = 8;
/** How many outside waits a line names before it counts the rest. */
const NAMED = 2;

const day = (iso: string): string => new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' });
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** The marks a stop takes, named once for the legend and every stop. */
const MARKS = [
  ['done', 'Shipped'],
  ['in-live', 'At work'],
  ['in-first', 'Runs next'],
  ['', 'Planned'],
  ['in-paused', 'Paused'],
  ['in-blocked', 'Waits on work outside'],
] as const;

/** What one stop is, in a word, for its mark and its label. */
function markOf(c: ScheduleCard, first: boolean, outside: ReadonlySet<string>): { readonly cls: string; readonly word: string } {
  // A builder or a person on it: the part is at work.
  if (c.live || c.held) return { cls: 'in-live', word: 'At work' };
  const blocked = outside.has(c.key) || Boolean(c.says?.includes('asks a question'));
  const base = c.class === 'in-progress' ? { cls: 'in-paused', word: 'Paused' } : first ? { cls: 'in-first', word: 'Runs next' } : { cls: '', word: 'Planned' };
  return blocked ? { cls: `${base.cls} in-blocked`.trim(), word: `${base.word}, waits on work outside` } : base;
}

/** Names said as a list: "A, B, and C". */
const listed = (names: readonly string[]): string => (names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')}, and ${names.at(-1)}`);

export function renderInitiatives(host: InitiativesHost): HTMLElement {
  const shown = host.data.programs.filter((p) => !host.program || p.id === host.program);
  const out = h('div', 'in');
  out.appendChild(legend(host));
  if (!shown.length) out.appendChild(h('p', 'rm-none', 'No program here has open work.'));
  if (host.group === 'horizon') {
    for (const b of horizons(host, shown)) out.appendChild(b);
    return out;
  }
  // A program with no initiative takes one quiet line, not a band, unless it is the one asked for.
  const bare = shown.length > 1 ? shown.filter((p) => !p.streams.length) : [];
  for (const p of shown) if (!bare.includes(p)) out.appendChild(band(host, p));
  if (bare.length) out.appendChild(h('p', 'in-none', `No epic with open parts in ${listed(bare.map((p) => p.name))}.`));
  return out;
}

/** What the chips mean, each as a chip, and the switch between the bands. */
function legend(host: InitiativesHost): HTMLElement {
  const el = h('div', 'in-legend');
  const marks = h('div', 'in-marks');
  marks.setAttribute('aria-label', 'What the chips mean');
  for (const [cls, word] of MARKS) marks.appendChild(h('span', `in-stop ${cls}`.trim(), word));
  el.appendChild(marks);
  const regroup = host.regroup;
  if (regroup) {
    const seg = h('div', 'in-group');
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', 'Group the epics');
    seg.appendChild(h('span', 'in-group-l', 'Group'));
    for (const [id, word] of INITIATIVES_GROUPS) {
      const b = h('button', 'in-group-b', word);
      b.type = 'button';
      b.setAttribute('aria-pressed', String((host.group ?? 'program') === id));
      b.addEventListener('click', () => regroup(id));
      seg.appendChild(b);
    }
    el.appendChild(seg);
  }
  return el;
}

/** An initiative with the program it belongs to. */
interface Entry {
  readonly p: ScheduleProgram;
  readonly s: ScheduleStream;
  readonly run: readonly ScheduleCard[];
}

const moves = (e: Entry): boolean => standingOf(e.run, e.s).word === 'Moving';
const found = (host: InitiativesHost, p: ScheduleProgram): Entry[] => p.streams.filter((s) => matches(host.words, s.key, s.title, s.short, ...runOf(p, s.key).flatMap((c) => [c.key, c.title]))).map((s) => ({ p, s, run: runOf(p, s.key) }));

/** A band for each horizon, across every program shown, in flight first within each; an initiative with none comes last. */
function horizons(host: InitiativesHost, shown: readonly ScheduleProgram[]): HTMLElement[] {
  const all = shown.flatMap((p) => found(host, p));
  if (!all.length) return [h('p', 'in-none', 'No epic here has open parts.')];
  const met = [...new Set(all.map((e) => e.s.horizon ?? ''))];
  const rank = (x: string): number => (x === '' ? 99 : HORIZONS.includes(x.toLowerCase()) ? HORIZONS.indexOf(x.toLowerCase()) : 3 + met.indexOf(x));
  return met
    .sort((a, b) => rank(a) - rank(b))
    .map((hz) => {
      const lines = all.filter((e) => (e.s.horizon ?? '') === hz).sort((a, b) => Number(moves(b)) - Number(moves(a)));
      const sec = h('section', 'in-prog');
      sec.dataset['horizon'] = hz;
      const head = h('header', 'in-prog-head');
      head.append(h('h2', undefined, hz ? hz[0]!.toUpperCase() + hz.slice(1) : 'No horizon'), h('span', 'in-prog-sub', `${plural(lines.length, 'epic')} · ${lines.filter(moves).length} moving`));
      sec.appendChild(head);
      const rows = h('ol', 'in-rows');
      lines.forEach((e, n) => rows.appendChild(row(host, e.p, e.s, e.run, n + 1, true)));
      sec.appendChild(rows);
      return sec;
    });
}

/** A program's band: its name, what moves, and its initiatives in order. */
function band(host: InitiativesHost, p: ScheduleProgram): HTMLElement {
  const sec = h('section', 'in-prog');
  sec.dataset['program'] = p.id;
  // What is in flight comes first (VAN-3164); the rest keep the lineup's order.
  const lines = found(host, p).sort((a, b) => Number(moves(b)) - Number(moves(a)));
  const moving = lines.filter(moves).length;
  const builders = p.lanes.filter((l) => l.builder?.live).length;
  const free = p.lanes.filter((l) => l.kind === 'free' && !l.held).length;
  const head = h('header', 'in-prog-head');
  const name = h(p.url ? 'a' : 'span', 'in-prog-name', p.name);
  if (p.url && name instanceof HTMLAnchorElement) name.href = p.url;
  const said = lines.length ? [`${plural(lines.length, 'epic')} in this order`, `${moving} moving`, `${plural(builders, 'builder')} at work${free ? `, ${plural(free, 'free slot')}` : ''}`] : [p.streams.length ? 'No epic matches the words' : 'No epic has open parts'];
  head.append(h('h2', undefined), h('span', 'in-prog-sub', said.join(' · ')));
  head.firstElementChild!.appendChild(name);
  sec.appendChild(head);
  if (!lines.length) return sec;
  const rows = h('ol', 'in-rows');
  lines.forEach((e, n) => rows.appendChild(row(host, p, e.s, e.run, n + 1, false)));
  sec.appendChild(rows);
  const loose = Object.values(p.cards).filter((c) => !c.stream && !c.under).length;
  if (loose && !host.words) sec.appendChild(h('p', 'in-loose', `${plural(loose, 'open item')} ${loose === 1 ? 'sits' : 'sit'} under no epic. Builders shows ${loose === 1 ? 'it' : 'them'}.`));
  return sec;
}

/** One initiative's line, and its three lists when it is open. */
function row(host: InitiativesHost, p: ScheduleProgram, s: ScheduleStream, run: readonly ScheduleCard[], n: number, across: boolean): HTMLElement {
  const standing = standingOf(run, s);
  const parts = partsOf(s, run);
  const left = workLeft(run);
  const waits = waitsOutside(host.data, p, s.key);
  const outside = new Set(waits.map((w) => w.part));
  const open = host.opened === s.key;
  const li = h('li', `in-row ${standing.tone}${open ? ' open' : ''}`);
  li.dataset['stream'] = s.key;
  li.appendChild(h('span', 'in-num', String(n)));

  const name = h('div', 'in-name');
  const title = h('button', 'in-title', s.short ?? s.title);
  title.type = 'button';
  title.setAttribute('aria-expanded', String(open));
  title.title = open ? 'Close its lists' : 'Open what runs next, what shipped, and what crosses';
  title.addEventListener('click', () => host.toggle(s.key));
  const meta = h('div', 'in-meta');
  const key = h(s.url ? 'a' : 'span', 'rm-key', s.key);
  if (s.url && key instanceof HTMLAnchorElement) key.href = s.url;
  const word = h('span', `in-standing ${standing.tone}`);
  word.append(h('i'), document.createTextNode(standing.word));
  meta.append(...(across ? [h('span', 'in-from', p.name)] : []), key, word, h('span', 'in-count', `${parts.done} of ${parts.total} done`));
  name.append(title, meta);
  // Two parts that wait on one thing name it once.
  const named = [...new Map(waits.map((w) => [w.key, w])).values()];
  if (s.plans?.length) name.appendChild(h('p', 'in-waits', `In ${s.plans.map((x) => `${x.key} (${x.title}), ${x.state}`).join('; ')}`));
  if (named.length) name.appendChild(h('p', 'in-waits', `Waits on ${named.slice(0, NAMED).map((w) => (w.title ? `${w.key} (${w.title})` : w.key)).join(', ')}${named.length > NAMED ? `, and ${named.length - NAMED} more` : ''}`));
  li.appendChild(name);

  li.appendChild(track(host, p, s, run, outside));

  const end = h('div', 'in-end');
  end.appendChild(h('span', 'in-left', run.length ? `Likely ${minutesText(left.likely)}` : 'Nothing left'));
  if (run.length) end.lastElementChild!.appendChild(h('small', undefined, ` · late ${minutesText(left.late)}`));
  const asks = run.find((c) => c.says?.includes('asks a question') && c.url);
  if (s.startedBy) {
    const by = h(s.startedBy.url ? 'a' : 'span', 'sc-act in-carried', `Open ${s.startedBy.key}`);
    if (s.startedBy.url && by instanceof HTMLAnchorElement) by.href = s.startedBy.url;
    by.title = `${s.startedBy.key} (${s.startedBy.title}) started work of this epic`;
    end.appendChild(by);
  } else if (asks) {
    const go = h('a', 'sc-act in-answer', 'Answer');
    if (go instanceof HTMLAnchorElement) go.href = asks.url!;
    go.title = `${asks.key} asks a question before it can go on`;
    end.appendChild(go);
  } else if (host.start && p.steer && run.length) {
    const go = h('button', 'sc-act primary in-start', p.asks ? 'Ask to start' : 'Start');
    go.type = 'button';
    go.title = p.asks ? `Its start waits for a yes from ${p.asks}` : 'Start the epic whole, from its first part';
    go.addEventListener('click', () => host.start!(p.id, s.key));
    end.appendChild(go);
  }
  li.appendChild(end);
  if (open) li.appendChild(lists(host, s, run, waits));
  return li;
}

/** The chain: the newest shipped parts, then a chip per open part in the order they run; a press starts the part from the top. */
function track(host: InitiativesHost, p: ScheduleProgram, s: ScheduleStream, run: readonly ScheduleCard[], outside: ReadonlySet<string>): HTMLElement {
  const el = h('div', 'in-track');
  const stops = h('div', 'in-stops');
  const link = (): void => void stops.appendChild(h('u', 'in-link'));
  const done = s.recent.slice(0, SHIPPED_CHIPS).reverse();
  for (const r of done) {
    const chip = h(r.url ? 'a' : 'span', 'in-stop done', r.title);
    if (r.url && chip instanceof HTMLAnchorElement) chip.href = r.url;
    chip.title = `${r.title}\nShipped ${day(r.at)}`;
    if (stops.children.length) link();
    stops.appendChild(chip);
  }
  // A part is at work when a builder or a person is on it.
  const at = (c: ScheduleCard): boolean => Boolean(c.live || c.held);
  const anyLive = run.some(at);
  const firstOpen = run.findIndex((c) => !at(c));
  const shown = run.slice(0, Math.max(1, CHIPS - done.length));
  shown.forEach((c, i) => {
    const mark = markOf(c, i === firstOpen && !anyLive, outside);
    const stop = h('button', `in-stop ${mark.cls}`.trim(), c.short ?? c.title);
    stop.type = 'button';
    stop.dataset['key'] = c.key;
    const ahead = run.slice(0, i).filter((x) => !x.live).length;
    const does = c.live ? 'A builder works it now.' : c.held ? 'Someone is on it now.' : !host.start || !p.steer ? '' : ahead ? `Press to start from the top: ${plural(ahead, 'part')} ${ahead === 1 ? 'runs' : 'run'} before it.` : 'Press to start it: it is first in line.';
    stop.title = `${c.key} ${c.short ?? c.title}\n${mark.word}${does ? `\n${does}` : ''}`;
    stop.setAttribute('aria-label', `${c.key} ${c.short ?? c.title}, ${mark.word.toLowerCase()}`);
    stop.disabled = !at(c) && (!host.start || !p.steer);
    stop.addEventListener('click', () => (at(c) ? host.toggle(s.key) : host.start?.(p.id, s.key, c.key)));
    if (stops.children.length) link();
    stops.appendChild(stop);
  });
  const more = Math.max(0, s.open - shown.length);
  if (more) stops.appendChild(h('span', 'in-more', `+${more} more`));
  el.appendChild(stops);
  return el;
}

/** An opened line's three lists: what runs next, what shipped and when, and what crosses other work. */
function lists(host: InitiativesHost, s: ScheduleStream, run: readonly ScheduleCard[], waits: readonly Crossing[]): HTMLElement {
  const el = h('div', 'in-open');
  const next = column('Runs next, in this order');
  const ol = h('ol');
  for (const c of run.slice(0, LISTED)) ol.appendChild(entry(c.short ?? c.title, c.key, c.url, c.live || c.held ? 'at work' : undefined));
  if (run.length > LISTED || s.open > LISTED) ol.appendChild(h('li', 'in-quiet', `${Math.max(run.length, s.open) - LISTED} more`));
  if (!run.length) ol.appendChild(h('li', 'in-quiet', 'Nothing left to run'));
  next.appendChild(ol);

  const shipped = column('Shipped');
  const ul = h('ul', 'in-shipped');
  ul.dataset['shelf'] = s.key;
  const shelf = host.shelf?.of(s.key);
  const held = new Set(shelf?.items.map((i) => i.key));
  // What shipped since the shelf was read stands above it.
  const fresh = s.recent.filter((r) => !held.has(r.key));
  for (const r of shelf?.items.length ? fresh : s.recent.slice(0, LISTED)) ul.appendChild(entry(r.title, day(r.at), r.url));
  const today = host.data.now.slice(0, 10);
  for (const i of shelf?.items ?? []) ul.appendChild(entry(i.title, i.ended ? dayIn(i.ended, today) : i.stateText, i.url));
  const earlier = s.shipped - (shelf?.items.length ? fresh.length + shelf.items.length : Math.min(LISTED, s.recent.length));
  if (earlier > 0 && (!shelf || shelf.more)) {
    const li = ul.appendChild(h('li', 'in-quiet'));
    if (host.shelf) {
      const b = li.appendChild(h('button', 'in-earlier', shelf?.busy ? 'Reading…' : `Show ${earlier} earlier`));
      b.type = 'button';
      b.dataset['earlier'] = s.key;
      b.addEventListener('click', () => host.shelf!.open(s.key));
    } else li.textContent = `${earlier} earlier`;
  }
  if (!s.shipped) ul.appendChild(h('li', 'in-quiet', 'Nothing yet'));
  shipped.appendChild(ul);

  const crosses = column('Crosses');
  const cl = h('ul');
  const name = (k: string): string => run.find((c) => c.key === k)?.short ?? run.find((c) => c.key === k)?.title ?? k;
  for (const w of waits) cl.appendChild(entry(`${name(w.part)} waits on ${w.title ?? w.key}`, w.key, w.url));
  for (const w of waitedBy(host.data, s.key)) cl.appendChild(entry(`${w.title ?? w.key} waits on ${name(w.part)}`, w.key, w.url));
  if (!cl.children.length) cl.appendChild(h('li', 'in-quiet', 'Nothing waits either way'));
  crosses.appendChild(cl);
  el.append(next, shipped, crosses);
  return el;
}

function column(title: string): HTMLElement {
  const el = h('div', 'in-col');
  el.appendChild(h('h3', undefined, title));
  return el;
}

function entry(text: string, side: string, url: string | undefined, mark?: string): HTMLElement {
  const li = h('li');
  const words = h(url ? 'a' : 'span', 'in-entry', text);
  if (url && words instanceof HTMLAnchorElement) words.href = url;
  li.append(words, h('span', 'rm-key', mark ? `${side} · ${mark}` : side));
  return li;
}
