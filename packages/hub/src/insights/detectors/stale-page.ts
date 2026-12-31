/**
 * A page that is out of date (VAN-3047): the code under it changed, a
 * record it cites was superseded, an item it names ended, a thing it shows
 * is gone, or nobody confirmed it within its window. One item per page,
 * for the person who keeps it, and for their agents where they let them
 * propose. A person holds a few at a time, the longest out of date first.
 * Once the page is fresh again, the hub ends the item itself.
 */
import type { Detector, Finding } from '../detector.ts';
import type { StalePage } from '../../pages/stale-pages.ts';
import { pageSubject, stalePageFacts } from '../../pages/stale-pages.ts';
import { reasonLine, STALE_PAGE } from '../../pages/read.ts';
import { dayOf } from '../../day.ts';

/** How many a person holds at once. */
export const PAGES_EACH = 10;

/** Where to read what one reason is about. */
const where = (x: StalePage, r: StalePage['reasons'][number]): string => (r.kind === 'code' ? `${x.address}/stale` : r.kind === 'embed' ? x.address : (r.now && r.kind === 'record' ? r.now : r.what));

function found(x: StalePage): Finding {
  const n = x.reasons.length + (x.ranOut ? 1 : 0);
  const change = JSON.stringify({ id: 'c1', do: 'page', page: x.address, edits: [{ in: 'pages/<page>.md', old: '<exact words now>', new: '<words that are right>' }] });
  return {
    subject: pageSubject(x.id),
    scope: x.scope,
    title: `${x.title} is out of date`,
    lead: `${n === 1 ? 'One thing' : `${n} things`} changed under [${x.title.replace(/[[\]]/g, '')}](/w/${x.address}) since someone last confirmed it. Read it, fix what is wrong, and confirm it.`,
    severity: x.reasons.length ? 'medium' : 'low',
    evidence: [
      ...x.reasons.map((r) => ({ line: `${reasonLine(r)}, ${dayOf(r.at)}`, address: where(x, r) })),
      ...(x.ranOut ? [{ line: `Nobody confirmed it before its window ended on ${x.ranOut}`, address: x.address }] : []),
    ],
    facts: { page: x.address, ...stalePageFacts(x) },
    owner: x.owner,
    agents: x.agents,
    home: { workspaceId: x.workspaceId, apart: x.apart },
    acts: [
      `An agent reads the page and what changed, then files one proposal that links \`came-from\` this item, with \`owner: me\`, the reasons as its evidence, and this change (guide#keeping-a-page). Leave \`edits\` out when the page is still right.`,
      `\`${change}\``,
      'Its owner accepts it in one act: the page changes, and it is confirmed. Or its owner confirms the page on the page itself.',
    ],
  };
}

export const stalePage: Detector = {
  id: STALE_PAGE,
  about: 'a page is out of date',
  endsWhenGone: 'reason',
  detect(f) {
    const held = new Map<string, number>();
    return f.stalePages.flatMap((x) => {
      const n = (held.get(x.owner) ?? 0) + 1;
      held.set(x.owner, n);
      return n > PAGES_EACH ? [] : [found(x)];
    });
  },
};
