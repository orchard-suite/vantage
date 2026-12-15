/**
 * The styles of the agents on an item's page (VAN-3065): the reader's move,
 * the live strip, the runs panel, the hand menu, and the delegation. The
 * app draws them (app/src/views/item-runs.tsx).
 */
export const RUNS_CSS = `
.run-say{display:flex;flex-direction:column;gap:8px;align-items:flex-start;margin:10px 0 0}
.run-say .field{width:100%;max-width:640px}
.item-runs .run-round{border-top:1px solid var(--line);padding-top:10px;margin-top:10px}
.item-runs .run-round:first-of-type{border-top:0;margin-top:0}
.run-head{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:0 0 6px}
.run-head span{color:var(--muted)}
.run-steps,.run-evidence{list-style:none;margin:0 0 8px;padding:0;display:grid;gap:4px}
.run-steps li,.run-evidence li{display:flex;flex-wrap:wrap;gap:8px;align-items:baseline;padding-left:14px;position:relative}
.run-steps li::before,.run-evidence li::before{content:'';position:absolute;left:0;top:.55em;width:7px;height:7px;border-radius:50%;background:var(--muted)}
.run-steps small,.run-evidence small{color:var(--muted)}
.run-ok::before{background:var(--ok-ink)!important}
.run-bad::before{background:var(--bad-ink)!important}
.run-now::before{background:var(--accent)!important}
.run-end{display:flex;flex-wrap:wrap;gap:8px;margin:6px 0}
.run-summary{min-width:0;overflow-wrap:anywhere;color:var(--ink2);margin:0 0 8px}
.run-summary>:first-child{margin-top:0}.run-summary>:last-child{margin-bottom:0}
.run-links{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.ym{margin:0 0 20px;padding:18px 20px;border:1px solid var(--accent);border-radius:var(--r-xl);background:linear-gradient(180deg,var(--accent-soft),var(--panel) 75%);display:flex;flex-direction:column;gap:12px}
.ym-top{margin:0;display:flex;align-items:center;gap:8px;font:600 12px var(--font);letter-spacing:.04em;text-transform:uppercase;color:var(--accent-ink)}
.ym-top::before{content:'';width:8px;height:8px;border-radius:50%;background:var(--accent);box-shadow:0 0 0 4px var(--accent-soft)}
.ym h2{margin:0;font:600 var(--fs-xl)/1.4 var(--font);color:var(--ink);max-width:80ch}
.ym-ask{font:var(--fs-l)/1.5 var(--font);color:var(--ink);max-width:80ch;min-width:0;overflow-wrap:anywhere}
.ym-ask>*{margin:0 0 10px}.ym-ask>:last-child{margin-bottom:0}
.ym-ask strong{font-weight:600}
.ym-ask a{color:var(--accent-ink);text-decoration:underline;text-underline-offset:2px}
.ym-why{margin:0;color:var(--ink2)}
.ym-result{padding:12px 14px;border-radius:var(--r-l);background:var(--panel);border:1px solid var(--line2);display:grid;gap:10px;min-width:0}
.ym-result>*{margin:0}
.ym-lh{margin:0;font:600 var(--fs-xs) var(--font);letter-spacing:.04em;text-transform:uppercase;color:var(--muted)}
.ym-left{margin:0;padding:10px 12px;border-radius:var(--r-l);background:var(--sunken);border:1px solid var(--line2);display:grid;gap:8px}
.ym-left ul{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.ym-left li{display:flex;gap:10px;align-items:flex-start;color:var(--ink2)}
.ym-o{flex:none;width:14px;height:14px;margin-top:.2em;border-radius:50%;border:1.5px solid var(--muted)}
.ym-acts{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-start}
.ym-say{flex-basis:100%}
.ym-say[open]>summary{margin-bottom:8px}
.ym-say>summary{list-style:none;width:max-content}
.ym-say>summary::-webkit-details-marker{display:none}
.ym-acts>.ym-say:not([open]){flex-basis:auto}
.run-acts{display:flex;flex-wrap:wrap;gap:6px}
.run-earlier summary{cursor:pointer;display:flex;gap:6px;align-items:center;margin-top:10px}
.run-acted{color:var(--muted)}
.item-live{display:flex;flex-direction:column;gap:6px;margin-bottom:12px}
.run-step{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0;color:var(--muted)}
.run-pips{display:inline-flex;gap:3px}
.run-pips span{width:8px;height:8px;border-radius:50%;background:var(--line)}
.run-pips .d{background:var(--ok-ink)}
.run-pips .c{background:var(--accent)}
.aw{margin:0 0 20px;padding:16px 20px;border:1px solid var(--line2);border-radius:var(--r-xl);background:var(--panel);display:flex;flex-direction:column;gap:10px}
.aw.stuck{border-color:var(--warn-line);background:var(--warn-bg)}
.aw-top{margin:0;font:600 12px var(--font);letter-spacing:.04em;text-transform:uppercase;color:var(--ink2)}
.aw.stuck .aw-top{color:var(--warn-ink)}
.aw .item-live{margin:0}
.aw-order{display:grid;gap:8px}
.aw-says{margin:0;color:var(--ink);max-width:80ch}
.aw-says a{color:var(--accent-ink);text-decoration:underline;text-underline-offset:2px}
.aw-fixes{margin:0;padding-left:18px;display:grid;gap:6px;color:var(--ink2);max-width:80ch}
.aw-fixes code{font:var(--fs-s) var(--mono);padding:1px 5px;border-radius:var(--r-xs);background:var(--sunken)}
.aw-acts{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.aw-steps{margin:0;padding-left:18px;display:grid;gap:6px;color:var(--ink);max-width:80ch}
.aw-steps a{color:var(--accent-ink);text-decoration:underline;text-underline-offset:2px}
.item-deleg{display:flex;flex-direction:column;gap:6px}
.item-deleg p{margin:0}
.deleg-acts{display:flex;flex-wrap:wrap;gap:4px}
.deleg-acts.no .chip{text-decoration:line-through}
`;
