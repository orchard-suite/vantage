/**
 * A size that no longer fits one sitting (VAN-0007): most of a kind's
 * items of one size, finished lately in one scope, took more than one
 * run. Its act is to split items of that size, or to change what the
 * size means there.
 */
import { listAddress } from '../../text/address.ts';
import type { Detector, Finding } from '../detector.ts';
import { overruns, SIZE_DAYS } from '../../tracking/size-scale.ts';

export const sizeOverrun: Detector = {
  id: 'size-overrun',
  about: 'most items of one size take more than one run',
  detect(f) {
    const out: Finding[] = [];
    for (const s of f.sizes) {
      if (!overruns(s.finished, s.over)) continue;
      const share = s.over / s.finished;
      out.push({
        subject: `${s.scope ?? ''}:${s.kind}:${s.size}`,
        scope: s.scope,
        title: `${s.over} of ${s.finished} items in ${s.name} sized ${s.size} took an agent more than one try`,
        lead: `A size promises one sitting, and this one no longer fits it here. Split items of size ${s.size}, or change what the size means.`,
        severity: share >= 0.75 ? 'medium' : 'low',
        evidence: [
          { line: `${s.over} of ${s.finished} finished in the last ${SIZE_DAYS} days took more than one run`, address: `${listAddress(s.kind)}#sizes` },
          ...s.worst.map((w) => ({ line: `${w.key} took ${w.runs} runs`, address: `${w.key}#runs` })),
        ],
        // A tenth of the share is the drift that counts; a dismissed one comes back only past it.
        facts: { kind: s.kind, size: s.size, share: Math.floor(share * 10) },
      });
    }
    return out;
  },
  endsWhenGone: 'reason',
};
