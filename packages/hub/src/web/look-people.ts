/** The People and agents room's own parts: people as rows of facts, agents and teams as cards with their tokens, permissions, and members. */
export const PEOPLE_CSS = `
.pa .vtabs-at{margin:4px 0 14px}
.pa-agents{list-style:none;margin:0;padding:0;display:flex;flex-direction:column}
.pa-who{display:flex;flex-direction:column;min-width:0}
.pa-who b{font-size:var(--fs-m);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pa-who small,.pa-team>div>small{color:var(--muted);font-size:var(--fs-xs);overflow-wrap:anywhere}
.pa-agents{gap:12px}
.pa-team{border-radius:var(--r-l);background:var(--panel);box-shadow:var(--shadow);padding:12px 16px;display:flex;flex-direction:column;gap:10px}
.pa-agent-head{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;justify-content:space-between}
.pa-agent-head .pa-who{flex:1 1 220px}
.pa-rename{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.pa-rename .field{min-width:200px;flex:1 1 200px;max-width:360px}
.pa-members{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:6px}
.pa-members>li{display:inline-flex;gap:6px;align-items:center;padding:2px 4px 2px 10px;border:1px solid var(--line);border-radius:var(--r-pill);font-size:var(--fs-s)}
.pa-members>li.none-line{border-style:dashed;padding:6px 10px}
@container main (max-width:820px){
}
`;
