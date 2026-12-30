/** The Money room: the month's total, a bar for each day, a square for each person's day, the limits, and a limit opened to change it. */
export const MONEY_CSS = `
.adm.mn{gap:0;max-width:960px}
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
.mn-lede2{margin:2px 0 0;color:var(--ink);font-size:15px;font-weight:var(--w-medium)}
.mn-chart{margin:4px 0 28px}
.mn-chart svg{display:block;width:100%;height:150px}
.mn-b-used{fill:var(--bar)}
.mn-b-rep{fill:var(--accent)}
.mn-b-mach{fill:var(--path-violet)}
.mn-b-hub{fill:var(--path-blue)}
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
.mn-k.mach,.mn-k.mn-kc.mach{background:var(--path-violet)}
.mn-k.seen.three,.mn-k.mn-kc.hub{background:var(--path-blue)}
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
.mn-c.hub{background:var(--path-blue);border-color:var(--path-blue)}
.mn-c.mach{background:var(--path-violet);border-color:var(--path-violet)}
.mn-lede2:last-child{margin-bottom:14px}
.mn-lede2 b{font-weight:var(--w-strong)}
.mn-lede2 b + span{font-weight:400}
.mn-gc{font-size:var(--fs-xs);color:var(--muted)}
.mn-gt.mach{color:var(--path-violet)}
.mn-gt.hub{color:var(--path-blue)}
.mn-gapps{margin:0;padding:10px 0 2px;color:var(--muted);font-size:12.5px;border-bottom:1px solid var(--line)}
.mn-gr.app .mn-gn{color:var(--muted)}
.mn-gkey{display:block;color:var(--muted);font-size:12.5px}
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
.mn-spaces{width:100%;border-collapse:collapse;font-size:var(--fs-m);margin:0 0 12px}
.mn-spaces th,.mn-spaces td{padding:7px 8px 7px 0;border-bottom:1px solid var(--line);text-align:right;font-variant-numeric:tabular-nums}
.mn-spaces th{font-weight:var(--w-medium)}
.mn-spaces th:first-child{text-align:left}
.mn-spaces thead th{color:var(--muted);font-size:var(--fs-s);padding-top:0}
.mn-spaces small{display:block;color:var(--muted);font-size:var(--fs-s);font-weight:400}
.mn-spaces td.b{width:96px;padding-right:0;padding-left:8px}
.mn-open .mn-spaces .usd{width:100%;box-sizing:border-box;padding:5px 8px;text-align:right}
.mn-spaces .usd[aria-invalid]{border-color:var(--bad-line)}
.mn-acts{display:flex;gap:8px;flex-wrap:wrap}
.mn-acts .sp{flex:1}
.mn-tabs{display:flex;gap:2px;background:var(--raise);border:1px solid var(--line);border-radius:var(--r-m);padding:2px}
.mn-tabs a{padding:3px 12px;border-radius:var(--r-s);color:var(--muted);font-size:var(--fs-m);text-decoration:none}
.mn-tabs a[aria-current=page]{background:var(--bg);color:var(--ink);box-shadow:var(--shadow)}
.mj-s0{fill:var(--path-blue);background:var(--path-blue)}
.mj-s1{fill:var(--path-emerald);background:var(--path-emerald)}
.mj-s2{fill:var(--path-amber);background:var(--path-amber)}
.mj-s3{fill:var(--path-violet);background:var(--path-violet)}
.mj-s-rest{fill:var(--bar);background:var(--bar)}
.mj-plot{position:relative;padding-top:26px}
.mj-flags{position:absolute;left:0;right:0;top:0;height:22px}
.mj-flag{position:absolute;transform:translateX(-50%);width:18px;height:18px;border-radius:50%;display:grid;place-items:center;font-size:var(--fs-s);font-weight:var(--w-strong);font-style:normal;color:var(--bg)}
.mj-flag.runs{background:color-mix(in srgb,var(--path-blue) 78%,var(--ink))}
.mj-flag.version{background:var(--bad-ink);color:var(--bad-bg)}
.mj-flag.costlier{background:var(--warn-ink);color:var(--warn-bg)}
.mj-flag.mj-key{position:static;transform:none}
.mj-area{position:relative;margin-left:38px}
.mj-area svg{display:block;width:100%;height:170px}
.mj-tick{position:absolute;left:-38px;width:32px;text-align:right;transform:translateY(50%);font-size:var(--fs-xs);color:var(--muted)}
.mj-grid{stroke:var(--line);stroke-width:1;vector-effect:non-scaling-stroke}
.mj-axis{margin-left:38px}
.mj-today{top:0}
.mj-moves{list-style:none;margin:0;padding:0;border-top:1px solid var(--line)}
.mj-mv{display:grid;grid-template-columns:72px minmax(0,1fr) 170px;gap:14px;align-items:center;padding:12px 0;border-bottom:1px solid var(--line)}
.mj-d{color:var(--muted);font-size:var(--fs-m);font-variant-numeric:tabular-nums}
.mj-t{font-weight:var(--w-strong)}
.mj-t a,.mj-jn{color:var(--ink);text-decoration:none;font-weight:var(--w-strong)}
.mj-t a:hover,.mj-jn:hover{text-decoration:underline}
.mj-s{color:var(--ink2);font-size:13.5px;margin-top:2px}
.mj-s b{color:var(--ink)}
.mj-tag{display:inline-block;font-size:var(--fs-s);padding:1px 8px;border-radius:var(--r-pill);border:1px solid var(--line2);font-weight:var(--w-medium);white-space:nowrap;margin-left:4px}
.mj-tag.version{background:var(--bad-bg);color:var(--bad-ink);border-color:var(--bad-line)}
.mj-tag.runs{background:color-mix(in srgb,var(--path-blue) 12%,var(--bg));color:color-mix(in srgb,var(--path-blue) 65%,var(--ink));border-color:color-mix(in srgb,var(--path-blue) 35%,var(--bg))}
.mj-tag.costlier,.mj-tag.gap{background:var(--warn-bg);color:var(--warn-ink);border-color:var(--warn-line)}
.mj-spark{display:block;overflow:visible}
.mj-ver{stroke:var(--line2);stroke-dasharray:2 2}
.mj-ver.dear{stroke:var(--bad-ink)}
.mj-usual{stroke:var(--muted);stroke-opacity:.6}
.mj-dot{fill-opacity:.6}
.mj-dot.dear{fill:var(--bad-ink);fill-opacity:1}
.mj-none{fill:var(--line)}
.mj-table{width:100%;border-collapse:collapse;font-size:13.5px}
.mj-table th{text-align:left;font-weight:var(--w-medium);color:var(--muted);font-size:12.5px;padding:6px 8px;border-bottom:1px solid var(--line)}
.mj-table td{padding:9px 8px;border-bottom:1px solid var(--line);vertical-align:middle;font-variant-numeric:tabular-nums}
.mj-table .r{text-align:right}
.mj-js{color:var(--muted);font-size:12.5px}
.mj-up{color:var(--bad-ink);font-weight:var(--w-medium)}
.mj-flat{color:var(--muted)}
.mj-list{display:none;list-style:none;margin:0;padding:0;border-top:1px solid var(--line)}
.mj-list li{padding:12px 0;border-bottom:1px solid var(--line)}
.mj-l1{display:flex;justify-content:space-between;gap:8px}
.mj-sp{display:flex;gap:12px;margin:6px 0 2px}
.mj-sp div{flex:1;min-width:0}
.mj-sp span{display:block;font-size:var(--fs-s);color:var(--muted)}
.mn-btn.on{border-color:var(--accent);color:var(--accent-ink)}
.mj-sum{margin:0 0 12px}
.mj-job{margin:0 0 8px}
.mj-runs{position:relative;height:150px;margin:18px 0 0 40px;border-bottom:1px solid var(--line)}
.mj-jt{position:absolute;left:0;right:0;border-top:1px solid var(--line)}
.mj-jt i{position:absolute;right:100%;margin-right:6px;transform:translateY(-50%);font-style:normal;font-size:var(--fs-xs);color:var(--muted)}
.mj-jv{position:absolute;top:0;bottom:0;border-left:1px dashed var(--line2)}
.mj-jv.dear{border-left-color:var(--bad-ink);top:-16px}
.mj-jv b{position:absolute;left:4px;top:0;font-size:var(--fs-xs);color:var(--bad-ink)}
.mj-ju{position:absolute;left:0;border-top:1px solid var(--muted)}
.mj-ju i{position:absolute;left:100%;margin-left:6px;transform:translateY(-50%);font-style:normal;font-size:var(--fs-xs);color:var(--muted);white-space:nowrap}
.mj-jd{position:absolute;width:7px;height:7px;margin:0 0 -3.5px -3.5px;border-radius:50%;background:var(--accent);opacity:.65}
.mj-jd.none{background:none;border:1.5px solid var(--warn-ink);opacity:1}
.mj-jd.dear{width:10px;height:10px;margin:0 0 -5px -5px;background:var(--bad-ink);opacity:1}
.mj-jd.dear b{position:absolute;right:14px;top:-3px;font-size:var(--fs-s);color:var(--bad-ink);white-space:nowrap}
.mj-per{position:relative;height:56px;margin:22px 0 0 40px}
.mj-pl{position:absolute;left:-40px;width:34px;text-align:right;bottom:40%;font-size:var(--fs-xs);color:var(--muted)}
.mj-pb{position:absolute;bottom:0;border-radius:var(--r-2xs) var(--r-2xs) 0 0;background:color-mix(in srgb,var(--accent) 55%,var(--bg))}
.mj-pb i{position:absolute;bottom:100%;left:50%;transform:translateX(-50%);font-style:normal;font-size:var(--fs-xs);color:var(--muted)}
.mj-job .mj-axis{margin-left:40px}
.mj-hours{position:relative;margin:4px 0 0 40px;padding-bottom:18px}
.mj-hours .mj-pl{bottom:22px}
.mj-hcells{display:grid;grid-template-columns:repeat(24,minmax(0,1fr));gap:2px}
.mj-h{height:18px;border-radius:var(--r-xs);background:var(--raise);border:1px solid var(--line)}
.mj-h.on{background:var(--accent);border-color:var(--accent)}
.mj-hlabels{position:absolute;left:0;right:0;bottom:0;height:14px}
.mj-hlabels span{position:absolute;font-size:var(--fs-xs);color:var(--muted)}
.mj-how h2{margin:0}
.mj-fields{display:grid;grid-template-columns:150px minmax(0,1fr);gap:10px 14px;align-items:center;margin-bottom:12px}
.mj-fields label{display:contents}
.mj-fields .field,.mn-open.mj-how input[type=number]{width:100%;box-sizing:border-box}
.mj-fields label>span:first-child{font-size:var(--fs-m);color:var(--muted)}
.mj-cron{display:flex;flex-direction:column;gap:4px}
.mj-cron small,.mj-sched{font-size:13px;color:var(--ink2)}
.mn-foot{color:var(--muted);font-size:12.5px;border-top:1px solid var(--line);padding-top:12px;margin:0}
@media (max-width:760px){
.mn-spaces thead{display:none}
.mn-spaces tr{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px 10px;padding:12px 0;border-bottom:1px solid var(--line)}
.mn-spaces tbody th{grid-column:1/-1;padding:0;border:0}
.mn-spaces td{padding:0;border:0;text-align:left}
.mn-spaces td:empty{display:none}
.mn-spaces td::before{content:attr(data-l);display:block;color:var(--muted);font-size:var(--fs-s)}
.mn-spaces td.b{width:auto;padding:0}
.mj-table:not(.mj-latest){display:none}
.mj-list{display:block}
.mj-mv{grid-template-columns:minmax(0,1fr);gap:6px}
.mj-fields{grid-template-columns:minmax(0,1fr)}
.mj-t a,.mj-l1 .mj-jn{display:inline-block;padding:3px 0}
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
