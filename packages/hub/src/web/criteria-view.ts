/**
 * An item's criteria (VAN-0007): how many of its Done when are met, as a
 * heading says it, and the styles of the list the app draws.
 */

export const CRITERIA_CSS = `
.crit-h{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;margin:0 0 10px}
.item-sec .crit-h h2{margin:0}
.crit-h .ct{color:var(--muted);font-size:var(--fs-s)}
.crit-sealed>summary{list-style:none;cursor:pointer}
.crit-sealed>summary::-webkit-details-marker{display:none}
.crit-sealed:not([open])>summary{margin:0}
.crit-sealed .crit-open{margin-left:auto;color:var(--muted);font-size:var(--fs-s)}
.crit-meter{display:inline-flex;gap:3px}
.crit-meter i{width:18px;height:6px;border-radius:var(--r-pill);background:var(--line2)}
.crit-meter i[data-met]{background:var(--ok-ink)}
.crit-b{display:flex;flex-direction:column;align-items:flex-start;gap:3px;flex:1 1 260px;min-width:0}
.crit-b>.crit-t{flex:none}
.crit-proof{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px}
.crit-list{list-style:none;margin:0 0 10px;padding:0;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.crit{display:flex;flex-wrap:wrap;align-items:flex-start;gap:4px 10px;padding:8px 12px;border-top:1px solid var(--line)}
.crit:first-child{border-top:0}
.crit-mark{flex:none;margin-top:1px;display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border:1px solid var(--line2);border-radius:var(--r-2xs);color:var(--ok-ink)}
.crit.met .crit-mark{border-color:var(--ok-line);background:var(--ok-bg)}
.crit-t{flex:1 1 260px;min-width:0}
.crit-ev{color:var(--muted);font-size:var(--fs-s);overflow-wrap:anywhere}
.crit-pic{flex-basis:100%;display:block;max-width:min(480px,100%)}
.crit-pic img{display:block;max-width:100%;max-height:320px;border:1px solid var(--line);border-radius:var(--r-s)}
.crit-tick{flex-basis:100%}
.crit-tick summary{cursor:pointer;color:var(--muted);font-size:var(--fs-s)}
.work-tick{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:6px}
.work-tick .field{height:30px}
.work-tick [name=value]{flex:1;min-width:min(220px,100%)}
`;
