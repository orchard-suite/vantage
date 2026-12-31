/** The Floor's pages (floor-routes.ts): the Floor, the agents list, an agent's page, a run, and the delegation editor. */
export const AGENTS_CSS = `
.fl-page{display:flex;flex-direction:column;gap:20px;min-width:0}
.bt-today{flex:none;height:auto}
.bt-today .fl-body,.bt-today .dy-box,.bt-today .dy{flex:none}
.bt-today .fl-bar{padding:6px 16px}
.bt-today .fl-line{font-size:var(--fs-m);font-weight:590}
.fl-bar{flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:10px 20px;padding:14px 20px 12px;border-bottom:1px solid var(--line)}
.fl-line{flex:0 1 auto;min-width:0;margin:0;font:590 var(--fs-2xl)/1.2 var(--font);letter-spacing:var(--tight);color:var(--ink);white-space:nowrap}
.fl-n{font-weight:inherit}
.fl-n.idle{color:var(--muted)}.fl-n.working{color:var(--health-ok)}.fl-n.waits{color:var(--health-risk)}.fl-n.stopped{color:var(--health-off)}.fl-n.next{color:var(--accent-ink)}
.fl-tools{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-left:auto}
.fl-pager{display:flex;align-items:center;gap:4px}
.fl-pager .btn.icon{width:28px;padding:0;justify-content:center}
.fl-pager .btn[aria-disabled=true]{opacity:.4;pointer-events:none}
.select .cal-menu{width:272px;padding:10px;gap:8px}
.cal-h{display:flex;align-items:center;justify-content:space-between;gap:8px;font:var(--w-medium) var(--fs-s)/1 var(--font);color:var(--ink)}
.cal-g{display:grid;grid-template-columns:repeat(7,1fr);gap:2px;text-align:center}
.cal-g>span{padding:4px 0;font-size:var(--fs-xs);color:var(--faint)}
.cal-d{position:relative;display:flex;align-items:center;justify-content:center;height:32px;border-radius:var(--r-s);color:var(--ink2);font:400 var(--fs-s)/1 var(--font);text-decoration:none;font-variant-numeric:tabular-nums}
a.cal-d:hover,a.cal-d:focus-visible{background:var(--hover);color:var(--ink)}
.cal-d.off{color:var(--faint)}
.cal-d.today{font-weight:var(--w-strong);color:var(--accent-ink)}
.cal-d[aria-current=date]{background:var(--accent-soft);color:var(--ink)}
.cal-d.ran::after{content:"";position:absolute;bottom:4px;left:50%;width:4px;height:4px;margin-left:-2px;border-radius:var(--r-pill);background:var(--run-work)}
.cal-n{font-size:var(--fs-xs);color:var(--muted)}
.fl-cnt{font:400 var(--fs-xs)/1 var(--mono);color:var(--muted)}
.fl-cnt.stopped{color:var(--bad-ink)}
.fl-narrow{padding:8px 20px 0}
.fl-body{position:relative;flex:1 1 0;min-height:0;display:flex;flex-direction:column}
.fl-past{position:absolute;top:0;right:0;bottom:0;z-index:8;width:min(400px,100%);overflow-y:auto;display:flex;flex-direction:column;gap:10px;padding:14px 18px;background:var(--raise);border-left:1px solid var(--line2);box-shadow:var(--shadow3)}
.fl-past h2{margin:8px 0 0;font:400 var(--fs-2xl)/1.2 var(--display);color:var(--ink)}
.fl-past-h{display:flex;align-items:center;justify-content:space-between;gap:8px}
.fl-past-h h2{margin:0}
.fl-rows{list-style:none;margin:0;padding:0}
.fl-st,.fl-dl{display:flex;flex-direction:column;gap:4px;padding:10px 0;border-bottom:1px solid var(--line);font-size:var(--fs-m)}
.fl-st-t{min-width:0;overflow-wrap:anywhere}
.fl-st-t .key{margin-right:4px}
.fl-when{color:var(--faint);font:400 var(--fs-xs)/18px var(--mono)}
.fl-st-l{color:var(--muted);font-size:var(--fs-s);line-height:1.45;overflow-wrap:anywhere}
.fl-st-a{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:4px}
.fl-say{color:var(--bad-ink);font-size:var(--fs-s)}
.fl-dl a{display:block;min-height:24px;color:var(--ink);text-decoration:none;min-width:0;overflow-wrap:anywhere}
.fl-dl a:hover{text-decoration:underline}
.fl-dl b{font-weight:var(--w-medium)}
.fl-dl .bad{color:var(--bad-ink)}
.btn.go{color:var(--ok-ink);border-color:var(--ok-line)}
.btn.go:hover{background:var(--ok-bg)}
.dy-acts .btn.stop{color:var(--bad-ink)}
.dy-acts .btn.stop:hover{background:var(--bad-bg);border-color:var(--bad-line)}
.dy-box{flex:1 1 0;min-height:0;display:flex;flex-direction:column;container-type:inline-size}
.dy{--name:clamp(140px,28cqi,400px);--track:max(1344px,calc((100cqi - var(--name)) * 24 / var(--vis)));position:relative;flex:1 1 0;min-height:0;overflow:auto;overscroll-behavior-x:contain}
.dy.ahead{--name:clamp(150px,40cqi,440px)}
.dy-grid{position:relative;width:calc(var(--name) + var(--track));min-width:100%}
.dy-head,.dy-row{display:grid;grid-template-columns:var(--name) var(--track)}
.dy-head{position:sticky;top:0;z-index:5;background:var(--panel);border-bottom:1px solid var(--line)}
.dy-corner{position:sticky;left:0;z-index:6;display:flex;flex-wrap:wrap;align-items:center;gap:2px 12px;min-width:0;padding:0 12px 0 20px;overflow:hidden;background:var(--panel);border-right:1px solid var(--line);color:var(--muted);font-size:var(--fs-xs)}
.dy-corner span{display:inline-flex;align-items:center;gap:5px;white-space:nowrap}
.dy-corner .dy-bar{position:static;display:inline-block;width:14px;height:8px;margin:0}
.dy-head .dy-tr{min-height:28px}
.dy-tick{position:absolute;top:8px;transform:translateX(-50%);font:400 var(--fs-xs)/1 var(--mono);color:var(--faint);white-space:nowrap}
.dy-tick.work{color:var(--ink2)}
.dy-tick:first-child{transform:none;padding-left:4px}
.dy-bg{position:absolute;top:0;bottom:0;left:var(--name);width:var(--track);pointer-events:none}
.dy-off{position:absolute;top:0;bottom:0;background:repeating-linear-gradient(135deg,var(--line) 0 1px,transparent 1px 8px),var(--sunken)}
.dy-hr{position:absolute;top:0;bottom:0;width:1px;background:var(--line)}
.dy-hr.work{background:var(--line2)}
.dy-now{position:absolute;top:0;bottom:0;width:2px;margin-left:-1px;background:var(--accent)}
.dy-row{position:relative;border-bottom:1px solid var(--line)}
.dy-name{position:sticky;left:0;z-index:3;display:flex;align-items:center;gap:8px;min-width:0;min-height:30px;padding:0 12px 0 20px;background:var(--panel);border-right:1px solid var(--line);color:var(--ink);text-decoration:none}
.dy-row:hover .dy-name{background:linear-gradient(var(--hover),var(--hover)),var(--panel)}
.dy-name .key{flex:none;color:var(--muted);font:400 var(--fs-xs)/1 var(--mono)}
.dy-t{flex:1 1 auto;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-size:var(--fs-s)}
.dy-st{flex:none;font-size:var(--fs-xs);color:var(--muted);white-space:nowrap}
.dy-st.working{color:var(--health-ok)}.dy-st.waits{color:var(--health-risk)}.dy-st.stopped{color:var(--health-off)}
.dy-dot{width:8px;height:8px;flex:none;border-radius:var(--r-pill);background:var(--run-done)}
.dy-dot.idle{background:none;box-shadow:inset 0 0 0 1.5px var(--muted)}.dy-dot.working{background:var(--run-work)}.dy-dot.waits{background:var(--run-wait)}.dy-dot.stopped{background:var(--run-stop)}
.dy-tr{position:relative;min-height:30px}
.dy-life{position:absolute;top:50%;height:2px;margin-top:-1px;min-width:2px;border-radius:var(--r-2xs);background:var(--line2)}
.dy-bar{position:absolute;top:50%;height:12px;margin-top:-6px;min-width:4px;border-radius:var(--r-2xs);background:var(--run-done)}
.dy-bar.working{background:var(--run-work)}
.dy-bar.waits{background:repeating-linear-gradient(90deg,var(--run-wait) 0 5px,var(--run-wait-deep) 5px 8px)}
.dy-bar.stopped{background:var(--run-stop)}
.dy-dot.next{background:none;box-shadow:inset 0 0 0 1.5px var(--accent)}
.dy-bar.next{box-sizing:border-box;border:1.5px dashed var(--accent);background:var(--accent-soft)}
.dy-bar.next.open{border-right:0;-webkit-mask:linear-gradient(90deg,black 35%,transparent);mask:linear-gradient(90deg,black 35%,transparent)}
.dy-row.next .dy-t{color:var(--ink2)}
.dy-when{padding:4px 4px 4px 0;background:var(--panel);color:var(--ink2);font:400 var(--fs-xs)/1 var(--mono)}
.dy-wires{position:absolute;inset:0;z-index:2;width:100%;height:100%;overflow:visible;pointer-events:none}
.dy-wires path{fill:none;stroke:var(--hi);stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.dy-wires .tip{fill:var(--hi);stroke:none}
.dy.lit .dy-row:not(.on) .dy-name>*,.dy.lit .dy-row:not(.on) .dy-tr>*{opacity:.25}
.dy.lit .on .key{color:var(--hi)}.dy.lit .on .dy-t{color:var(--ink)}
.dy-more,.dy-ask{position:sticky;left:0;z-index:3;width:100cqi;padding:7px 20px;background:var(--panel);border-bottom:1px solid var(--line)}
.dy-more{z-index:2;display:flex;flex-wrap:wrap;align-items:center;gap:10px;color:var(--muted);font-size:var(--fs-s)}
.dy-more b{color:var(--ink2);font-weight:var(--w-strong)}
.dy-more .btn{height:24px;min-height:0;font-size:var(--fs-xs)}
.dy-mark{position:absolute;top:50%;z-index:1;width:6px;height:6px;margin:-3px 0 0 -3px;border-radius:var(--r-pill);background:var(--ink2);box-shadow:0 0 0 1.5px var(--panel)}
.dy-corner .dy-mark{position:static;display:inline-block;margin:0 4px}
.dy-fold{display:inline-flex;align-items:center;gap:8px;min-height:24px;margin:-6px 0;padding:0;border:0;background:none;color:inherit;font:inherit;letter-spacing:inherit;text-transform:inherit;cursor:pointer}
.dy-fold[aria-expanded=false] svg{transform:rotate(-90deg)}
.dy-fold:hover,.dy-fold:focus-visible{color:var(--ink)}
button.dy-name{width:100%;border:0;border-right:1px solid var(--line);font:inherit;text-align:left;cursor:pointer}
.dy-row[data-jobs]{cursor:pointer}
.dy-flag{position:absolute;top:50%;width:18px;height:18px;margin-top:-9px;border-radius:var(--r-pill);background:var(--run-stop);color:var(--panel);font:700 11px/18px var(--font);text-align:center}
.dy-acts{position:absolute;top:50%;z-index:2;display:flex;align-items:center;gap:4px;transform:translateY(-50%);white-space:nowrap}
.dy-acts:empty{display:none}
.dy-acts .btn.sm{height:22px;padding:0 7px;font-size:var(--fs-xs)}
.dy-acts .btn.ghost{background:var(--panel)}
.dy-said{padding:0 4px;font-size:var(--fs-xs);color:var(--muted);background:var(--panel)}
.dy-said.bad{color:var(--bad-ink)}
.dy-steer{position:sticky;left:0;z-index:4;display:flex;flex-wrap:wrap;align-items:center;gap:8px;width:100cqi;padding:8px 20px;background:var(--raise);border-bottom:1px solid var(--line2)}
.dy-steer label{font:400 var(--fs-xs)/1 var(--mono);color:var(--muted);white-space:nowrap}
.dy-steer .field{flex:1 1 200px;min-width:0;height:28px}
.dy-grp>h2{position:sticky;left:0;z-index:2;display:flex;align-items:center;gap:8px;width:100cqi;margin:0;padding:14px 20px 6px;background:var(--panel);border-bottom:1px solid var(--line);font:var(--w-medium) var(--fs-xs)/1 var(--font);letter-spacing:.04em;text-transform:uppercase;color:var(--muted)}
.dy-gn{font-family:var(--mono);color:var(--faint)}
.dy-empty{position:sticky;left:0;width:100cqi;margin:0;padding:28px 20px;color:var(--muted)}
@container (max-width:700px){.dy,.dy.ahead{--name:150px}.dy-name,.dy-tr{min-height:44px}.dy-acts .btn.sm{min-width:44px;height:44px;justify-content:center}.dy-al,.dy-ab,.dy-corner span{display:none}.dy-more,.dy-ask{padding:8px 12px}.dy-fold{min-height:44px;margin:-14px 0 -6px}.dy-name .key,.dy-st{display:none}.dy-name{padding-left:12px}.dy-steer{padding:8px 12px}}
@container main (max-width:900px){.fl-line{white-space:normal;font-size:var(--fs-xl)}.fl-tools{margin-left:0}.fl-bar{padding:12px}}
.fl-h{margin:0;font-size:var(--fs-m);font-weight:var(--w-strong);color:var(--ink);display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
/* An agent's own page: the top bar names it, so its page starts at what it holds, with its facts and its stop on that line. */
@media (min-width:641px){.ag-one>.phead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}}
.fl-h:has(>.ag-top){flex-wrap:nowrap;align-items:center;white-space:nowrap}
.fl-h>.ag-top{display:flex;align-items:center;justify-content:flex-end;gap:12px;flex:1;min-width:0}
.ag-sub{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}
.ag-sub>span+span::before{content:"·";margin:0 5px}
.fl-h>span{font-weight:400;color:var(--muted);font-size:var(--fs-s)}
.fl-note{margin:0;color:var(--muted);font-size:var(--fs-s);max-width:80ch}
.fl-note.bad{color:var(--bad-ink)}
.fl-empty{display:flex;flex-direction:column;align-items:flex-start;gap:12px;padding:20px;border:1px dashed var(--line2);border-radius:var(--r-l);color:var(--ink2);margin:0}
.fl-empty p{margin:0;max-width:70ch}
.ag-num{color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap}
.ag-tablebox{border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);overflow-x:auto}
.ag-table,.rn-items{width:100%;border-collapse:collapse;font-size:var(--fs-s)}
.ag-table th,.rn-items th{padding:10px 14px;text-align:left;font-weight:var(--w-medium);color:var(--muted);border-bottom:1px solid var(--line);white-space:nowrap}
.ag-table td,.rn-items td{padding:10px 14px;border-top:1px solid var(--line);vertical-align:middle}
.ag-table tr:first-child td,.rn-items tr:first-child td{border-top:0}
.ag-end{display:flex;flex-direction:column;align-items:flex-start;gap:8px}
.ag-st{display:inline-flex;align-items:center;gap:6px;white-space:nowrap;color:var(--ink2);font-size:var(--fs-s)}
.ag-dot{width:8px;height:8px;border-radius:var(--r-pill);flex:none;background:var(--faint)}
.ag-dot.working{background:var(--ok-ink)}
.ag-dot.stopped{background:transparent;box-shadow:inset 0 0 0 2px var(--warn-ink)}
.ag-cols{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:24px;align-items:start}
.ag-main,.ag-side{display:flex;flex-direction:column;gap:22px;min-width:0}
.ag-main>section,.ag-side>section{display:flex;flex-direction:column;gap:10px;min-width:0}
.ag-runs,.rn-steps,.ag-handed,.rn-proof{list-style:none;margin:0;padding:0;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.ag-run{display:grid;grid-template-columns:110px minmax(0,1fr) auto auto auto auto;gap:6px 12px;align-items:center;padding:8px 12px;border-top:1px solid var(--line);font-size:var(--fs-s)}
.ag-run:first-child,.rn-steps li:first-child,.ag-handed li:first-child,.rn-proof li:first-child{border-top:0}
.ag-run-st{font-size:var(--fs-xs);font-weight:var(--w-medium);color:var(--ok-ink);white-space:nowrap}
.ag-run-st.wait{color:var(--warn-ink)}
.ag-run-st.quiet{color:var(--muted)}
.ag-run-on{display:flex;gap:6px;align-items:baseline;min-width:0}
.ag-run-on>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.ag-run-on small{color:var(--muted);white-space:nowrap}
.ag-run-w{color:var(--muted);white-space:nowrap}
.ag-handed li,.rn-proof li{display:flex;gap:8px;align-items:baseline;flex-wrap:wrap;padding:8px 12px;border-top:1px solid var(--line);font-size:var(--fs-s)}
.ag-handed small{color:var(--muted)}
.ag-bars{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px;align-items:end;height:110px}
.ag-bar{display:flex;flex-direction:column;align-items:center;gap:4px;justify-content:flex-end;height:100%;min-width:0}
.ag-bar i{display:block;width:100%;max-width:26px;border-radius:var(--r-xs);background:var(--line2)}
.ag-bar.today i{background:var(--accent)}
.ag-bar small{font-size:var(--fs-xs);color:var(--muted);white-space:nowrap}
.ag-bar span{font-size:var(--fs-xs);color:var(--muted)}
.ag-dg{display:flex;flex-direction:column;gap:6px;padding:12px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);font-size:var(--fs-s)}
.ag-dg.ended{background:var(--sunken)}
.ag-dg p{margin:0}
.ag-dg h4{margin:4px 0 0;font-size:var(--fs-xs);font-weight:var(--w-medium);color:var(--muted)}
.ag-dg .btn{align-self:flex-start}
.ag-acts{display:flex;flex-wrap:wrap;gap:6px}
.ag-act{padding:2px 8px;border-radius:var(--r-pill);font-size:var(--fs-xs);border:1px solid var(--line2);color:var(--ink2)}
.ag-act.alone{background:var(--ok-bg);border-color:var(--ok-line);color:var(--ok-ink)}
.ag-act.ask{background:var(--warn-bg);border-color:var(--warn-line);color:var(--warn-ink)}
.ag-act.never{background:var(--bad-bg);border-color:var(--bad-line);color:var(--bad-ink)}
.ag-id{display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px 16px;margin:0;font-size:var(--fs-s)}
.ag-id dt{color:var(--muted)}
.ag-id dd{margin:0;min-width:0;overflow-wrap:anywhere}
.ag-id dd>a{display:inline-flex;align-items:center;min-height:24px}
.rn-sub{margin-left:4px;color:var(--muted);font-size:var(--fs-s)}
.rn-box{display:flex;flex-direction:column;gap:8px;padding:14px 16px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.rn-box h2{margin:0;font-size:var(--fs-s);font-weight:var(--w-strong);display:flex;gap:8px;flex-wrap:wrap}
.rn-box h2 span{font-weight:400;color:var(--muted)}
.rn-box blockquote{margin:0;padding-left:12px;border-left:3px solid var(--accent);white-space:pre-wrap;color:var(--ink)}
.rn-box p{margin:0}
.rn-ask{gap:12px}.rn-ask .fl-note{max-width:none}.rn-ask .fl-note a{color:var(--accent-ink);text-decoration:none}.rn-ask .fl-note a:hover{text-decoration:underline}
.rn-ask .chat-markdown-codeblock-header{display:none}
.rn-ask .fl-note+.rn-secret{border-top:1px solid var(--line);padding-top:12px}
.rn-say{display:grid;gap:8px;justify-items:start}.rn-say .field{width:100%}
.rn-steps li{display:grid;grid-template-columns:4ch minmax(0,1fr) auto;gap:10px;align-items:baseline;padding:8px 12px;border-top:1px solid var(--line);font-size:var(--fs-s)}
.rn-n{color:var(--muted);font-variant-numeric:tabular-nums;text-align:right}
.rn-what{min-width:0;overflow-wrap:anywhere}
.rn-steps time{color:var(--muted);white-space:nowrap}
.rn-title{overflow-wrap:anywhere}
.rn-filed,.rn-sum{margin:0;font-size:var(--fs-s)}
.rn-beside{display:flex;gap:8px;flex-wrap:wrap}
.rn-box.ended{border-left:3px solid var(--warn-ink)}
.rn-box h3{margin:4px 0 0}
.rn-left{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px;font-size:var(--fs-s)}
.rn-left .fl-note{margin-top:2px}
.rn-pages{display:flex;gap:16px}
.dg-row-acts{display:inline-flex;gap:6px;grid-row:1/3;grid-column:2}
.dg-give{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 12px}
.dg-cols{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:24px;align-items:start}
.dg-main{display:flex;flex-direction:column;gap:22px;min-width:0}
.dg-sec{display:flex;flex-direction:column;gap:10px;min-width:0}
.dg-agent{display:flex;align-items:center;gap:10px}
.dg-agent>span:not(.ag-tile){display:flex;flex-direction:column}
.dg-agent small{color:var(--muted);font-size:var(--fs-xs)}
.dg-fixed{margin:0}
.dg-reaches{border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);margin:0;padding:6px;display:flex;flex-direction:column;max-height:380px;overflow-y:auto}
.dg-reach{display:flex;align-items:center;gap:10px;padding:8px 10px 8px calc(10px + var(--d) * 18px);border-radius:var(--r-s);cursor:pointer;font-size:var(--fs-s)}
.dg-reach:hover{background:var(--hover)}
.dg-reach:has(input:checked){background:var(--accent-soft)}
.dg-reach small{margin-left:auto;color:var(--muted);text-align:right;font-size:var(--fs-xs)}
.dg-or{margin:8px 10px 2px;color:var(--muted);font-size:var(--fs-xs)}
.dg-presets{display:flex;gap:8px;flex-wrap:wrap}
.dg-acts{display:flex;flex-direction:column;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.dg-act{display:flex;align-items:center;justify-content:space-between;gap:8px 16px;padding:8px 12px;border-top:1px solid var(--line);flex-wrap:wrap}
.dg-act:first-child{border-top:0}
.dg-aw{display:flex;flex-direction:column;font-size:var(--fs-s);min-width:0}
.dg-lock{display:inline-flex;align-items:center;gap:4px;color:var(--warn-ink);font-size:var(--fs-xs)}
.dg-act [data-value=alone]:disabled{cursor:not-allowed;text-decoration:line-through}
.dg-terms{display:flex;gap:16px;flex-wrap:wrap}
.dg-terms label{display:flex;flex-direction:column;gap:6px;font-size:var(--fs-s);color:var(--muted)}
.dg-bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.dg-bar .sp{flex:1}
.dg-bar .btn.stop:hover{background:var(--bad-bg);color:var(--bad-ink);border-color:var(--bad-line)}
.dg-side{position:sticky;top:calc(var(--topbar) + 16px);display:flex;flex-direction:column;gap:12px;padding:16px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.dg-plain p{margin:0 0 8px;font-size:var(--fs-s);line-height:1.5}
.dg-diff{list-style:none;margin:0;padding:8px;border-radius:var(--r-m);background:var(--sunken);font:var(--fs-xs)/1.6 var(--mono)}
.dg-diff .del{color:var(--bad-ink)}
.dg-diff .add{color:var(--ok-ink)}
.dg-diff .same{color:var(--muted)}
@container main (max-width:980px){.ag-cols,.dg-cols{grid-template-columns:minmax(0,1fr)}.dg-side{position:static}}
@container main (max-width:720px){.fl-frow{grid-template-columns:minmax(0,1fr) auto}.fl-fwho{grid-column:1/-1}.fl-fw{grid-column:1}.ag-run{grid-template-columns:minmax(0,1fr) auto auto}.ag-run-st{grid-column:1/-1}.ag-run-on{grid-column:1/-1}
.ag-table thead{display:none}.ag-table,.ag-table tbody,.ag-table tr,.ag-table td{display:block}.ag-table tr{padding:10px 14px;border-top:1px solid var(--line)}.ag-table tr:first-child{border-top:0}.ag-table td{padding:3px 0;border:0}.ag-table td[data-label]{display:flex;gap:10px;align-items:center}.ag-table td[data-label]::before{content:attr(data-label);color:var(--muted);min-width:84px}}
@media (max-width:640px){.dg-act .vt-seg{width:100%}}
`;
