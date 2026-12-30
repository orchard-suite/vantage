/**
 * A kind's flow drawn as one rail (VAN-3062), from the same states and
 * moves the gate enforces: the stages left to right, under each what puts
 * an item there (each evidence entry, the hub's proof, or a person's
 * report, or a gate's approvers and self approval rule, one chip per entry
 * labeled by its kind), a gate as a diamond on the line into its stage,
 * and every move back as an arc under the rail. Moves that skip a
 * stage arc over it. Parked states stand apart at the end. Colors come from
 * the page's tokens through class names.
 */
import { evidenceOf, type LifecycleMove, type LifecycleState } from '@vantage/model';
import { escapeHtml } from '../web/html.ts';

const CHAR = 7;
const CHIP_CHAR = 6.6;
const PAD = 16;
const BOX_H = 44;
const GAP = 44;
const LINE_H = 16;
const CHIP_WRAP = 24;
const TOP = 70;

export interface RailInput {
  readonly states: readonly LifecycleState[];
  readonly moves: readonly LifecycleMove[];
  readonly roles: Readonly<Record<string, readonly string[]>>;
  /** Items in each state, when the page knows them. */
  readonly counts?: Readonly<Record<string, number>>;
  /** Whether the workspace lets a person approve their own submission; unset, it does (VAN-2031). */
  readonly workspaceSelf?: boolean;
}

export interface Chip {
  readonly kind: string;
  readonly text: string;
}

const width = (text: string): number => Math.ceil(text.length * CHAR) + PAD * 2;

/** A chip's words in lines no longer than the wrap, broken at spaces; a word longer than that stands on its own line whole. */
function lines(text: string): string[] {
  const out: string[] = [];
  for (const word of text.split(' ')) {
    const last = out[out.length - 1];
    if (last !== undefined && `${last} ${word}`.length <= CHIP_WRAP) out[out.length - 1] = `${last} ${word}`;
    else out.push(word);
  }
  return out;
}

const chipW = (c: Chip): number => Math.ceil(Math.max(...lines(c.text).map((l) => l.length)) * CHIP_CHAR) + 18;
const chipH = (c: Chip): number => lines(c.text).length * LINE_H + 6;

/** Who approves a gate, in words. */
export function gateText(m: LifecycleMove, roles: Readonly<Record<string, readonly string[]>>, workspaceSelf: boolean): { who: string; self: string } {
  const named = (m.who ?? ['author']).map((r) => { const people = roles[r]; return people === undefined ? r : people.length ? `${r}: ${people.join(', ')}` : `${r}: nobody yet`; });
  return { who: named.join('; '), self: m.self_approve !== false && workspaceSelf ? 'may approve their own' : 'never their own' };
}

/**
 * What puts an item in a state, one chip per entry labeled by its kind:
 * each piece of evidence, a gate's approvers and its self approval rule,
 * the hub's proof, or a person's move. A new kind of evidence or of mover
 * draws with no change here.
 */
export function chipsFor(state: LifecycleState, into: readonly LifecycleMove[], roles: Readonly<Record<string, readonly string[]>> = {}, workspaceSelf = true): Chip[] {
  if (state.evidence?.length) return state.evidence.map((e) => { const { kind, value } = evidenceOf(e); return { kind, text: `${kind === 'deployment' ? 'deployed to' : kind === 'check' ? 'check passes:' : kind} ${value}${e.undeployed ? ' (for code that never deploys)' : ''}` }; });
  const out: Chip[] = [];
  for (const m of into) {
    if (m.approval) {
      const g = gateText(m, roles, workspaceSelf);
      out.push({ kind: 'gate', text: `approved by ${g.who}` }, { kind: 'gate', text: `the submitter ${g.self === 'never their own' ? 'never approves' : 'may approve'}` });
      continue;
    }
    for (const w of m.who ?? ['author']) {
      const text = w === 'proof' ? 'its commits land' : w === 'author' ? `${m.label ?? 'a move'} by a writer` : `${m.label ?? 'a move'} by ${w === 'lead' ? 'a lead of the space' : w === 'rule' ? 'a rule alone' : w}`;
      if (!out.some((c) => c.text === text)) out.push({ kind: w === 'proof' ? 'proof' : 'person', text });
    }
  }
  return out;
}

export function railSvg(r: RailInput): string {
  const path = r.states.filter((s) => s.class !== 'parked');
  const parked = r.states.filter((s) => s.class === 'parked');
  const index = new Map(path.map((s, i) => [s.id, i]));
  // What puts an item in each stage comes from the stages before it on the path, never from a parked state.
  const chips = path.map((s, i) => chipsFor(s, r.moves.filter((m) => m.to === s.id && index.has(m.from) && index.get(m.from)! < i), r.roles, r.workspaceSelf !== false));
  const xs: number[] = [];
  const colW = (i: number): number => Math.max(width(path[i]!.text), ...chips[i]!.map(chipW));
  let x = 24;
  path.forEach((s, i) => {
    xs.push(x);
    x += colW(i) + GAP;
  });
  const boxW = (i: number): number => width(path[i]!.text);
  const mid = (i: number): number => xs[i]! + boxW(i) / 2;
  const parts: string[] = [];
  const backs = r.moves.filter((m) => index.has(m.from) && index.has(m.to) && index.get(m.to)! < index.get(m.from)!);
  const skips = r.moves.filter((m) => index.has(m.from) && index.has(m.to) && index.get(m.to)! > index.get(m.from)! + 1);
  let stack = 0;
  path.forEach((s, i) => {
    const w = boxW(i);
    const n = r.counts?.[s.id];
    parts.push(`<g class="fl-stage fl-${s.class}"><rect x="${xs[i]}" y="${TOP}" width="${w}" height="${BOX_H}" rx="10"/><text x="${xs[i]! + w / 2}" y="${TOP + 27}" text-anchor="middle">${escapeHtml(s.text)}</text>${n ? `<text class="fl-count" x="${xs[i]! + w - 6}" y="${TOP - 6}" text-anchor="end">${n} here</text>` : ''}</g>`);
    let cy = TOP + BOX_H + 12;
    for (const c of chips[i]!) {
      const text = lines(c.text).map((l, k) => `<tspan x="${xs[i]! + 9}" y="${cy + 15 + k * LINE_H}">${escapeHtml(l)}</tspan>`).join('');
      parts.push(`<g class="fl-chip fl-chip-${escapeHtml(c.kind)}"><rect x="${xs[i]}" y="${cy}" width="${chipW(c)}" height="${chipH(c)}" rx="10"/><text>${text}</text></g>`);
      cy += chipH(c) + 6;
    }
    stack = Math.max(stack, cy);
    if (i > 0) {
      const from = xs[i - 1]! + boxW(i - 1);
      const gate = r.moves.some((m) => m.from === path[i - 1]!.id && m.to === s.id && m.approval);
      parts.push(`<line class="fl-line" x1="${from}" y1="${TOP + BOX_H / 2}" x2="${xs[i]! - 2}" y2="${TOP + BOX_H / 2}" marker-end="url(#fl-arrow)"/>`);
      if (gate) {
        const cx = (from + xs[i]!) / 2;
        const cy2 = TOP + BOX_H / 2;
        parts.push(`<path class="fl-gate" d="M${cx} ${cy2 - 11}L${cx + 11} ${cy2}L${cx} ${cy2 + 11}L${cx - 11} ${cy2}Z"><title>A person approves here</title></path>`);
      }
    }
  });
  const below = stack + 8;
  // A move back leaves its stage on the left, runs under every chip, and comes up in the gap right of the stage it returns to, so it never crosses a chip.
  backs.forEach((m, k) => {
    const f = index.get(m.from)!;
    const t = index.get(m.to)!;
    const a = xs[f]! - GAP / 2 + k * 6;
    const b = xs[t]! + colW(t) + GAP / 2 - k * 6;
    const y = below + 18 + k * 30;
    const low = TOP + BOX_H - 8 - k * 4;
    parts.push(`<path class="fl-back${m.approval ? ' fl-back-gate' : ''}" d="M${xs[f]} ${low}H${a}V${y}H${b}V${low}H${xs[t]! + boxW(t) + 2}" marker-end="url(#fl-arrow)"/><text class="fl-back-label" x="${(a + b) / 2}" y="${y - 5}" text-anchor="middle">${escapeHtml(m.label ?? 'back')}${m.approval ? `, by ${escapeHtml((m.who ?? []).join(' or '))}` : ''}</text>`);
  });
  // A move that skips a stage leaves from the left of its box, clear of the count on its right.
  skips.forEach((m, k) => {
    const a = xs[index.get(m.from)!]! + 14 + k * 6;
    const b = mid(index.get(m.to)!);
    const y = TOP - 24 - k * 18;
    parts.push(`<path class="fl-skip" d="M${a} ${TOP}V${y}H${b}V${TOP - 2}" marker-end="url(#fl-arrow)"/><text class="fl-back-label" x="${(a + b) / 2}" y="${y - 4}" text-anchor="middle">${escapeHtml(m.label ?? 'skip')}</text>`);
  });
  const height = below + 30 + backs.length * 30;
  const end = x - GAP + 24;
  const setAside = `Set aside: ${parked.map((p) => p.text).join(', ')}`;
  const aside = parked.length ? `<text class="fl-parked" x="${end}" y="${TOP + 27}">${escapeHtml(setAside)}</text>` : '';
  const w = end + (parked.length ? width(setAside) : 0);
  const top = skips.length ? 44 + skips.length * 18 : 0;
  // The picture keeps its own size and shrinks only to fit a narrow page; the frame scrolls it on a phone.
  return `<svg class="fl-rail" role="img" aria-label="${escapeHtml(path.map((s) => s.text).join(', then '))}" viewBox="0 ${-top + 24} ${w} ${height + top - 24}" width="${w}" height="${height + top - 24}"><defs><marker id="fl-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10Z" class="fl-arrowhead"/></marker></defs>${parts.join('')}${aside}</svg>`;
}

export const RAIL_CSS = `
.fl-scroll{overflow-x:auto;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);padding:8px 4px}
.fl-rail{display:block;margin:0 auto;font-family:var(--font);font-size:13px;max-width:none;height:auto}
.fl-stage rect{fill:var(--bg);stroke:var(--line2);stroke-width:1.5}
.fl-stage text{fill:var(--ink);font-weight:600}
.fl-in-progress rect{stroke:var(--accent)}
.fl-done rect{fill:var(--ok-bg);stroke:var(--ok-line)}
.fl-done text{fill:var(--ok-ink)}
.fl-count{fill:var(--muted);font-size:12px;font-weight:400}
.fl-chip rect{fill:var(--sunken);stroke:var(--line)}
.fl-chip text{fill:var(--ink2);font-size:12px}
.fl-chip-deployment rect,.fl-chip-release rect,.fl-chip-branch rect{fill:var(--accent-soft);stroke:var(--accent)}
.fl-chip-deployment text,.fl-chip-release text,.fl-chip-branch text{fill:var(--accent-ink)}
.fl-line,.fl-back,.fl-skip{stroke:var(--muted);stroke-width:1.5;fill:none}
.fl-back{stroke-dasharray:5 4}
.fl-back-gate{stroke:var(--warn-ink)}
.fl-skip{stroke:var(--line2)}
.fl-back-label{fill:var(--muted);font-size:12px}
.fl-arrowhead{fill:var(--muted)}
.fl-gate{fill:var(--warn-bg);stroke:var(--warn-ink);stroke-width:1.5}
.fl-chip-gate rect{fill:var(--warn-bg);stroke:var(--warn-line)}
.fl-chip-gate text{fill:var(--warn-ink)}
.fl-parked{fill:var(--muted);font-size:12px}
`;
