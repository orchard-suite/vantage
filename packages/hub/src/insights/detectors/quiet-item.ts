/** An item under way with no event for two weeks: nobody moved it, noted it, or ran on it. Its fact is the day of its last event. */
import { daysBetween, type Detector } from '../detector.ts';

/** How many days an item under way may go without an event. */
export const QUIET_DAYS = 14;

export const quietItem: Detector = {
  id: 'quiet-item',
  about: 'an item under way has had no event for two weeks',
  detect(f) {
    return f.underWay
      .filter((x) => daysBetween(x.last, f.today) > QUIET_DAYS)
      .map((x) => {
        const days = daysBetween(x.last, f.today);
        return {
          subject: x.key,
          scope: x.scope,
          title: `${x.key} has been ${x.state} with no event for ${days} days`,
          severity: days > QUIET_DAYS * 2 ? ('medium' as const) : ('low' as const),
          evidence: [{ line: `last event ${x.last}`, address: `${x.key}#history` }],
          facts: { last: x.last },
        };
      });
  },
};
