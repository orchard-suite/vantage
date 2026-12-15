/**
 * Places a slide's items and keeps what does not fit (VAN-3033): text
 * wrapped in the slide's face, and the problem that says what to cut.
 */
import type { SlideItem, SlideProblem, SlideTextRole, SlideTone } from './slide-types.ts';
import { wrapText, type FontMetrics, type FontWeight, type WrappedText } from './text/measure.ts';

export const UNBOUNDED = Number.MAX_SAFE_INTEGER;

export class Placer {
  readonly items: SlideItem[] = [];
  readonly problems: SlideProblem[] = [];

  constructor(private readonly fonts: FontMetrics) {}

  /** Text wrapped in the slide's face. */
  fit(text: string, size: number, weight: FontWeight, width: number, lines: number, line: number): WrappedText {
    return wrapText(text, size, weight, width, lines, line, this.fonts);
  }

  text(x: number, y: number, text: WrappedText, size: number, weight: FontWeight, tone: SlideTone, anchor: 'start' | 'middle' | 'end' = 'start', role?: SlideTextRole, number?: number): number {
    this.items.push({ kind: 'text', x, y, text, size, weight, tone, anchor, ...(role ? { role } : {}), ...(number !== undefined ? { number } : {}) });
    return text.height;
  }

  /** Text wrapped to a width; past `lines`, the slide is told what to cut. */
  wrap(what: string, text: string, size: number, weight: FontWeight, width: number, line: number, lines: number): WrappedText {
    const full = this.fit(text, size, weight, width, UNBOUNDED, line);
    if (full.lines.length > lines) this.over(what, text, lines / full.lines.length);
    return full.lines.length > lines ? this.fit(text, size, weight, width, lines, line) : full;
  }

  /** Text that takes more room than it has. `kept` is the share that fits. */
  over(what: string, text: string, kept: number): void {
    const words = text.split(/\s+/).filter(Boolean).length;
    const cut = Math.max(1, Math.ceil(words * (1 - kept)));
    this.problems.push({ code: 'slide-overflow', message: `the ${what} does not fit; cut about ${cut} of its ${words} words`, cut });
  }

  crowded(what: string, has: number, max: number): void {
    this.problems.push({ code: 'slide-crowded', message: `the slide has ${has} ${what}, and its layout holds ${max}; split it into two slides` });
  }
}

/** Lines that fit a height, at a line height. */
export function linesIn(height: number, size: number, line: number): number {
  return Math.max(1, Math.floor(height / (size * line)));
}
