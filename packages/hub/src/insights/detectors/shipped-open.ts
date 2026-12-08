/** Work whose commits a release carries, quiet for two days, that nobody reported done (VAN-3067). */
import { daysBetween, type Detector } from '../detector.ts';

/** How many days shipped work may sit open before it is a finding. */
export const SHIPPED_QUIET_DAYS = 2;

export const shippedOpen: Detector = {
  id: 'shipped-open',
  about: 'shipped work nobody closed',
  endsWhenGone: 'reason',
  detect: (f) =>
    f.health.shipped
      .filter((x) => daysBetween(x.last, f.today) >= SHIPPED_QUIET_DAYS)
      .map((x) => ({
        subject: x.key,
        scope: x.scope,
        title: `${x.key} shipped, but nobody closed it`,
        lead: 'A release carries every commit that names it, and nothing has moved it since. Report it done, or say what is still open on it.',
        severity: 'low' as const,
        evidence: [
          { line: `a release carries every commit that names ${x.key}`, address: `${x.key}#links` },
          { line: `last changed on ${x.last}`, address: `${x.key}#history` },
        ],
        facts: { last: x.last },
      })),
};
