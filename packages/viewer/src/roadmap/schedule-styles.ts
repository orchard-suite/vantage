/**
 * The Schedule and Ranked looks (VAN-3166) and the bar pinned above every
 * look. They read only the shared tokens. Text keeps its size: a lane pans
 * in time, and a phone stacks it.
 */
export const SC_CSS = `
.rm-bar{position:sticky;top:0;z-index:7;display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding:8px 16px;border-bottom:1px solid var(--line);background:var(--panel)}
.rm-bar select,.rm-bar input{height:28px;padding:0 8px;border:1px solid var(--line2);border-radius:var(--r-m);background:var(--panel);color:var(--ink);font:inherit;font-size:var(--fs-s)}
.rm-bar input{width:min(180px,40vw)}
.rm-bar.joined{position:relative;z-index:7;flex:1 1 auto;min-width:0;padding:0;border:0;background:none}
.rm-bar-end{flex:none;margin-left:auto;display:flex;align-items:center;gap:8px 12px}
.rm-fresh{display:inline-flex;align-items:center;gap:6px;color:var(--muted);font-size:var(--fs-xs);white-space:nowrap}
.rm-fresh i{width:8px;height:8px;border-radius:var(--r-pill);background:var(--ok-ink)}.rm-fresh.stale i{background:var(--faint)}
.rm-fresh b{color:var(--bad-ink);font-weight:650}
.rm-help{width:24px;height:24px;padding:0;border:1px solid var(--line2);border-radius:var(--r-pill);background:none;color:var(--muted);font:inherit;font-size:var(--fs-xs);font-weight:650;cursor:pointer}
.rm-help:hover,.rm-help[aria-expanded=true]{border-color:var(--accent);color:var(--ink)}
.rm-legend{position:absolute;top:calc(100% + 6px);right:8px;z-index:8;width:min(520px,calc(100vw - 32px));box-sizing:border-box;margin:0;padding:12px 14px;border:1px solid var(--line2);border-radius:var(--r-m);background:var(--panel);color:var(--ink2);font-size:var(--fs-xs);line-height:1.5;box-shadow:var(--shadow2)}

.sc-status{position:relative;display:inline-flex;align-items:center;gap:4px}
.sc-dot{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 8px;border:0;border-radius:var(--r-pill);background:none;color:var(--muted);font:inherit;font-size:var(--fs-xs);white-space:nowrap;cursor:pointer}
.sc-dot:disabled{cursor:default}
.sc-dot:not(:disabled):hover,.sc-dot[aria-expanded=true]{background:var(--hover);color:var(--ink)}
.sc-dot i{width:8px;height:8px;border-radius:var(--r-pill);background:var(--ok-ink)}
.sc-dot b{font-weight:650;color:var(--ink2)}
.sc-dot.warn i{background:var(--warn-ink)}.sc-dot.warn b{color:var(--warn-ink)}
.sc-dot.bad i{background:var(--bad-ink)}.sc-dot.bad b{color:var(--bad-ink)}
.sc-status-list{position:absolute;top:calc(100% + 6px);right:0;z-index:8;width:min(560px,calc(100vw - 32px));box-sizing:border-box;display:flex;flex-direction:column;gap:8px;margin:0;padding:10px 12px;list-style:none;max-height:min(420px,60vh);overflow:auto;border:1px solid var(--line2);border-radius:var(--r-m);background:var(--panel);box-shadow:var(--shadow2)}
.sc-status-list li{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;font-size:var(--fs-s)}
.sc-status-what{flex:1 1 300px;line-height:1.4}.sc-status-what a{text-decoration:none}
.sc-act{display:inline-flex;align-items:center;height:28px;padding:0 12px;border:1px solid var(--line2);border-radius:var(--r-m);background:var(--panel);color:var(--ink);font:inherit;font-size:var(--fs-xs);font-weight:650;text-decoration:none;white-space:nowrap;cursor:pointer}
.sc-act.primary{border-color:var(--accent);background:var(--accent);color:var(--panel)}
.sc-act:disabled{opacity:.6;cursor:default}

.sc-wrap{width:max-content;min-width:100%}
.sc-grid{--sc-name:260px;--sc-ship:64px;display:grid;padding-right:140px;grid-template-columns:var(--sc-name) var(--sc-ship) var(--sc-w);width:max-content}
.sc-grid.ship-open{--sc-ship:200px}
.sc-c{box-sizing:border-box;border-bottom:1px solid var(--line);min-width:0}
.sc-ah,.sc-ph,.sc-head{grid-column:1}.sc-shiphead,.sc-pd,.sc-done{grid-column:2}.sc-axis,.sc-pt,.sc-track{grid-column:3}
.sc-ah,.sc-shiphead,.sc-axis{position:sticky;top:0;z-index:4;height:34px;background:var(--panel);color:var(--muted);font-size:var(--fs-xs);text-transform:uppercase;letter-spacing:.06em;border-bottom:1px solid var(--line)}
.sc-ah,.sc-shiphead{display:flex;align-items:center;padding:0 14px}
.sc-shiphead{width:100%;border-top:0;border-left:0;font:inherit;cursor:pointer;white-space:nowrap}.sc-grid:not(.ship-open) .sc-shiphead{justify-content:center;padding:0}
.sc-shiphead:hover{color:var(--ink)}
.sc-ah,.sc-ph,.sc-head{position:sticky;left:0;z-index:3;border-right:1px solid var(--line);background:var(--panel)}
.sc-ah{z-index:5}
.sc-shiphead,.sc-pd,.sc-done{border-right:1px solid var(--line);background:var(--sunken)}
.sc-axis{position:sticky;border-bottom:1px solid var(--line)}
.sc-tick{position:absolute;bottom:8px;padding-left:5px;border-left:1px solid var(--line2);color:var(--ink2);text-transform:none;letter-spacing:0;white-space:nowrap}
.sc-ph,.sc-pd,.sc-pt{padding:12px 14px;background:var(--sunken)}
.sc-grid:not(.ship-open) .sc-pd,.sc-grid:not(.ship-open) .sc-done{padding:12px 0;text-align:center}
.sc-count{color:var(--ok-ink);font:590 var(--fs-xs) var(--mono);cursor:default}
.sc-chip{display:inline-flex;align-items:center;height:20px;margin:0 4px 4px 0;padding:0 6px;border:1px solid var(--ok-line);border-radius:var(--r-s);background:var(--ok-bg);color:var(--ok-ink);font:590 var(--fs-xs) var(--mono);text-decoration:none;white-space:nowrap}
.sc-chip:hover{border-color:var(--ok-ink)}
.sc-ph{display:flex;flex-direction:column;gap:4px}
.sc-pd{color:var(--ink2);font-size:var(--fs-xs);line-height:1.4}
.sc-pname{font-size:var(--fs-m);font-weight:700}
.sc-sum{font:var(--fs-xs)/1.4 var(--mono);color:var(--muted)}
.sc-limit{color:var(--warn-ink);font-size:var(--fs-xs);font-weight:590}
.sc-head{padding:12px 14px}.sc-head.free{padding:8px 14px}
.sc-lane-head{display:flex;flex-direction:column;gap:4px}
.sc-kind{color:var(--faint);font-size:var(--fs-xs);letter-spacing:.06em;text-transform:uppercase}
.sc-name{font-size:var(--fs-m);font-weight:650;line-height:1.3;color:var(--ink);text-decoration:none}
.sc-who{color:var(--ok-ink);font-size:var(--fs-xs)}.sc-who.bad{color:var(--bad-ink);font-weight:650}
.sc-done{padding:12px}
.sc-shipped{color:var(--ok-ink)}
.sc-track{position:relative;display:grid;justify-items:start;align-items:start;min-height:132px;padding:12px 0}
.sc-track.free{min-height:0;padding:8px 0}
.sc-track>.sc-card,.sc-track>.sc-free{grid-area:1/1}
.sc-now{position:absolute;left:0;top:0;bottom:0;border-left:2px solid var(--accent)}
.sc-card{position:relative;box-sizing:border-box;display:flex;flex-direction:column;gap:3px;padding:8px 10px;border:1px solid var(--line2);border-radius:var(--r-m);background:var(--panel);color:var(--ink);cursor:grab;touch-action:none}
.sc-card.live{border-color:var(--ok-ink);cursor:pointer}
.sc-card.crit{box-shadow:inset 3px 0 0 var(--accent)}
.sc-card.stuck{border:2px solid var(--bad-ink)}
.sc-card:hover{border-color:var(--accent)}
.sc-card:focus-visible,.sc-line-card:focus-visible,.rk-row:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.sc-card.dragging,.sc-line-card.dragging{opacity:.4}
.sc-top{display:flex;align-items:baseline;gap:6px}
.sc-top .wb-pick{margin:0 0 0 auto;width:18px;height:18px;align-self:center}.sc-when+.wb-pick{margin-left:6px}
.rk-rank{display:flex;align-items:center;gap:6px}.rk-rank .wb-pick{margin:0;width:18px;height:18px}
.sc-rank{font:700 var(--fs-xs) var(--mono)}
.sc-when{margin-left:auto;color:var(--muted);font-size:var(--fs-xs)}
.sc-title{font-size:var(--fs-s);font-weight:650;line-height:1.3}
.sc-line{color:var(--ink2);font-size:var(--fs-xs);line-height:1.35}
.sc-line.waits{color:var(--warn-ink)}.sc-line.crit{color:var(--accent-ink);font-weight:590}.sc-line.bad{color:var(--bad-ink);font-weight:590}
.sc-bar{position:relative;display:block;height:4px;margin:5px 0 3px;border-radius:var(--r-pill);background:var(--line)}
.sc-bar b{display:block;height:100%;border-radius:var(--r-pill);background:var(--ok-ink)}
.sc-bar.over b{background:var(--health-risk)}.sc-bar.late b,.sc-card.stuck .sc-bar b{background:var(--health-off)}
.sc-bar .sc-likely{position:absolute;top:-3px;width:2px;height:10px;margin-left:-1px;background:var(--ink)}
.sc-line.over{color:var(--health-risk);font-weight:590}
.sc-late{position:absolute;top:12px;bottom:12px;border-left:2px solid var(--ok-ink);border-right:1px dashed var(--line2);background:repeating-linear-gradient(90deg,var(--line) 0 2px,transparent 2px 8px)}
.sc-end{position:absolute;top:0;left:6px;padding:0 4px;border-radius:var(--r-s);background:var(--panel);color:var(--ok-ink);font-size:var(--fs-xs);white-space:nowrap}
.sc-end.late{top:auto;bottom:0;left:calc(100% + 6px);color:var(--ink2)}
.sc-free{margin-left:12px;width:min(640px,calc(100% - 24px),calc(100cqw - var(--sc-name) - var(--sc-ship) - 24px));box-sizing:border-box;padding:8px 12px;border:1px dashed var(--line2);border-radius:var(--r-m);color:var(--ink2);font-size:var(--fs-s);line-height:1.4}
.sc-free.held{border-color:var(--warn-line);color:var(--warn-ink)}
.sc-free.drop-to{border-color:var(--accent);background:var(--accent-soft)}
.sc-free.open:hover{border-color:var(--accent)}
.sc-free-pick{display:block;width:100%;padding:0;border:0;background:none;color:inherit;font:inherit;line-height:1.4;text-align:left;cursor:pointer}
.sc-pick{display:flex;flex-direction:column;gap:4px;margin-top:8px}
.sc-pick-line{display:grid;grid-template-columns:auto 1fr;align-items:baseline;gap:2px 8px;padding:6px 8px;border:1px solid var(--line2);border-radius:var(--r-m);background:var(--panel);color:var(--ink);font:inherit;font-size:var(--fs-s);text-align:left;cursor:pointer}
.sc-pick-line:hover,.sc-pick-line:focus-visible{border-color:var(--accent)}
.sc-pick-line .sc-line{grid-column:2}
.sc-mark{position:absolute;top:6px;bottom:6px;width:3px;border-radius:var(--r-pill);background:var(--accent)}.sc-mark.refused{background:var(--bad-ink)}
.sc-ghost{position:fixed;z-index:50;width:240px;pointer-events:none;box-shadow:var(--shadow2);opacity:.92}
.sc-note{position:fixed;z-index:51;max-width:360px;padding:10px 12px;border:1px solid var(--accent);border-radius:var(--r-m);background:var(--panel);color:var(--ink);font-size:var(--fs-s);line-height:1.4;box-shadow:var(--shadow2);pointer-events:none}
.sc-note.refused{border-color:var(--bad-ink)}
.sc-dock{display:flex;flex-direction:column;gap:16px;padding:0 12px 16px}
.sc-dock-head{position:sticky;top:0;z-index:1;display:flex;align-items:center;height:34px;margin:0 -12px;padding:0 12px;border-bottom:1px solid var(--line);background:var(--panel);color:var(--muted);font-size:var(--fs-xs);font-weight:400;text-transform:uppercase;letter-spacing:.06em}
.sc-dsec{display:flex;flex-direction:column;gap:8px}
.sc-tray-head{display:flex;flex-direction:column;gap:2px}
.sc-tray-head span{color:var(--muted);font-size:var(--fs-xs)}
.sc-hand{align-self:flex-start;margin-top:6px}
.sc-line-card{display:flex;flex-direction:column;gap:3px;padding:10px 12px;border:1px solid var(--line2);border-radius:var(--r-m);background:var(--panel);cursor:grab;touch-action:none}
.sc-line-card:hover{border-color:var(--accent)}
.sc-folded{position:sticky;left:0;width:min(100vw,1100px);padding:8px 14px}
.sc-folded h3{margin:8px 0;font-size:var(--fs-m)}
.sc-fold{display:grid;grid-template-columns:220px 100px 1fr;gap:12px;align-items:baseline;padding:10px 0;border-bottom:1px solid var(--line)}

.sc-phone{display:flex;flex-direction:column;gap:12px;padding:8px 12px 24px}
.sc-psec{display:flex;flex-direction:column;gap:8px;padding-bottom:12px;border-bottom:1px solid var(--line)}
.sc-psec .sc-ph{position:static;padding:4px 0;border:0;background:none}
.sc-phone .sc-card{position:static;width:auto;cursor:pointer}
.sc-phone .sc-free{margin:0;width:auto}
.sc-phone .sc-lane-head{margin-top:6px}
.sc-phone .sc-fold{grid-template-columns:1fr auto;gap:4px 12px}
.sc-phone .sc-fold span:last-child{grid-column:1/-1;color:var(--ink2)}
.sc-phone .sc-folded{position:static;width:auto;padding:0}

.rk{display:flex;flex-direction:column;gap:20px;padding:12px 16px 24px}
.rk-head{display:flex;align-items:baseline;gap:12px;margin-bottom:6px}
.rk-head b{font-size:var(--fs-m)}
.rk-table{position:relative;--rk-rails:0px}
.rk-row{display:grid;grid-template-columns:var(--rk-rails) 56px minmax(240px,1fr) 64px 170px 150px 56px 96px;align-items:center;height:44px;gap:0 8px;border-bottom:1px solid var(--line);font-size:var(--fs-s);cursor:pointer}
.rk-row:hover{background:var(--hover)}
.rk-row[draggable=true]{cursor:grab}.rk-row.drop-before{box-shadow:inset 0 2px 0 var(--accent)}.rk-row.drop-after{box-shadow:inset 0 -2px 0 var(--accent)}
.rk-row.live{box-shadow:inset 3px 0 0 var(--ok-ink)}.rk-row.crit .rk-rank{color:var(--accent-ink)}
.rk-cols{position:sticky;top:0;z-index:2;height:32px;background:var(--panel);color:var(--muted);font-size:var(--fs-xs);cursor:default}
.rk-cols:hover{background:var(--panel)}
.rk-rank{font:700 var(--fs-xs) var(--mono)}
.rk-item{display:flex;align-items:baseline;gap:8px;min-width:0;overflow:hidden;white-space:nowrap}
.rk-item b{overflow:hidden;text-overflow:ellipsis;font-weight:590}
.rk-said{color:var(--muted);font-size:var(--fs-xs)}
.rk-row .waits{color:var(--warn-ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rk-group{height:22px;padding-left:calc(var(--rk-rails) + 8px);color:var(--faint);font-size:var(--fs-xs);letter-spacing:.06em;text-transform:uppercase;line-height:22px}
.rk-rails{position:absolute;left:0;top:32px;pointer-events:none;overflow:visible}
.rk-rails path{fill:none;stroke:var(--muted);stroke-width:1.5}.rk-rails path.ahead{stroke:var(--bad-ink);stroke-width:2}
.rk-note{margin:6px 0 0;font-size:var(--fs-xs)}.rk-note.bad{color:var(--bad-ink)}

@media (max-width:760px){
  .rm-bar{padding:8px 12px}
  .rm-bar .rm-seg button{height:36px;padding:0 12px}
  .rm-bar-end{margin-left:0;flex:1 0 100%;flex-wrap:wrap}
  .sc-dot{min-height:36px}
  .sc-act{min-height:44px;padding:0 14px}
  a.sc-name{display:inline-flex;align-items:center;min-height:44px}
  .rk{padding:8px 12px 24px}
  .rk-row{grid-template-columns:var(--rk-rails) 48px minmax(0,1fr) 88px;height:auto;min-height:44px;padding:6px 0}
  .rk-row>:nth-child(4),.rk-row>:nth-child(6),.rk-row>:nth-child(7){display:none}
  .rk-row>:nth-child(5){display:none}
  .rk-item{flex-wrap:wrap;white-space:normal}
  .rk-rails{display:none}
  .rk-table{--rk-rails:0px!important}
}
`;
