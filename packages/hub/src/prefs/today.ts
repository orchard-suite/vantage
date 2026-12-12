/**
 * Today's sections (VAN-5044 point 1), in the order a person reads them by
 * default: Your day first, as a strip above the asks (VAN-5056). Each person orders them and hides any (`today.sections`); a
 * section a later release adds shows at its default place.
 */
export const TODAY_SECTIONS = ['day', 'asks', 'ask', 'programs', 'goals', 'agents', 'upkeep', 'shipped'] as const;
export type TodaySection = (typeof TODAY_SECTIONS)[number];

/** Each section's name, as Arrange this page lists it. */
export const SECTION_WORD: Readonly<Record<TodaySection, string>> = { asks: 'Clear these first', day: 'Your day', ask: 'Ask Sprout', programs: 'Your programs', goals: 'Goals', agents: 'Your agents', upkeep: 'Tidy up', shipped: 'Shipped today' };

/** What a person keeps: the sections they placed, in order, and those they hid. The prefs schema checks it (prefs/model.ts). */
export interface TodaySections {
  readonly order: readonly TodaySection[];
  readonly hidden: readonly TodaySection[];
}

/** The sections to show, in the person's order: those they placed first, then any they never placed, at their default place; hidden ones left out. */
export function sectionsOf(pref: TodaySections): TodaySection[] {
  const placed = [...new Set(pref.order)];
  const rest = TODAY_SECTIONS.filter((s) => !placed.includes(s));
  return [...placed, ...rest].filter((s) => !pref.hidden.includes(s));
}
