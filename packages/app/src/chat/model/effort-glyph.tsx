// upstream: t3code model.effort@5860bfcc94085d5f1496f85ad251960f8606aa6e
/** Rising bars on whole pixels, so they stay sharp on 1x displays. Color follows the text. */

const GLYPH_HEIGHT = 14;
/** Bars stop this far above the box's bottom, which puts their flat base on the text baseline. */
const BASELINE_INSET = 2;
const STEP = 4;

/** Bar heights that rise by one whole-pixel step, from about half height up to `maxBar`. */
export function effortBarHeights(count: number, maxBar: number): number[] {
  // Rounding each bar separately mixes 1px and 2px steps, so round the step once.
  const step = Math.max(1, Math.round(maxBar / 2 / Math.max(count - 1, 1)));
  return Array.from({ length: count }, (_, index) => maxBar - (count - 1 - index) * step);
}

export function EffortGlyph({ count, filled }: { readonly count: number; readonly filled: number }) {
  const width = STEP * count - 2;
  const maxBar = GLYPH_HEIGHT - BASELINE_INSET;
  return (
    <svg aria-hidden="true" width={width} height={GLYPH_HEIGHT} viewBox={`0 0 ${width} ${GLYPH_HEIGHT}`} style={{ width, height: GLYPH_HEIGHT }} className="shrink-0 text-current" data-composer-effort-glyph>
      {effortBarHeights(count, maxBar).map((barHeight, index) => (
        <rect key={index} x={index * STEP} y={maxBar - barHeight} width={2} height={barHeight} fill="currentColor" opacity={index < filled ? 1 : 0.4} />
      ))}
    </svg>
  );
}
