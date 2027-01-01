/**
 * What each value a panel draws means, so every chart says good, worth a
 * look, and bad in the same colors (VAN-5045 point 5). The first that says
 * so wins: the panel's own view (`colors`, by how the value reads), the
 * value's own field or source (`FrameColumn.means`, a series' own paint),
 * then the words every chart shares (`render/src/chart/meaning.ts`). A
 * value none of them names stays in a series color. Pure.
 */
import { meant, shaded, wordMeaning, type ChartSeries, type Light, type Meaning } from '@vantage/render/chart';
import { cellText, type FrameColumn, type FrameSeries } from './frame.ts';
import { TONES, type Tone } from './names.ts';
import type { PanelView } from './spec.ts';
import { TONE_LIGHT } from './tells.ts';

/** The family each color an Orrery field gives a value is drawn in, where the color only tells values apart. */
const FIELD_PAINT: Readonly<Record<string, string>> = { green: 'emerald', yellow: 'amber', red: 'red', blue: 'blue', turquoise: 'teal', lime: 'lime', orange: 'orange', pink: 'pink', purple: 'violet', brown: 'brown', grey: 'slate' };
/** The light each color says in a field that judges its values. */
const FIELD_LIGHT: Readonly<Record<string, Light>> = { green: 'ok', yellow: 'look', orange: 'look', red: 'off' };

/**
 * A field's colors by value, as what each value means, keyed by how the
 * value reads (`true` is Yes). A field that colors its values only green,
 * yellow, orange, red, and grey judges them, so those colors are lights. A
 * field that uses any other color tells its values apart (a client, a
 * vendor), so its red is a red and never a fault. A color not known here
 * says nothing.
 */
export function meansOf(colors: Readonly<Record<string, string>> | undefined): Pick<FrameColumn, 'means'> {
  const given = Object.entries(colors ?? {}).filter(([, color]) => FIELD_PAINT[color]);
  const used = new Set(given.map(([, color]) => color));
  const judges = [...used].every((color) => FIELD_LIGHT[color] || color === 'grey');
  const meaning = (color: string): Meaning => {
    const paint = `var(--path-${FIELD_PAINT[color]})`;
    const light = judges ? FIELD_LIGHT[color] : undefined;
    if (!light) return { paint };
    // A field with both a yellow and an orange means two steps of warning, so they stay two colors.
    return color === 'orange' && used.has('yellow') ? { paint, light } : meant(light);
  };
  const said = given.map(([value, color]) => [cellText(value === 'true' ? true : value === 'false' ? false : value), meaning(color)] as const);
  return said.length ? { means: Object.fromEntries(said) } : {};
}

/** A column whose values the view gave words of its own: each keeps what it meant before, by its field or by its word. */
export function renamedMeans(c: FrameColumn, words: Readonly<Record<string, string>>): FrameColumn {
  const meant = { ...Object.fromEntries(Object.keys(words).flatMap((w) => (wordMeaning(w) ? [[w, wordMeaning(w)!]] : []))), ...c.means };
  const kept = Object.entries(meant).map(([value, m]) => [words[value] ?? value, m] as const);
  return kept.length ? { ...c, means: Object.fromEntries(kept) } : c;
}

/** What a color the view names means: a tone's meaning, or a hex color with none. */
const chosen = (color: string): Meaning => ((TONES as readonly string[]).includes(color) ? meant(TONE_LIGHT[color as Tone]) : { paint: color });

/** What a value means, by how it reads: what the view says of it, its column, its source's own series, then its word. */
export const meaningOf = (name: string, v: PanelView, c?: FrameColumn, own?: FrameSeries): Meaning | undefined => {
  const color = v.colors?.[name];
  return color !== undefined ? chosen(color) : (c?.means?.[name] ?? (own ? { paint: own.paint } : wordMeaning(name)));
};

/** Each series in the color of what it means, where it means something; a second of one meaning is a lighter shade. */
export function painted(series: readonly ChartSeries[], v: PanelView, c?: FrameColumn, own?: readonly FrameSeries[]): ChartSeries[] {
  const means = shaded(series.map((s) => meaningOf(s.name, v, c, own?.find((x) => x.name === s.name))));
  return series.map((s, i) => ({ ...s, ...means[i] }));
}

/** Each series in the color the view gives it, and no other: a trend's series are named for things, and a thing's name says nothing of how it does. */
export const chosenOnly = (series: readonly ChartSeries[], v: PanelView): ChartSeries[] => series.map((s) => (v.colors?.[s.name] ? { ...s, ...chosen(v.colors[s.name]!) } : s));

/**
 * What each label means, for a chart that draws a mark for each label: a
 * slice, or a bar of one series. A bar stands over its own name, so bars of
 * one meaning share one color, and a series that says what all its bars
 * mean gives way only to what the view says of a label.
 */
export function labelMeans(labels: readonly string[], v: PanelView, c: FrameColumn | undefined, round: boolean, said: boolean): (Meaning | undefined)[] | undefined {
  const means = labels.map((l) => (said && v.colors?.[l] === undefined ? undefined : meaningOf(l, v, c)));
  return means.some(Boolean) ? (round ? shaded(means) : means) : undefined;
}
