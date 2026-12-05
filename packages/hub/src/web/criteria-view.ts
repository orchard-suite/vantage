/**
 * An item's criteria (VAN-0007): how many of its Done when are met, as a
 * heading says it, and the styles of the list the app draws.
 */
import type { Criterion } from '../tracking/criteria.ts';

/** How many of a list are met, as a heading says it. */
export const metWords = (list: readonly Criterion[]): string => {
  const n = list.filter((c) => c.tick).length;
  return n === list.length ? `all ${n} met` : `${n} of ${list.length} met`;
};

export const CRITERIA_CSS = `
.crit-list{list-style:none;margin:0 0 10px;padding:0;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.crit{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;padding:8px 12px;border-top:1px solid var(--line)}
.crit:first-child{border-top:0}
.crit-mark{flex:none;display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border:1px solid var(--line2);border-radius:var(--r-2xs);color:var(--ok-ink)}
.crit.met .crit-mark{border-color:var(--ok-line);background:var(--ok-bg)}
.crit-t{flex:1 1 260px;min-width:0}
.crit-ev{color:var(--muted);font-size:var(--fs-s);overflow-wrap:anywhere}
.crit-tick{flex-basis:100%}
.crit-tick summary{cursor:pointer;color:var(--muted);font-size:var(--fs-s)}
.work-tick{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:6px}
.work-tick .field{height:30px}
.work-tick [name=value]{flex:1;min-width:min(220px,100%)}
`;
