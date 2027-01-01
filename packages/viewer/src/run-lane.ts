/**
 * Draws one lane of runs (VAN-5059 point 8), as `runLane` placed it: the
 * one drawer Today, Builders, and an item share. Each line is a link to its
 * run's page, or, where the page opens its own card, a button the page
 * binds. Its stretches, its busy minutes, its words, and its big moments
 * are drawn inside it. One agent's own work, folded (VAN-5106), is drawn
 * here too, in the same colors.
 */
import { RULES } from '@vantage/layout/style';
import type { FoldedLane } from '@vantage/layout/folded-lane';
import { minutesText, wordsWide, type LaneMark, type RunLaneLayout, type RunMomentKind } from '@vantage/layout/run-lane';
import { h } from './dom.ts';
import { icon, type IconName } from './icons.ts';

export interface RunLaneDraw {
  /** The lane's width in pixels. */
  readonly width: number;
  /** A page that opens its own card for a line binds it here; the line is then a button, not a link. */
  readonly bind?: (el: HTMLElement, mark: LaneMark) => void;
  /** Classes the page adds to the lane, for where it sits. */
  readonly cls?: string;
  /** The reader is the person these runs work for, so a wait is a wait on them. */
  readonly yours?: boolean;
}

/** Where a line's title starts. */
const STUB = 5;
const px = (n: number): string => `${Math.round(n)}px`;
const MARK: Readonly<Partial<Record<RunMomentKind, IconName>>> = { shipped: 'check', stopped: 'stop' };

/** The busy minutes as one picture: bars on the line's foot. */
function barsOf(m: LaneMark): SVGSVGElement | undefined {
  if (!m.bars.length) return undefined;
  const k = RULES.roadmap.runLane;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'rl-bars');
  svg.setAttribute('width', String(Math.ceil(m.width)));
  svg.setAttribute('height', String(k.line));
  svg.setAttribute('aria-hidden', 'true');
  const tall = k.line - 3;
  const d = m.bars.map((b) => {
    const high = Math.max(2, Math.round(b.h * tall));
    return `M${Math.round((b.x - m.left) * 10) / 10} ${k.line - 1 - high}v${high}`;
  });
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', d.join(''));
  svg.appendChild(path);
  return svg;
}

/** A line's words: what it works on, and its item; with a mark that it began before the lane does. */
function titleOf(m: LaneMark): HTMLElement {
  const el = h('span', 'rl-tt');
  el.setAttribute('aria-hidden', 'true');
  el.style.left = px(m.words.left);
  el.style.maxWidth = px(Math.max(0, m.words.width));
  if (m.run.began) el.appendChild(h('em', undefined, '\u2039 '));
  el.appendChild(h('b', undefined, m.run.title));
  if (m.run.key) el.append(` ${m.run.key}`);
  return el;
}

export function drawRunLane(lane: RunLaneLayout, o: RunLaneDraw): HTMLElement {
  const k = RULES.roadmap.runLane;
  const el = h('div', `rl${o.cls ? ` ${o.cls}` : ''}`);
  el.style.width = px(o.width);
  el.style.height = px(lane.height);
  for (const m of lane.marks) {
    const bar = o.bind || !m.run.href ? h('button', 'rl-run') : h('a', 'rl-run');
    if (bar instanceof HTMLButtonElement) bar.type = 'button';
    else if (bar instanceof HTMLAnchorElement && m.run.href) bar.href = m.run.href;
    bar.dataset['run'] = m.run.id;
    bar.dataset['state'] = m.run.state;
    bar.setAttribute('aria-label', m.label);
    if (!o.bind) bar.title = m.label;
    bar.style.left = px(m.left);
    bar.style.width = px(m.width);
    bar.style.top = px(k.pad + m.row * k.row);
    // The thin line stops short of the title and goes on past it, so it never strikes through the words.
    const stub = m.words.left + STUB;
    const said = m.titled ? m.words.left + Math.min(m.words.width, wordsWide(m.run)) : 0;
    for (const p of m.parts) {
      const from = p.left - m.left;
      const spans = p.kind === 'quiet' && from < said ? [[from, Math.min(stub, from + p.width)], [Math.max(from, said), from + p.width]] : [[from, from + p.width]];
      for (const [a, b] of spans as [number, number][]) {
        if (b <= a) continue;
        const part = h('i', `rl-${p.kind}`);
        part.style.left = px(a);
        part.style.width = px(b - a);
        bar.appendChild(part);
      }
    }
    const bars = barsOf(m);
    if (bars) bar.appendChild(bars);
    if (m.titled) bar.appendChild(titleOf(m));
    const wait = m.parts.find((p) => p.kind === 'wait');
    if (wait && m.run.waits) {
      const word = `${m.run.moments?.some((x) => x.kind === 'asked' && x.at === m.run.waits) ? `waits on ${o.yours ? 'your' : 'an'} answer` : `waits on ${o.yours ? 'you' : 'its person'}`} · ${minutesText(Math.max(0, (Date.parse(m.run.end) - Date.parse(m.run.waits)) / 60_000))}`;
      // The words sit in the wait when it holds them clear of the title.
      if (wait.width > word.length * k.char + k.mark && wait.left - m.left > said) {
        const w = h('span', 'rl-w', word);
        w.style.left = px(wait.left - m.left + k.mark);
        w.setAttribute('aria-hidden', 'true');
        bar.appendChild(w);
      }
    }
    for (const x of m.moments) {
      const dot = h('span', `rl-m m-${x.kind}`, x.kind === 'asked' ? '?' : undefined);
      const mark = MARK[x.kind];
      if (mark) dot.appendChild(icon(mark, 10));
      dot.style.left = px(x.x - m.left);
      dot.setAttribute('aria-hidden', 'true');
      bar.appendChild(dot);
    }
    if (m.endWord !== undefined) {
      const end = h('span', 'rl-e', m.run.ended);
      end.style.left = px(m.endWord);
      end.setAttribute('aria-hidden', 'true');
      bar.appendChild(end);
    }
    o.bind?.(bar, m);
    el.appendChild(bar);
  }
  return el;
}

/** One agent's work, folded (`foldedLane`): each stretch with its steps on its foot, each wait between two, and under them when each stretch began. A picture alone: the words beside it say the same. */
export function drawFoldedLane(lane: FoldedLane): HTMLElement {
  const el = h('div', 'fl');
  el.setAttribute('aria-hidden', 'true');
  const row = h('div', 'fl-l');
  for (const s of lane.stretches) {
    const bar = h('span', s.now ? 'fl-s now' : 'fl-s');
    bar.style.left = `${s.left}px`;
    bar.style.width = `${s.width}px`;
    if (s.long !== undefined) {
      const long = h('span', 'fl-long');
      long.style.left = `${s.long}px`;
      bar.appendChild(long);
    }
    for (const b of s.bars) {
      const i = h('i');
      i.style.left = `${b.x}px`;
      i.style.height = `${b.h}px`;
      bar.appendChild(i);
    }
    row.appendChild(bar);
  }
  for (const p of lane.pauses) {
    const gap = h('span', p.person ? 'fl-w you' : 'fl-w');
    gap.style.left = `${p.left}px`;
    gap.style.width = `${p.width}px`;
    if (p.text) gap.appendChild(h('b', undefined, p.text));
    row.appendChild(gap);
  }
  el.appendChild(row);
  if (lane.axis.length) {
    const axis = h('div', 'fl-x');
    for (const a of lane.axis) {
      const t = h('span', undefined, a.text);
      if (a.end) t.style.right = '0';
      else t.style.left = `${a.left}px`;
      axis.appendChild(t);
    }
    el.appendChild(axis);
  }
  return el;
}
