/**
 * An item's criteria (VAN-0007): each line of its Done when as a page
 * draws it, and the styles of the list. A line and its evidence are one
 * line of Markdown each, so a link in either is a link on every page that
 * lists them.
 */
import type { KeyLinks } from '@vantage/model';
import { renderLine } from '@vantage/render';
import { plainText } from '../decisions/lead.ts';
import { calendarDay, dayOf } from '../day.ts';
import { evidenceText, lineHow, lineWords, pictureSrc, type Criterion, type TickEvidence } from '../tracking/criteria.ts';
import type { Prose } from './desk-stage-model.ts';

/** A line of a Done when as a page draws it. */
export interface LineView {
  readonly n: number;
  /** Its words alone, for a place that draws no links, such as a menu. */
  readonly text: string;
  readonly line: Prose;
  /** For an open line only a picture meets: its words without the mark that says so. */
  readonly pictured?: Prose;
  /** What met it, and the day; absent while it is open. */
  readonly met?: Prose;
  readonly picture?: { readonly src: string; readonly name: string };
}

/** One line of Markdown as a page draws it; a key links where `links` names it. */
export const lineProse = (markdown: string, links: KeyLinks = new Map()): Prose => ({ html: renderLine(markdown, links) });

/** What met a line, as a page says it: a commit by its link, where it has one. */
function proofText(e: TickEvidence): string {
  const at = 'commit' in e ? /^([\w.-]+(?:\/[\w.-]+)+)@([0-9a-f]{7,40})$/.exec(e.commit) : null;
  return at ? `Proven by [a commit](https://${at[1]}/commit/${at[2]})` : evidenceText(e);
}

/** A criterion as a page draws it. */
export function lineView(key: string, c: Criterion, links?: KeyLinks): LineView {
  const e = c.tick?.evidence;
  return {
    n: c.n,
    text: plainText(c.text),
    line: lineProse(c.md ?? c.text, links),
    ...(!c.tick && lineHow(c.text).how === 'picture' ? { pictured: lineProse(lineWords(c.md ?? c.text), links) } : {}),
    ...(c.tick && e ? { met: lineProse(`${proofText(e).replace(/\.$/, '')}, ${calendarDay(dayOf(c.tick.at))}`, links) } : {}),
    ...(e && 'picture' in e ? { picture: { src: pictureSrc(key, e)!, name: e.name } } : {}),
  };
}

export const CRITERIA_CSS = `
.crit-list{list-style:none;margin:0 0 10px;padding:0;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.crit{display:flex;flex-wrap:wrap;align-items:flex-start;gap:4px 10px;padding:8px 12px;border-top:1px solid var(--line)}
.crit:first-child{border-top:0}
.crit-mark{flex:none;margin-top:1px;display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border:1px solid var(--line2);border-radius:var(--r-2xs);color:var(--ok-ink)}
.crit.met .crit-mark{border-color:var(--ok-line);background:var(--ok-bg)}
.crit-t{flex:1 1 260px;min-width:0}
.crit-ev{color:var(--muted);font-size:var(--fs-s);overflow-wrap:anywhere}
.crit-pic{flex-basis:100%;display:block;max-width:min(480px,100%)}
.crit-pic img{display:block;max-width:100%;max-height:320px;border:1px solid var(--line);border-radius:var(--r-s)}
.work-tick{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:6px}
.work-tick .field{height:30px}
.work-tick [name=value]{flex:1;min-width:min(220px,100%)}
.work-tick-proof{display:inline-flex;align-items:center;gap:6px;color:var(--muted);font-size:var(--fs-s)}
`;
