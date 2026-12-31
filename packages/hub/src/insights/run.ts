/**
 * Running the detectors (VAN-3032). A write that lands an event queues a
 * run for its organization (queue.ts); the nightly net runs them again and reports what it raised that no
 * event did, which is what only time can show (a quiet item, a ticket held
 * too long) or a run the events missed.
 */
import type { AppContext } from '../context.ts';
import { DETECTORS, RETIRED } from './detectors/index.ts';
import type { Detector } from './detector.ts';
import { gatherFacts } from './facts.ts';
import { raiseFindings } from './raise.ts';
import { refreshPages } from '../pages/fresh.ts';
import { refreshEstate } from '../estate/refresh.ts';
import { refreshFacts } from '../analytics/count.ts';
import { endGone, endRetired } from './insight.ts';
import { judgeFinders, switchedOff } from './score.ts';

export type RunBy = 'event' | 'net';

/** Runs every detector over the organization's facts now and raises what they find. */
export async function runDetectors(ctx: AppContext, orgId: string, by: RunBy, detectors: readonly Detector[] = DETECTORS, now = new Date()): Promise<{ findings: number; raised: string[] }> {
  // The counted facts come up to the log first (VAN-3081); the nightly net recounts the last weeks whole.
  await refreshFacts(ctx.db, orgId, { net: by === 'net', now });
  // Whether each page is still right is brought up to now, so a stale one is found in this run (VAN-3047).
  await refreshPages(ctx, orgId, now);
  // What each space's estate lacks is worked out from that, for its page and its dark spots (VAN-0004).
  await refreshEstate(ctx, orgId, by === 'net');
  const facts = await gatherFacts(ctx.db, orgId, now);
  let findings = 0;
  const raised: string[] = [];
  // A finder people keep leaving is turned off first, so it raises nothing more (VAN-3195).
  const turned = await judgeFinders(ctx, orgId, detectors, now);
  if (turned.length) ctx.log.info('insights.turned-off', { orgId, turned });
  const off = await switchedOff(ctx.db, orgId);
  for (const d of detectors) {
    if (off.has(d.id)) continue;
    const found = d.detect(facts);
    findings += found.length;
    raised.push(...(await raiseFindings(ctx, orgId, d, found, by, now)));
    if (d.endsWhenGone) {
      const ended = await endGone(ctx, orgId, d, new Set(found.map((f) => f.subject)));
      if (ended.length) ctx.log.info('insights.ended', { orgId, detector: d.id, ended });
    }
  }
  // A full run also ends what a retired detector left open.
  if (detectors === DETECTORS) {
    const retired = await endRetired(ctx, orgId, RETIRED);
    if (retired.length) ctx.log.info('insights.retired', { orgId, ended: retired });
  }
  if (by === 'net' && raised.length) ctx.log.warn('insights.net.found', { orgId, raised, note: 'raised by the nightly net, not after an event' });
  ctx.log.info('insights.run', { orgId, by, findings, raised: raised.length });
  return { findings, raised };
}
