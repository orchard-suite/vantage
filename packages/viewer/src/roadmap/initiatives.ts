/**
 * The Initiatives look (VAN-3180): each program is a band of its
 * initiatives, numbered in its one order (VAN-5055). An initiative is one
 * line: a meter of the parts that shipped, then a stop for each open part
 * in the order they run, marked at work, next, planned, started and at
 * rest, or waiting on work outside. The line says how it stands in a
 * word, its parts done of the total, the agent time it likely still takes,
 * and what it waits on outside itself, by name. Each line orders the
 * initiative whole, or names the order that carries it; a stop starts its
 * part from the top (VAN-5063). Opening a line lists what runs next, what
 * shipped and when, and what crosses other work.
 */
import { minutesText, partsOf, runOf, standingOf, waitedBy, waitsOutside, workLeft, type Crossing, type ScheduleCard, type ScheduleData, type ScheduleProgram, type ScheduleStream } from '@vantage/layout/core';
import { h } from '../dom.ts';
import { matches } from './schedule.ts';

export interface InitiativesHost {
  readonly data: ScheduleData;
  /** Only this program, when the filter names one. */
  readonly program?: string;
  /** Only initiatives whose key or title, or a part's, holds these words. */
  readonly words?: string;
  /** The line opened to its three lists. */
  readonly opened?: string;
  /** Opens or closes a line. */
  toggle(stream: string): void;
  /** Opens the order sheet: the initiative whole, or from its top up to `upTo`. */
  order?(program: string, stream: string, upTo?: string): void;
}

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
  out.appendChild(legend());
  if (!shown.length) out.appendChild(h('p', 'rm-none', 'No program here has open work.'));
  // A program with no initiative takes one quiet line, not a band, unless it is the one asked for.
  const bare = shown.length > 1 ? shown.filter((p) => !p.streams.length) : [];
  for (const p of shown) if (!bare.includes(p)) out.appendChild(band(host, p));
  if (bare.length) out.appendChild(h('p', 'in-none', `No initiative with open parts in ${listed(bare.map((p) => p.name))}.`));
  return out;
}

function legend(): HTMLElement {
  const el = h('div', 'in-legend');
  el.setAttribute('aria-label', 'What the marks mean');
  for (const [cls, word] of MARKS) {
    const s = h('span');
    s.append(cls === 'done' ? h('i', 'in-meter-key') : h('i', `in-stop ${cls}`.trim()), document.createTextNode(word));
    el.appendChild(s);
  }
  return el;
}

/** A program's band: its name, what moves, and its initiatives in order. */
function band(host: InitiativesHost, p: ScheduleProgram): HTMLElement {
  const sec = h('section', 'in-prog');
  sec.dataset['program'] = p.id;
  const found = p.streams.filter((s) => matches(host.words, s.key, s.title, s.short, ...runOf(p, s.key).flatMap((c) => [c.key, c.title])));
  const runs = new Map(found.map((s) => [s.key, runOf(p, s.key)]));
  // What is in flight comes first (VAN-3164); the rest keep the lineup's order.
  const moves = (s: ScheduleStream): boolean => standingOf(runs.get(s.key)!, s).word === 'Moving';
  const lines = [...found].sort((a, b) => Number(moves(b)) - Number(moves(a)));
  const moving = lines.filter(moves).length;
  const builders = p.lanes.filter((l) => l.builder?.live).length;
  const free = p.lanes.filter((l) => l.kind === 'free' && !l.held).length;
  const head = h('header', 'in-prog-head');
  const name = h(p.url ? 'a' : 'span', 'in-prog-name', p.name);
  if (p.url && name instanceof HTMLAnchorElement) name.href = p.url;
  const said = lines.length ? [`${plural(lines.length, 'initiative')} in this order`, `${moving} moving`, `${plural(builders, 'builder')} at work${free ? `, ${plural(free, 'free slot')}` : ''}`] : [p.streams.length ? 'No initiative matches the words' : 'No initiative has open parts'];
  head.append(h('h2', undefined), h('span', 'in-prog-sub', said.join(' · ')));
  head.firstElementChild!.appendChild(name);
  sec.appendChild(head);
  if (!lines.length) return sec;
  // One step per program, so a stop is the same size on every line and a longer line reads as more left to do.
  const most = Math.max(1, ...lines.map((s) => runs.get(s.key)!.length));
  sec.style.setProperty('--in-n', String(most));
  if (most > 24) sec.classList.add('dense');
  const rows = h('ol', 'in-rows');
  lines.forEach((s, n) => rows.appendChild(row(host, p, s, runs.get(s.key)!, n + 1)));
  sec.appendChild(rows);
  const loose = Object.values(p.cards).filter((c) => !c.stream).length;
  if (loose && !host.words) sec.appendChild(h('p', 'in-loose', `${plural(loose, 'open item')} ${loose === 1 ? 'sits' : 'sit'} under no initiative. Builders shows ${loose === 1 ? 'it' : 'them'}.`));
  return sec;
}

/** One initiative's line, and its three lists when it is open. */
function row(host: InitiativesHost, p: ScheduleProgram, s: ScheduleStream, run: readonly ScheduleCard[], n: number): HTMLElement {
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
  meta.append(key, word, h('span', 'in-count', `${parts.done} of ${parts.total} done`));
  name.append(title, meta);
  // Two parts that wait on one thing name it once.
  const named = [...new Map(waits.map((w) => [w.key, w])).values()];
  if (named.length) name.appendChild(h('p', 'in-waits', `Waits on ${named.slice(0, NAMED).map((w) => (w.title ? `${w.key} (${w.title})` : w.key)).join(', ')}${named.length > NAMED ? `, and ${named.length - NAMED} more` : ''}`));
  li.appendChild(name);

  li.appendChild(meter(parts));
  li.appendChild(track(host, p, s, run, outside));

  const end = h('div', 'in-end');
  end.appendChild(h('span', 'in-left', run.length ? `Likely ${minutesText(left.likely)}` : 'Nothing left'));
  if (run.length) end.lastElementChild!.appendChild(h('small', undefined, ` · late ${minutesText(left.late)}`));
  if (s.order) {
    const by = h(s.order.url ? 'a' : 'span', 'in-carried', `In ${s.order.key}`);
    if (s.order.url && by instanceof HTMLAnchorElement) by.href = s.order.url;
    by.title = `${s.order.key} (${s.order.title}) carries this initiative`;
    end.appendChild(by);
  } else if (host.order && p.steer && p.orders && run.length) {
    const go = h('button', 'sc-act primary in-order', 'Order it');
    go.type = 'button';
    go.addEventListener('click', () => host.order!(p.id, s.key));
    end.appendChild(go);
  }
  li.appendChild(end);
  if (open) li.appendChild(lists(host, s, run, waits));
  return li;
}

/** The parts that shipped, as a short meter of done over the total. */
function meter(parts: { readonly done: number; readonly total: number }): HTMLElement {
  const el = h('div', 'in-meter');
  const bar = h('i');
  const fill = h('b');
  fill.style.width = `${parts.total ? Math.round((parts.done / parts.total) * 100) : 0}%`;
  bar.appendChild(fill);
  el.append(bar, h('span', undefined, parts.done ? `${parts.done} shipped` : 'none shipped'));
  return el;
}

/** A stop per open part, in the order they run; a press starts the part from the top. */
function track(host: InitiativesHost, p: ScheduleProgram, s: ScheduleStream, run: readonly ScheduleCard[], outside: ReadonlySet<string>): HTMLElement {
  const el = h('div', 'in-track');
  const stops = h('div', 'in-stops');
  // A part is at work when a builder or a person is on it.
  const at = (c: ScheduleCard): boolean => Boolean(c.live || c.held);
  const anyLive = run.some(at);
  const firstOpen = run.findIndex((c) => !at(c));
  run.forEach((c, i) => {
    const mark = markOf(c, i === firstOpen && !anyLive, outside);
    const stop = h('button', `in-stop ${mark.cls}`.trim());
    stop.type = 'button';
    stop.dataset['key'] = c.key;
    const ahead = run.slice(0, i).filter((x) => !x.live).length;
    const does = c.live ? 'A builder works it now.' : c.held ? 'Someone is on it now.' : !host.order || !p.steer ? '' : ahead ? `Press to start from the top: ${plural(ahead, 'part')} ${ahead === 1 ? 'runs' : 'run'} before it.` : 'Press to start it: it is first in line.';
    stop.title = `${c.key} ${c.short ?? c.title}\n${mark.word}${does ? `\n${does}` : ''}`;
    stop.setAttribute('aria-label', `${c.key} ${c.short ?? c.title}, ${mark.word.toLowerCase()}`);
    if (at(c)) stop.appendChild(h('span', 'in-here', 'at work'));
    else if (i === firstOpen && !anyLive) stop.appendChild(h('span', 'in-here in-soon', 'next'));
    stop.disabled = !at(c) && (!host.order || !p.steer);
    stop.addEventListener('click', () => (at(c) ? host.toggle(s.key) : host.order?.(p.id, s.key, c.key)));
    stops.appendChild(stop);
  });
  const more = Math.max(0, s.open - run.length);
  if (more) stops.appendChild(h('span', 'in-more', `+${more}`));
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
  const ul = h('ul');
  for (const r of s.recent.slice(0, LISTED)) ul.appendChild(entry(r.title, day(r.at), r.url));
  const earlier = s.shipped - Math.min(LISTED, s.recent.length);
  if (earlier > 0) ul.appendChild(h('li', 'in-quiet', `${earlier} earlier`));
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
