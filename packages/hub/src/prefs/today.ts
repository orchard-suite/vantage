/**
 * What a person keeps of Today (VAN-5058 point 4): the widgets they hid,
 * and the size they picked for each. The hub places every widget; a kind a
 * later release adds shows at its own size until the person hides it.
 */
import { sizeOf, todayPlace, TODAY_KINDS, type TodayKind, type TodayPlace, type WidgetSize } from '../widgets/kinds.ts';

/** The prefs schema checks it (prefs/model.ts). */
export interface TodayWidgets {
  readonly hidden: readonly TodayKind[];
  readonly sizes: Readonly<Partial<Record<TodayKind, WidgetSize>>>;
}

/** One widget as Today shows it: its kind, its size, and where the hub puts it. */
export interface TodayPick {
  readonly kind: TodayKind;
  readonly size: WidgetSize;
  readonly place: TodayPlace;
}

/** The widgets Today shows, in the catalog's order, each at the size the person picked; those they hid left out. */
export function todayPicks(pref: TodayWidgets): TodayPick[] {
  return TODAY_KINDS.filter((k) => !pref.hidden.includes(k)).map((kind) => {
    const size = sizeOf(kind, pref.sizes[kind]);
    return { kind, size, place: todayPlace(kind, size) };
  });
}
