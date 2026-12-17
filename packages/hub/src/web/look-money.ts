/** The Money room: the month's total, a bar for each day, a square for each person's day, the limits, and a limit opened to change it. */
export const MONEY_CSS = `
.adm.mn{gap:0;max-width:960px}
.mn-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:20px}
.mn-head h1{margin:0;font-size:var(--fs-2xl);font-weight:var(--w-strong)}
.mn-tools{display:flex;gap:8px}
.mn .link{background:none;border:0;padding:0;font:inherit;color:var(--accent-ink);cursor:pointer;text-decoration:none}
.mn .link:hover{text-decoration:underline}
.mn-pick{position:relative;display:inline-flex}
.mn-pick select{appearance:none;font:inherit;color:var(--ink);background:var(--raise);border:1px solid var(--line2);border-radius:var(--r-s);padding:5px 26px 5px 10px;cursor:pointer}
.mn-pick>span{position:absolute;right:10px;top:50%;transform:translateY(-50%);pointer-events:none;color:var(--ink2)}
.mn-btn{display:inline-flex;align-items:center;justify-content:center;font:inherit;color:var(--ink);background:var(--raise);border:1px solid var(--line2);border-radius:var(--r-s);padding:5px 10px;cursor:pointer;text-decoration:none}
.mn-btn:hover{background:var(--hover)}
.mn-btn.primary{background:var(--accent);color:var(--on-accent);border-color:var(--accent);font-weight:var(--w-strong);padding:5px 12px}
.mn-btn.primary:hover{background:var(--accent-hover)}
.mn-btn:disabled{opacity:.6;cursor:default}
.mn h2{font-size:15px;margin:0 0 2px;font-weight:var(--w-strong)}
.mn-sec{margin:0 0 32px}
.mn-sub{color:var(--muted);margin:0 0 12px;font-size:var(--fs-m)}
.mn-hero{margin:0 0 4px}
.mn-big{font-size:40px;font-weight:var(--w-strong);margin:0;letter-spacing:-.02em;line-height:1.1;font-variant-numeric:tabular-nums}
.mn-lede{margin:6px 0 0;color:var(--ink2);font-size:15px}
.mn-lede2{margin:2px 0 14px;color:var(--ink);font-size:15px;font-weight:var(--w-medium)}
.mn-chart{margin:4px 0 28px}
.mn-chart svg{display:block;width:100%;height:150px}
.mn-b-used{fill:var(--bar)}
.mn-b-rep{fill:var(--accent)}
.mn-b-pace{fill:none;stroke:var(--muted);stroke-width:.3;stroke-dasharray:1 1;vector-effect:non-scaling-stroke}
.mn-mk{stroke:var(--warn-line);stroke-width:1;vector-effect:non-scaling-stroke}
.mn-mk.today{stroke:var(--line2)}
.mn-axis{position:relative;display:flex;justify-content:space-between;color:var(--muted);font-size:var(--fs-s);margin-top:4px;height:36px}
.mn-ax-mark,.mn-ax-today{position:absolute;top:0;transform:translateX(-50%);white-space:nowrap}
.mn-ax-mark{color:var(--warn-ink)}
.mn-ax-today{top:16px}
.mn-legend{display:flex;flex-wrap:wrap;gap:6px 16px;margin-top:8px;color:var(--muted);font-size:12.5px}
.mn-legend span{display:inline-flex;align-items:center;gap:6px}
.mn-k{display:inline-block;width:12px;height:12px;border-radius:var(--r-xs)}
.mn-k.seen,.mn-k.mn-kc.rep{background:var(--accent)}
.mn-k.used{background:var(--bar)}
.mn-k.pace{border:1px dashed var(--muted)}
.mn-k.mn-kc{background:var(--raise);border:1px solid var(--line)}
.mn-k.mn-kc.rep{border-color:var(--accent)}
.mn-k.mn-kc.gap,.mn-c.gap{background:repeating-linear-gradient(135deg,var(--bad-line) 0 2px,var(--bad-bg) 2px 5px);border-color:var(--bad-line)}
.mn-k.mn-kc.ran,.mn-c.ran{background:transparent;border:1.5px solid var(--bad-mark)}
.mn-finding{margin:8px 0 0;color:var(--warn-ink);font-size:12.5px}
.mn-grid{border-top:1px solid var(--line)}
.mn-gr{display:flex;align-items:center;gap:10px;padding:5px 0;border-bottom:1px solid var(--line)}
.mn-ghead{border-bottom:0}
.mn-gn{flex:0 0 150px;min-width:0;font-size:var(--fs-m);overflow-wrap:anywhere}
.mn-gcells{flex:1;display:grid;gap:3px;min-width:0}
.mn-gt{flex:0 0 56px;text-align:right;font-variant-numeric:tabular-nums;font-size:var(--fs-m)}
.mn-gh{font-size:var(--fs-xs);color:var(--muted);text-align:center}
.mn-gh.mark{color:var(--warn-ink);font-weight:var(--w-strong)}
.mn-c{aspect-ratio:1;border-radius:var(--r-xs);background:var(--raise);border:1px solid var(--line)}
.mn-c.rep{background:var(--accent);border-color:var(--accent)}
.mn-notice{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 8px;padding:9px 12px;border-radius:var(--r-m);margin:0 0 28px;font-size:13.5px}
.mn-notice b{font-weight:var(--w-strong)}
.mn-notice.bad{background:var(--bad-bg);color:var(--bad-ink);border:1px solid var(--bad-line)}
.mn-notice.warn{background:var(--warn-bg);color:var(--warn-ink);border:1px solid var(--warn-line)}
.mn-notice.mn-top{margin:0 0 20px}
.mn-limits{list-style:none;margin:0;padding:0;border-top:1px solid var(--line)}
.mn-limits>li{padding:11px 0;border-bottom:1px solid var(--line)}
.mn-ltop{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 10px}
.mn-lname{font-weight:var(--w-strong);flex:1 1 180px}
.mn-lval{font-variant-numeric:tabular-nums;font-weight:var(--w-strong)}
.mn-lval.warn{color:var(--warn-ink)}
.mn-lsub{margin:2px 0 0;color:var(--muted);font-size:12.5px}
.mn-open{background:var(--raise);border:1px solid var(--line2);border-radius:var(--r-ml);padding:12px 14px;margin:8px 0 4px}
.mn-fields{display:flex;flex-wrap:wrap;gap:10px 16px;align-items:end;margin-bottom:12px}
.mn-open label{display:flex;flex-direction:column;gap:4px;font-size:12.5px;color:var(--muted)}
.mn-open input[type=number]{width:120px;padding:8px 10px}
.mn-open .mn-check{flex-direction:row;align-items:center;gap:6px}
.mn-own-h{margin:0 0 6px}
.mn-own{list-style:none;margin:0 0 12px;padding:0;border-top:1px solid var(--line)}
.mn-own li{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;padding:8px 0;border-bottom:1px solid var(--line)}
.mn-own .mn-who{flex:1 1 160px}
.mn-own .v{font-variant-numeric:tabular-nums;color:var(--ink2)}
.mn-acts{display:flex;gap:8px;flex-wrap:wrap}
.mn-acts .sp{flex:1}
.mn-foot{color:var(--muted);font-size:12.5px;border-top:1px solid var(--line);padding-top:12px;margin:0}
@media (max-width:760px){
.mn-big{font-size:34px}
.mn-gn{flex-basis:84px;font-size:var(--fs-s)}
.mn-gt{flex-basis:44px;font-size:var(--fs-s)}
.mn-gcells{gap:2px}
.mn-c,.mn-k{border-radius:var(--r-2xs)}
.mn-gh{font-size:var(--fs-s);visibility:hidden;overflow:visible;white-space:nowrap}
.mn-gh.show{visibility:visible}
.mn-pick select,.mn-btn,.adm.mn .link,.mn-open input{min-height:44px}
.adm.mn .link{min-width:44px;justify-content:center}
.adm.mn .mn-notice .link{justify-content:flex-start}
}
`;
