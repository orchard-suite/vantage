/** The Connectors and drift room's own parts: the wall of squares, the open connector with its reads, drift, and the catalog links. */
export const CONNECTORS_CSS = `
.cn .vtabs-at{margin:4px 0 14px}
.cn-wall{border-radius:var(--r-l);background:var(--panel);box-shadow:var(--shadow);padding:14px 16px;display:flex;flex-direction:column;gap:12px}
.cn-group{display:grid;grid-template-columns:160px minmax(0,1fr);gap:12px;align-items:start}
.cn-kind{font-size:var(--fs-s);color:var(--ink2)}
.cn-squares{display:flex;flex-wrap:wrap;gap:4px}
.cn-sq{display:inline-block;width:18px;height:18px;border-radius:var(--r-xs);background:var(--line2)}
.cn-sq.ok{background:var(--health-ok)}
.cn-sq.bad{background:var(--health-off)}
.cn-sq.wait{background:var(--health-risk)}
.cn-sq.idle{background:var(--panel);box-shadow:inset 0 0 0 2px var(--line2)}
.cn-sq.off{background:var(--faint)}
a.cn-sq:hover{box-shadow:var(--halo)}
a.cn-sq[aria-current]{outline:2px solid var(--ink);outline-offset:2px}
.cn-key{margin:0;display:flex;flex-wrap:wrap;gap:14px;font-size:var(--fs-xs);color:var(--muted);border-top:1px solid var(--line);padding-top:10px}
.cn-key span{display:inline-flex;gap:6px;align-items:center}
.cn-key .cn-sq{width:12px;height:12px;border-radius:var(--r-xs)}
.cn-open{margin:18px 0;border-radius:var(--r-l);background:var(--panel);box-shadow:var(--shadow);padding:6px 16px 14px;display:flex;flex-direction:column;gap:10px}
.cn-open.bad{box-shadow:var(--shadow),inset 3px 0 0 var(--bad-ink)}
.cn-open .flows{box-shadow:none;background:none}
.cn-failing{margin:0;padding:10px 14px;border-radius:var(--r-m);background:var(--bad-bg);color:var(--bad-ink);font-size:var(--fs-s)}
.cn-acts{display:flex;flex-wrap:wrap;gap:8px}
.cn-h{margin:6px 0 0;font-size:var(--fs-s);color:var(--ink2)}
.cn-reads{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}
.cn-read summary{display:grid;grid-template-columns:10px minmax(0,1fr) auto;gap:10px;align-items:center;padding:6px 8px;border-radius:var(--r-m);font-size:var(--fs-s);cursor:pointer}
.cn-read summary:hover{background:var(--grid)}
.cn-read time{color:var(--muted);font-size:var(--fs-xs)}
.cn-dot{width:8px;height:8px;border-radius:var(--r-pill);background:var(--health-ok)}
.cn-read.bad .cn-dot{background:var(--health-off)}
.cn-err{margin:4px 8px 8px 28px;padding:10px 12px;border-radius:var(--r-m);background:var(--bad-bg);color:var(--bad-ink);font:var(--fs-xs)/1.5 var(--mono);white-space:pre-wrap;overflow-wrap:anywhere}
.cn-warn{margin:4px 8px 8px 28px;padding-left:16px;color:var(--warn-ink);font-size:var(--fs-xs)}
.cn-none{margin:4px 8px 8px 28px;color:var(--muted);font-size:var(--fs-xs)}
.cn-drift{list-style:none;margin:0;padding:0;border-radius:var(--r-l);background:var(--panel);box-shadow:var(--shadow);overflow:hidden}
.cn-drift li{display:grid;grid-template-columns:minmax(160px,1fr) 120px minmax(200px,1.6fr) auto;gap:12px;align-items:center;padding:10px 16px;border-bottom:1px solid var(--line);font-size:var(--fs-s)}
.cn-drift li:last-child{border-bottom:0}
.cn-drift small,.cn-drift time{color:var(--muted);font-size:var(--fs-xs)}
.cn-cat{margin:0;border-radius:var(--r-l);background:var(--panel);box-shadow:var(--shadow);overflow:hidden}
.cn-cat div{display:grid;grid-template-columns:240px minmax(0,1fr);gap:12px;padding:10px 16px;border-bottom:1px solid var(--line);font-size:var(--fs-s)}
.cn-cat div:last-child{border-bottom:0}
.cn-cat dt{color:var(--ink2)}
.cn-cat dd{margin:0}
.cn-cat .ok dd{color:var(--ok-ink)}
.cn-cat .warn dd{color:var(--warn-ink)}
@container main (max-width:900px){
  .cn-group,.cn-cat div{grid-template-columns:minmax(0,1fr)}
  .cn-drift li{grid-template-columns:minmax(0,1fr) auto}
  .cn-drift li span{grid-column:1 / -1}
}
`;
