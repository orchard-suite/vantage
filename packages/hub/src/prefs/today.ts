/**
 * What a person keeps of Today (VAN-5058 point 4): the widgets they hid,
 * the size they picked for each, and those they show before they apply.
 * The hub places every widget; a kind a later release adds shows at its own
 * size until the person hides it. A kind whose need the person does not
 * meet yet is left off and offered in Customize (VAN-5066 point 2).
 */
import { sizeOf, todayPlace, TODAY_KINDS, WIDGETS, type TodayKind, type TodayPlace, type WidgetSize } from '../widgets/kinds.ts';
import { meets, type Facts } from '../widgets/needs.ts';

/** The prefs schema checks it (prefs/model.ts). */
export interface TodayWidgets {
  readonly hidden: readonly TodayKind[];
  readonly sizes: Readonly<Partial<Record<TodayKind, WidgetSize>>>;
  /** Kinds the person shows before they apply to them. */
  readonly shown: readonly TodayKind[];
}

/** One widget as Today shows it: its kind, its size, and where the hub puts it. */
export interface TodayPick {
  readonly kind: TodayKind;
  readonly size: WidgetSize;
  readonly place: TodayPlace;
}

/** Whether a kind shows on Today for a person: they did not hide it, and it applies to them or they showed it anyway. */
const showsFor = (pref: TodayWidgets, facts: Facts) => (k: TodayKind): boolean => !pref.hidden.includes(k) && (meets(WIDGETS[k].need, facts) || pref.shown.includes(k));

/** The widgets Today shows, in the catalog's order, each at the size the person picked. */
export function todayPicks(pref: TodayWidgets, facts: Facts): TodayPick[] {
  return TODAY_KINDS.filter(showsFor(pref, facts)).map((kind) => {
    const size = sizeOf(kind, pref.sizes[kind]);
    return { kind, size, place: todayPlace(kind, size) };
  });
}

/** The kinds Today leaves off because they do not apply to the person yet, for Customize to offer. */
export const notYet = (pref: TodayWidgets, facts: Facts): TodayKind[] => TODAY_KINDS.filter((k) => !pref.hidden.includes(k) && !showsFor(pref, facts)(k));
