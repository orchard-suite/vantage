/** The People and agents room's own parts: people as rows of facts, agents and teams as cards with their tokens, permissions, and members. */
export const PEOPLE_CSS = `
.pa .vtabs-at{margin:4px 0 14px}
.pa-filters{display:flex;flex-wrap:wrap;gap:6px}
.pa-filters .chip{text-decoration:none;height:26px}
.pa-filters .chip[aria-current=page]{background:var(--press);color:var(--ink);border-color:var(--line2)}
.pa-list,.pa-agents{list-style:none;margin:0;padding:0;display:flex;flex-direction:column}
.pa-list{border-radius:var(--r-l);background:var(--panel);box-shadow:var(--shadow);overflow:hidden}
.pa-person{display:grid;grid-template-columns:minmax(200px,1.4fr) minmax(160px,1fr) minmax(200px,1.4fr) 120px;gap:12px;align-items:center;padding:10px 16px;border-bottom:1px solid var(--line)}
.pa-person:last-child{border-bottom:0}
.pa-who{display:flex;flex-direction:column;min-width:0}
.pa-who b{font-size:var(--fs-m);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pa-who small,.pa-facts small,.pa-since,.pa-team>div>small{color:var(--muted);font-size:var(--fs-xs);overflow-wrap:anywhere}
.pa-pills{display:flex;flex-wrap:wrap;gap:4px}
.pa-facts{display:flex;flex-direction:column;gap:2px;min-width:0}
.pa-facts small.ok{color:var(--ok-ink)}
.pa-facts small.warn{color:var(--warn-ink)}
.pa-since{text-align:right}
.pa-agents{gap:12px}
.pa-agent,.pa-team{border-radius:var(--r-l);background:var(--panel);box-shadow:var(--shadow);padding:12px 16px;display:flex;flex-direction:column;gap:10px}
.pa-agent.warn{box-shadow:var(--shadow),inset 3px 0 0 var(--warn-ink)}
.pa-agent-head{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;justify-content:space-between}
.pa-agent-head .pa-who{flex:1 1 220px}
.pa-agent-head .pa-facts{flex:1 1 200px}
.pa-warn{margin:0;color:var(--warn-ink);font-size:var(--fs-s)}
.pa-agent-body{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px 20px}
.pa-agent-body h4{margin:0 0 6px;font:var(--w-medium) var(--fs-s)/1.3 var(--font);color:var(--ink2)}
.pa-agent-body ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
.pa-agent-body li{display:flex;gap:10px;align-items:center;justify-content:space-between;font-size:var(--fs-s)}
.pa-agent-body li>span{display:flex;flex-direction:column;min-width:0;overflow-wrap:anywhere}
.pa-agent-body li small{color:var(--muted);font-size:var(--fs-xs)}
.pa-agent-body .none-line{padding:8px 10px;font-size:var(--fs-s)}
.pa-rename{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.pa-rename .field{min-width:200px;flex:1 1 200px;max-width:360px}
.pa-members{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:6px}
.pa-members>li{display:inline-flex;gap:6px;align-items:center;padding:2px 4px 2px 10px;border:1px solid var(--line);border-radius:var(--r-pill);font-size:var(--fs-s)}
.pa-members>li.none-line{border-style:dashed;padding:6px 10px}
@container main (max-width:820px){
  .pa-person{grid-template-columns:minmax(0,1fr) auto}
  .pa-facts{grid-column:1 / -1}
  .pa-since{display:none}
}
`;
