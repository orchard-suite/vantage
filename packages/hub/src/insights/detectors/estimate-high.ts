/**
 * Estimates that run high (VAN-3124): over a kind's items finished
 * lately in one scope, the estimates agents sent with their claims ran,
 * at the median, more than ESTIMATE_HIGH times the real time. Its act is
 * to estimate from the measured agent time in `<KIND>#sizes`.
 */
import { listAddress } from '../../text/address.ts';
import type { Detector, Finding } from '../detector.ts';
import { ESTIMATE_HIGH, estimatesHigh, SIZE_DAYS, timesText } from '../../tracking/size-scale.ts';

export const estimateHigh: Detector = {
  id: 'estimate-high',
  about: `estimates run more than ${ESTIMATE_HIGH} times the real time`,
  detect(f) {
    const out: Finding[] = [];
    for (const e of f.estimates) {
      if (!estimatesHigh(e.scored, e.ratio)) continue;
      out.push({
        subject: `${e.scope ?? ''}:${e.kind}`,
        scope: e.scope,
        title: `Estimates in ${e.name} ran ${timesText(e.ratio)} the time the work really took`,
        lead: `Agents here guess high. Read ${listAddress(e.kind)}#sizes and quote the agent time measured for the size, not a guess.`,
        severity: e.ratio >= ESTIMATE_HIGH * 2 ? 'medium' : 'low',
        evidence: [
          { line: `the median of ${e.scored} scored items finished in the last ${SIZE_DAYS} days`, address: `${listAddress(e.kind)}#sizes` },
          ...e.worst.map((w) => ({ line: `${w.key} was estimated at ${timesText(w.ratio)} its real time`, address: `${w.key}#history` })),
        ],
        // A whole multiple is the drift that counts; a dismissed one comes back only past it.
        facts: { kind: e.kind, ratio: Math.floor(e.ratio) },
      });
    }
    return out;
  },
  endsWhenGone: 'reason',
};
