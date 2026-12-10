/** The Data lifecycle room's own parts: the keeping list, each archived or deleted workspace as a row, the two sweeps, and the restores. */
export const LIFECYCLE_CSS = `
.lc-keeps{margin:0;border-radius:var(--r-l);background:var(--panel);box-shadow:var(--shadow);overflow:hidden}
.lc-keeps>div{display:grid;grid-template-columns:minmax(200px,1fr) minmax(240px,1.6fr) minmax(140px,.7fr);gap:12px;padding:10px 16px;border-bottom:1px solid var(--line);font-size:var(--fs-s)}
.lc-keeps>div:last-child{border-bottom:0}
.lc-keeps dt{font-weight:600;color:var(--ink)}
.lc-keeps dd{margin:0;color:var(--ink2)}
.lc-keeps dd.lc-by{color:var(--muted)}
.lc-spaces{display:grid;grid-template-columns:minmax(180px,1.3fr) minmax(140px,1fr) minmax(180px,1.3fr) auto}
.lc-spaces,.lc-restores{list-style:none;margin:0;padding:0;border-radius:var(--r-l);background:var(--panel);box-shadow:var(--shadow);overflow:hidden}
.lc-space{grid-column:1 / -1;display:grid;grid-template-columns:subgrid;gap:12px;align-items:center;padding:10px 16px;border-bottom:1px solid var(--line)}
.lc-space:last-child,.lc-restores>li:last-child{border-bottom:0}
.lc-space.warn{box-shadow:inset 3px 0 0 var(--warn-ink)}
.lc-space.bad{box-shadow:inset 3px 0 0 var(--bad-ink)}
.lc-who,.lc-size,.lc-purge{display:flex;flex-direction:column;min-width:0;gap:2px}
.lc-who b,.lc-size b{font-size:var(--fs-m);overflow-wrap:anywhere}
.lc-who small,.lc-size small,.lc-purge small,.lc-who time{color:var(--muted);font-size:var(--fs-xs)}
.lc-purge span{font-size:var(--fs-s);color:var(--ink2)}
.lc-acts{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end}
.lc-sweeps{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px}
.lc-sweep{border-radius:var(--r-l);background:var(--panel);box-shadow:var(--shadow);padding:14px 16px;display:flex;flex-direction:column;gap:8px}
.lc-sweep h3{margin:0;font-size:var(--fs-m)}
.lc-sweep small{color:var(--muted);font-size:var(--fs-xs)}
.lc-sweep ul{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:4px;font-size:var(--fs-s)}
.lc-sweep .lc-acts{justify-content:flex-start;margin-top:auto}
.lc-restores>li{display:flex;flex-direction:column;gap:4px;padding:10px 16px;border-bottom:1px solid var(--line);font-size:var(--fs-s)}
.lc-restores>li.bad{box-shadow:inset 3px 0 0 var(--bad-ink)}
.lc-miss{margin:0;padding-left:18px;color:var(--bad-ink);font-size:var(--fs-xs)}
@container main (max-width:900px){
  .lc-keeps>div{grid-template-columns:minmax(0,1fr)}
  .lc-spaces{grid-template-columns:minmax(0,1fr) auto}
  .lc-space .lc-purge,.lc-space .lc-acts{grid-column:1 / -1;justify-content:flex-start}
}
`;
