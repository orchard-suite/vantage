/** The Organization room's own parts: the scope tree beside the scope it opens, the access grid, jobs and spend, and moving things. */
export const ORG_CSS = `
.org .vtabs-at{margin:4px 0 14px}
.org-split{display:grid;grid-template-columns:minmax(280px,360px) minmax(0,1fr);gap:20px;align-items:start}
.org-tree{position:sticky;top:calc(var(--topbar) + 12px);border-radius:var(--r-l);background:var(--panel);box-shadow:var(--shadow);padding:12px 0 6px;max-height:calc(100vh - 120px - var(--topbar));overflow:auto}
.org-filters{display:flex;flex-wrap:wrap;gap:6px;padding:0 12px 10px}
.org-filters .chip{text-decoration:none;height:26px}
.org-filters .chip[aria-current=page]{background:var(--press);color:var(--ink);border-color:var(--line2)}
.org-th,.org-rows a{display:grid;grid-template-columns:minmax(0,1fr) 48px 64px 10px;gap:8px;align-items:center;padding:0 12px}
.org-th{color:var(--muted);font-size:var(--fs-xs);padding-bottom:4px;border-bottom:1px solid var(--line)}
.org-th span:nth-child(n+2){text-align:right}
.org-rows{list-style:none;margin:0;padding:0}
.org-rows a{min-height:44px;color:var(--ink);text-decoration:none;border-bottom:1px solid var(--line)}
.org-rows a:hover{background:var(--hover)}
.org-rows a[aria-current=page]{background:var(--accent-soft)}
.org-name{padding-left:calc(var(--d) * 14px);min-width:0;display:flex;flex-direction:column;padding-top:5px;padding-bottom:5px}
.org-name b{font-size:var(--fs-s);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.org-name small{color:var(--muted);font-size:var(--fs-xs);overflow-wrap:anywhere}
.org-n{text-align:right;font-variant-numeric:tabular-nums;font-size:var(--fs-s);color:var(--ink2)}
.org-dot{width:8px;height:8px;border-radius:var(--r-pill);background:var(--ok-ink)}
.org-dot.warn{background:var(--warn-ink)}
.org-dot.idle{background:var(--line2)}
.org-node{min-width:0}
.org-crumbs{display:flex;flex-wrap:wrap;gap:4px;font-size:var(--fs-s)}
.org-crumbs>*+*::before{content:"/";color:var(--muted);margin-right:4px}
.org-crumbs span{color:var(--ink2)}
.org-node>h2{margin:2px 0 6px;font:var(--w-strong) var(--fs-2xl)/1.2 var(--font)}
.org-meta{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center;margin:0 0 8px;color:var(--ink2);font-size:var(--fs-s)}
.org-say{margin:0 0 14px;color:var(--ink2)}
.org-grid-at{overflow:auto;padding:0 16px 12px}
.org-grid{border-collapse:collapse;font-size:var(--fs-s)}
.org-grid th,.org-grid td{padding:6px 8px;border-bottom:1px solid var(--line);text-align:center}
.org-grid thead th{font-weight:var(--w-medium);color:var(--ink2);white-space:nowrap}
.org-grid tbody th{text-align:left;display:flex;gap:10px;align-items:center;justify-content:space-between;min-width:240px}
.org-who{display:flex;flex-direction:column;min-width:0}
.org-who small{color:var(--muted);font-size:var(--fs-xs);font-weight:400}
.org-r{font-weight:var(--w-strong);min-width:36px}
.org-r.author{background:var(--accent-soft);color:var(--accent-ink)}
.org-r.viewer{color:var(--ink2)}
.org-r.none{color:var(--muted)}
.org-two{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 20px}
.org-spend,.org-looks,.org-moved{list-style:none;margin:0;padding:0 16px 10px}
.org-spend li{display:grid;grid-template-columns:minmax(120px,1fr) minmax(48px,90px) auto;gap:10px;align-items:center;padding:8px 0;border-top:1px solid var(--line);font-size:var(--fs-s)}
.org-spend small,.org-looks small,.org-moved small{display:block;color:var(--muted);font-size:var(--fs-s)}
.org-bar{height:6px;border-radius:var(--r-pill);background:var(--sunken);overflow:hidden}
.org-bar i{display:block;height:100%;background:var(--path-amber)}
.org-looks li{padding:8px 0 8px 10px;border-top:1px solid var(--line);font-size:var(--fs-s);box-shadow:inset 3px 0 0 var(--line2)}
.org-looks li.warn{box-shadow:inset 3px 0 0 var(--warn-ink)}
.org-looks li.bad{box-shadow:inset 3px 0 0 var(--bad-ink)}
.org-moved li{display:flex;gap:12px;align-items:center;justify-content:space-between;padding:10px 0;border-top:1px solid var(--line);font-size:var(--fs-s)}
.org-report{margin:10px 16px 12px;padding:10px 12px;border-radius:var(--r-m);background:var(--sunken);font-size:var(--fs-s)}
.org-report p{margin:0 0 6px}
.org-report ul{margin:0 0 6px;padding-left:18px}
@media (max-width:1100px){.org-split{grid-template-columns:1fr}.org-tree{position:static;max-height:none}}
@container main (max-width:1180px){.org-two{grid-template-columns:1fr}}
`;
