/** The assistant Sprout stands in for: how many seats of it are still held and what each costs, as an admin wrote it. */
import type { SeatSettings } from '../../sprout/settings.ts';
import { SETTINGS } from '../sprout-console/page-kit.ts';
import type { PaneModel } from './shape.ts';

export function seatsOf(seat: SeatSettings | undefined, acts: boolean): PaneModel['seats'] {
  const held = seat?.bought === undefined ? undefined : Math.max(0, seat.bought - (seat.not_renewed ?? 0));
  return {
    ...(seat?.name ? { name: seat.name } : {}),
    ...(seat?.usd_month === undefined ? {} : { price: seat.usd_month }),
    ...(held === undefined ? {} : { held }),
    ...(acts
      ? {
          form: {
            kind: 'form' as const,
            label: held === undefined ? 'Write what you hold' : 'Change',
            form: {
              says: 'The hub cannot see what you bought, so an admin writes it here.',
              method: 'PATCH' as const,
              url: SETTINGS,
              into: 'seat',
              base: { ...seat },
              fields: [
                { kind: 'text' as const, id: 'name', label: 'The assistant you bought', max: 100, ...(seat?.name ? { value: seat.name } : {}) },
                { kind: 'number' as const, id: 'usd_month', label: 'One seat a month', unit: '$', min: 1, step: 0.01, ...(seat?.usd_month === undefined ? {} : { value: seat.usd_month }) },
                { kind: 'number' as const, id: 'bought', label: 'Seats you bought', min: 0, step: 1, ...(seat?.bought === undefined ? {} : { value: seat.bought }) },
                { kind: 'number' as const, id: 'not_renewed', label: 'Seats you let go since', min: 0, step: 1, value: seat?.not_renewed ?? 0 },
              ],
              save: 'Save',
            },
          },
        }
      : {}),
  };
}
