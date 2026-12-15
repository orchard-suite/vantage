/** One item's page (item-page.ts): the track of its states, the band of moves, its facts, its warning, its parts, its history, and the folds at its foot. */
export const ITEM_CSS = `
.item-case{max-width:880px;gap:18px}
.it-trackbox{margin:2px 0 0}
.cs-part ol{display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;list-style:none;margin:0;padding:0}
.cs-part li{display:inline-flex;align-items:center;gap:6px;min-width:0}
.cs-part li a{display:inline-flex;align-items:center;min-height:24px;color:var(--muted);text-decoration:none;overflow-wrap:anywhere}
.cs-part li a:hover{color:var(--ink);text-decoration:underline}
.it-fc{display:flex;flex-direction:column;gap:10px;padding:14px 16px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.it-fc[data-review]{box-shadow:inset 3px 0 0 var(--accent)}
.it-fc-h{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 12px}
.it-fc-h h2{margin:0;font:400 var(--fs-3xl)/1.15 var(--display);letter-spacing:-.01em;color:var(--ink)}
.it-fc-sub{color:var(--muted);font-size:var(--fs-m)}
.it-fc-line{position:relative;height:34px;margin:4px 8px 0}
.it-fc-line::before{content:"";position:absolute;left:0;right:0;top:8px;height:2px;background:var(--line2);border-radius:var(--r-pill)}
.it-fc-today{position:absolute;left:0;top:3px;width:2px;height:12px;background:var(--ink2)}
.it-fc-band{position:absolute;top:4px;height:10px;border-radius:var(--r-pill);background:var(--accent-soft);border:1px solid var(--accent)}
.it-fc-p50{position:absolute;top:1px;width:2px;height:16px;margin-left:-1px;background:var(--accent)}
.it-fc-l{position:absolute;top:20px;transform:translateX(-50%);white-space:nowrap;color:var(--muted);font-size:var(--fs-s)}
.it-fc-l0{left:0;transform:none}
.it-fc-basis{margin:0;color:var(--muted);font-size:var(--fs-m);line-height:1.5}
.it-fc-basis a{color:var(--accent-ink)}
.it-path{display:flex;flex-direction:column;gap:10px;padding:14px 16px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.it-path-h{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 12px}
.it-path-h h3{margin:0;font:var(--w-medium) var(--fs-l)/1.3 var(--font);color:var(--ink)}
.it-path-h span,.it-path-time,.it-path-more{margin:0;color:var(--muted);font-size:var(--fs-m)}
.it-path h4{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 8px;margin:0 0 6px;font:var(--w-medium) var(--fs-s)/1.4 var(--font);color:var(--ink2)}
.it-path h4 a{color:var(--ink)}
.it-path h4 span{font-weight:400;color:var(--muted)}
.it-path-person ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px;font-size:var(--fs-m)}
.it-path-person li{padding:6px 10px;border-radius:var(--r-m);background:var(--accent-soft);color:var(--ink)}
.it-path-person li::first-letter{text-transform:uppercase}
.it-path-person a,.it-path-lane a{color:var(--accent-ink)}
.it-path-lanes{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px 24px}
.it-path-lane ol{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:2px}
.it-path-lane li{display:flex;align-items:center;gap:8px;min-height:28px;min-width:0;padding:0 6px;border-radius:var(--r-m);font-size:var(--fs-m)}
.it-path-lane li[data-why=target]{box-shadow:inset 3px 0 0 var(--accent);background:var(--accent-soft)}
.it-path-lane li>a,.it-path-lane li>.t{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.it-path-lane .st,.it-path-lane .end{flex:none;color:var(--muted);font-size:var(--fs-s);font-variant-numeric:tabular-nums}
.it-chain{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px 24px}
.it-chain h3{margin:0 0 6px;font:var(--w-medium) var(--fs-s)/1.4 var(--font);color:var(--muted)}
.it-chain ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px}
.it-chain li{display:flex;align-items:center;gap:8px;min-height:28px;min-width:0;font-size:var(--fs-m)}
.it-chain .key{flex:none;color:var(--muted);font-variant-numeric:tabular-nums}
.it-chain .t{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ink)}
.it-chain .st{flex:none;color:var(--muted);font-size:var(--fs-s)}
.it-track{list-style:none;margin:0;padding:0;display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr)}
.it-track li{position:relative;display:flex;flex-direction:column;align-items:center;gap:8px;text-align:center;font-size:var(--fs-s);line-height:1.3;color:var(--faint)}
.it-track li::before{content:"";position:absolute;top:9px;right:50%;width:100%;height:2px;background:var(--line2)}
.it-track li:first-child::before{display:none}
.it-track li.past::before,.it-track li.now::before{background:var(--accent)}
.it-track i{position:relative;z-index:1;box-sizing:border-box;width:20px;height:20px;border-radius:var(--r-pill);background:var(--panel);border:2px solid var(--line2)}
.it-track .past{color:var(--muted)}
.it-track .past i{background:var(--accent);border-color:var(--accent)}
.it-track .now{color:var(--ink);font-weight:var(--w-strong)}
.it-track .now i{background:var(--bg);border-color:var(--accent);box-shadow:0 0 0 5px var(--accent-soft)}
.it-track span{padding:0 2px;overflow-wrap:anywhere}
.it-track-now{display:none;margin:10px 0 0;color:var(--muted);font-size:var(--fs-s);text-align:center}
.it-track-now b{color:var(--ink);font-weight:var(--w-strong)}
.it-band{display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px;padding:12px 14px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.it-band.yours{border-color:var(--line2);box-shadow:inset 3px 0 0 var(--accent)}
.it-who{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;margin:0;color:var(--muted);font-size:var(--fs-m)}
.it-who>b{color:var(--ink);font-weight:var(--w-strong)}
.it-state{display:inline-flex;align-items:center;gap:6px;color:var(--ink);font-weight:var(--w-medium)}
.it-moves{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-left:auto}
.it-moves .item-more{margin-left:0}
.it-band>form,.it-band>.work-error{flex:1 1 100%;margin:0}
form.it-note{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
form.it-note .field{flex:1 1 220px;height:30px}
.it-days label{display:inline-flex;align-items:center;gap:6px;color:var(--muted);font-size:var(--fs-s)}
.it-days .field{flex:0 1 auto}
.it-holder{display:inline-flex;align-items:center;gap:6px}
.it-facts{display:flex;flex-wrap:wrap;align-items:center;gap:6px 18px;margin:0;color:var(--muted);font-size:var(--fs-s)}
.it-facts>span{display:inline-flex;flex-wrap:wrap;align-items:center;gap:6px}
.it-facts b{color:var(--ink2);font-weight:var(--w-medium)}
.it-facts>form{flex:1 1 100%}
.it-fact-btn{display:inline-flex;align-items:center;gap:5px;min-height:24px;padding:0;border:0;background:none;color:var(--muted);font:inherit;cursor:pointer}
.it-fact-btn:hover{color:var(--ink)}
.it-main{display:flex;flex-direction:column;gap:28px;min-width:0;margin-top:8px}
.it-main>*{margin:0}
.it-folds{display:flex;flex-direction:column;border-top:1px solid var(--line)}
.it-fold{border-bottom:1px solid var(--line)}
.it-fold>summary{list-style:none;display:flex;align-items:center;gap:8px;min-height:44px;cursor:pointer;font-size:var(--fs-m);color:var(--ink2)}
.it-fold>summary::-webkit-details-marker{display:none}
.it-fold>summary>svg{color:var(--muted);transform:rotate(-90deg)}
.it-fold[open]>summary>svg{transform:none}
.it-fold>summary>b{font-weight:var(--w-medium)}
.it-fold>summary>span{color:var(--muted)}
.it-fold>summary:hover{color:var(--ink)}
.it-fold-body{padding:2px 0 18px}
.it-basis{margin:8px 0 0;color:var(--muted);font-size:var(--fs-s);line-height:1.5}
@container main (max-width:640px){
.it-track span{display:none}
.it-track-now{display:block}
.it-moves{margin-left:0;width:100%}
.it-moves>.btn{flex:1 1 auto;justify-content:center;min-height:44px}
.it-fact-btn{min-height:44px}
.item-parts a.k{display:inline-flex;align-items:center;min-height:44px}
}
.item-wait{padding:12px 16px;border-radius:var(--r-l);background:var(--warn-bg);color:var(--warn-ink);line-height:1.45}
.item-wait b{display:block;margin-bottom:2px}
.item-wait a{color:inherit}
.item-wait ul{margin:4px 0 6px;padding-left:18px}
.ins-card .ins-lead{font-size:var(--fs-l);line-height:1.45;margin:0 0 12px;text-wrap:pretty}
.ins-card .ins-acts{display:flex;flex-wrap:wrap;align-items:flex-start;gap:6px}
.ins-card .ins-place{color:var(--muted);font-size:var(--fs-s);margin:8px 0 16px}
.item-head .ws-meta{flex-wrap:wrap;gap:4px 14px;margin:0}
.item-head .ws-meta a{display:inline-flex;align-items:center;min-height:24px;color:var(--accent-ink);text-decoration:none}
.item-head h1{margin:0;font-size:26px;line-height:1.22}
.item-more{position:relative;margin-left:auto}
.item-more>summary{list-style:none}
.item-more:not(.item-hand)>summary{width:28px;padding:0;justify-content:center}
.item-more>summary::-webkit-details-marker{display:none}
.item-hand+.item-more{margin-left:0}
.sg-foot .snooze>.menu{top:auto;bottom:calc(100% + 4px)}
.iq{margin:12px 0}.iq>:has(>[data-pending-question]){margin:0}.iq [data-pending-question]{border-radius:var(--r-l) var(--r-l) 0 0;padding:8px 0 4px}.iq [data-pending-question]>button{display:none}.iq-box{display:flex;flex-direction:column;gap:6px;padding:8px 12px;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--panel)}.iq>:has(>[data-pending-question])~.iq-box,.iq>[data-pending-question]~.iq-box{border-top-left-radius:0;border-top-right-radius:0}.iq-box .field{max-width:none;resize:vertical}
.iq-foot{display:flex;align-items:center;gap:8px;justify-content:flex-end}.iq-said{margin-right:auto;color:var(--muted);font-size:var(--fs-s)}
.iq-head{margin:0 0 8px;display:grid;gap:4px}.iq-h{margin:0;font:600 var(--fs-xl)/1.3 var(--font);color:var(--ink);overflow-wrap:anywhere}
.iq-why{margin:0;color:var(--ink2);max-width:80ch}.iq-why b{color:var(--ink);font-weight:600}
.iq-silent{margin:0;color:var(--muted);font-size:var(--fs-s)}
.iq-ways{display:grid;gap:6px;margin:6px 0 0}.iq-out{display:flex;flex-wrap:wrap;align-items:center;gap:8px;color:var(--muted);font-size:var(--fs-s)}.iq-explained{margin:0;padding:8px 12px;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--bg2);color:var(--ink);max-width:80ch;display:grid;gap:4px}.iq-explained p{margin:0;white-space:pre-wrap}.iq-explained span{color:var(--muted);font-size:var(--fs-s)}
.iq-because{margin:6px 0 0;padding:6px 12px;border:1px solid var(--ok-line);border-radius:var(--r-l);background:var(--ok-bg);color:var(--ink);max-width:80ch}.iq-because b{color:var(--ok-ink);font-weight:600}
.it-held{color:var(--warn-ink);font-weight:var(--w-medium)}
.snooze-day{display:flex;flex-wrap:wrap;align-items:end;gap:6px;padding:8px;border-top:1px solid var(--line)}.snooze-day label{display:flex;flex-direction:column;gap:4px;font-size:var(--fs-s);color:var(--muted)}
.item-more>.menu{position:absolute;right:0;top:calc(100% + 4px);z-index:6;min-width:180px}
.item-start>.menu{width:320px}
.item-start>.menu>p{margin:6px 10px;white-space:normal}
.item-quiet>summary{list-style:none;display:inline-flex;align-items:center;gap:6px;min-height:28px;color:var(--muted);font-size:var(--fs-s);cursor:pointer}
.item-quiet>summary::-webkit-details-marker{display:none}
.item-quiet>summary:hover{color:var(--ink)}
.item-quiet[open]>summary{margin-bottom:8px}
.item-history li.note::before{border-color:var(--line2);background:var(--panel)}
.item-history li.note>.dec-body{padding:10px 12px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--panel);font-size:var(--fs-m)}
.item-say{margin:14px 0 0}
.item-say .field{max-width:none}
.work-note textarea{resize:vertical}
.work-note-reach{margin:0;color:var(--muted);font-size:var(--fs-s);line-height:1.45}
.rec-props .role{display:inline-flex;align-items:center;height:20px;padding:0 7px;border:1px solid var(--line2);border-radius:var(--r-pill);font-size:var(--fs-s);color:var(--ink2)}
.rec-props .since{color:var(--muted)}
.rec-props .none{color:var(--muted)}
.rec-props code{font:510 var(--fs-xs) var(--mono);overflow-wrap:anywhere}
.item-sec h2,.work-standing h2,.item-talk h2,.work-body>h2{margin:0 0 10px;font:var(--w-strong) var(--fs-l) var(--font);letter-spacing:var(--tight);color:var(--ink)}
.item-talk h2 span{color:var(--muted);font-weight:400}
.item-talk h2:not(:first-child){margin-top:26px}
.item-history{list-style:none;margin:0;padding:0 0 0 18px;border-left:1px solid var(--line2);display:flex;flex-direction:column;gap:10px;font-size:var(--fs-s);color:var(--ink2)}
.item-history li{position:relative;display:flex;flex-direction:column;gap:1px;line-height:1.5;overflow-wrap:anywhere}
.item-history .item-said{display:flex;gap:6px;align-items:flex-start}
.item-history .item-said>.avatar,.item-history .item-said>.ag-face,.item-history .item-said>.sysface{margin-top:2px}
.item-history time{font-size:var(--fs-xs);color:var(--muted);font-variant-numeric:tabular-nums}
.item-history li::before{content:"";position:absolute;left:-22.5px;top:6px;width:8px;height:8px;border-radius:var(--r-pill);background:var(--panel);border:1.5px solid var(--line2)}
.item-history li:first-child::before{border-color:var(--accent);background:var(--accent)}
.work-body{padding:0;border:0;background:none;margin-bottom:8px}
.item-progress{display:flex;align-items:center;gap:10px;margin:0 0 10px;color:var(--muted);font-size:var(--fs-s)}
.item-progress progress{flex:1 1 auto;max-width:320px;height:6px;border:0;border-radius:var(--r-pill);background:var(--line);overflow:hidden;appearance:none}
.item-progress progress::-webkit-progress-bar{background:var(--line);border-radius:var(--r-pill)}
.item-progress progress::-webkit-progress-value{background:var(--ok-ink);border-radius:var(--r-pill)}
.item-progress progress::-moz-progress-bar{background:var(--ok-ink);border-radius:var(--r-pill)}
.item-parts{list-style:none;margin:0 0 10px;padding:0;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.item-parts li{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;padding:8px 12px;border-top:1px solid var(--line)}
.item-parts li:first-child{border-top:0}
.item-parts .dot{flex:none;width:8px;height:8px;border-radius:var(--r-pill);background:var(--faint)}
.item-parts li.in-progress .dot{background:var(--warn-ink)}
.item-parts li.done .dot{background:var(--ok-ink)}
.item-parts .k{font-family:var(--mono);font-size:var(--fs-s)}
.item-parts .t{flex:1 1 220px;min-width:0}
.item-parts .m{color:var(--muted);font-size:var(--fs-s)}
.item-parts .m.sets{color:var(--warn-ink)}
.work-part,.work-unknown,.work-stamp{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.work-part .field,.work-unknown .field,.work-stamp .field{height:30px;min-width:min(200px,100%)}
.item-links{display:flex;flex-direction:column;gap:14px}
.item-links h3{margin:0 0 4px;font-size:var(--fs-s);font-weight:600;color:var(--muted)}
.item-links ul{list-style:none;margin:0;padding:0}
.item-links li{margin:2px 0;overflow-wrap:anywhere}
.item-links li>a{display:inline-block;min-height:24px;line-height:24px}
.item-links .t{color:var(--muted)}
`;

/** A goal on its page and in its workspace's goals view (goal-view.ts, VAN-3085). */
export const GOAL_CSS = `
.gl-head{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;margin-bottom:10px}
.gl-bar{display:inline-flex;align-items:center;gap:8px;min-width:140px}
.gl-track{position:relative;display:inline-flex;width:120px;height:8px;border-radius:var(--r-pill);background:var(--well);overflow:hidden}
.gl-pace{position:absolute;top:0;bottom:0;width:2px;margin-left:-1px;background:var(--ink)}
.gl-bar.behind b,.gl-pacew.behind{color:var(--warn-ink)}
.gl-pacew{color:var(--muted);font-size:var(--fs-s)}
.gl-track i{display:block;height:100%}
.gl-a,.gl-parts .gl-a{background:var(--accent)}
.gl-t,.gl-parts .gl-t{background:color-mix(in srgb,var(--accent) 45%,var(--panel))}
.gl-parts{display:flex;flex-wrap:wrap;gap:4px 16px;margin:0 0 10px;color:var(--muted);font-size:var(--fs-s)}
.gl-parts i{display:inline-block;width:10px;height:10px;margin-right:6px;vertical-align:-1px;border-radius:var(--r-2xs)}
.gl-area-a{fill:var(--accent)}
.gl-area-t{fill:color-mix(in srgb,var(--accent) 45%,var(--panel))}
.gl-ka{fill:var(--accent)}
.gl-kt{fill:color-mix(in srgb,var(--accent) 45%,var(--panel))}
.gl-att{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px}
.gl-att li{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:baseline;font-size:var(--fs-s)}
.gl-att .m{color:var(--muted);font-family:var(--mono)}
.gl-bar b{font-weight:var(--w-strong);font-size:var(--fs-s)}
.gl-basis,.gl-none,.gl-src{color:var(--muted);font-size:var(--fs-s)}
.gl-tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:0 0 10px}
.gl-tiles div{padding:10px 12px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--panel)}
.gl-tiles small{display:block;color:var(--muted);font-size:var(--fs-xs)}
.gl-tiles strong{font-size:var(--fs-m);font-weight:var(--w-strong)}
.gl-chart{display:block;width:100%;max-width:640px;height:auto;margin:4px 0 10px}
.gl-dot{fill:var(--accent)}
.gl-base,.gl-target{stroke:var(--line2);stroke-dasharray:4 4}
.gl-target{stroke:var(--ok-line)}
.gl-tick{fill:var(--muted);font-size:11px}
.gl-form{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:0 0 10px}
.gl-form .field{height:30px;min-width:min(160px,100%)}
.gl-form [name=value],.gl-form [name=points]{flex:0 1 200px}
.gl-form [name=note]{flex:1;min-width:min(220px,100%)}
.gl-conf{display:inline-flex;align-items:center;gap:6px;font-size:var(--fs-s);color:var(--ink2);white-space:nowrap}
.gl-conf-steps{display:inline-flex;align-items:flex-end;gap:2px;height:12px}
.gl-conf-steps i{width:4px;border-radius:var(--r-2xs);background:var(--line2)}
.gl-conf-steps i:nth-child(1){height:5px}.gl-conf-steps i:nth-child(2){height:8px}.gl-conf-steps i:nth-child(3){height:12px}
.gl-conf.high .on{background:var(--ok-ink)}.gl-conf.medium .on{background:var(--warn-ink)}.gl-conf.low .on{background:var(--bad-ink)}
.gl-conf.low{color:var(--bad-ink)}
.gl-sure{margin:0 0 10px;font-size:var(--fs-s)}
.gl-conf-pick{display:inline-flex;gap:4px}
.gl-warn{margin:6px 0;padding:8px 12px;border-radius:var(--r-m);background:var(--warn-bg);color:var(--warn-ink);font-size:var(--fs-s)}
.gl h3{margin:14px 0 6px;font-size:var(--fs-m)}
.gl-line{margin:0 0 12px}
.gl-steps{list-style:none;margin:8px 0 0;padding:0;display:flex;flex-direction:column;gap:6px}
.gl-step{margin-left:calc(var(--depth) * 20px)}
.gl-step-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;padding:8px 12px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--panel)}
.gl-step.self>.gl-step-row{border-color:var(--accent);border-left-width:3px}
.gl-step-row .k{font:510 var(--fs-s) var(--mono)}
.gl-step-row .t{flex:1;min-width:min(200px,100%)}
.gl-step-row .m{color:var(--muted);font-size:var(--fs-s)}
.gl-beside{margin:4px 0 0 20px;font-size:var(--fs-s)}
.gl-beside summary{color:var(--muted);cursor:pointer}
.gl-beside ul{list-style:none;margin:6px 0 0;padding:0;display:flex;flex-direction:column;gap:4px}
.gl-kids,.gl-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
.gl-kids li,.gl-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;padding:8px 12px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--panel)}
.gl-row{margin-left:calc(var(--depth) * 20px)}
.gl-kids .k,.gl-row .k{font:510 var(--fs-s) var(--mono)}
.gl-kids .t,.gl-row .t{flex:1;min-width:min(200px,100%)}
.gl-kids .m,.gl-row .m{color:var(--muted);font-size:var(--fs-s)}
.gl-row .gl-warn{flex-basis:100%;margin:0}
.gl-up{margin:0 0 10px;font-size:var(--fs-s);color:var(--ink2)}
.gl-boards{display:flex;flex-wrap:wrap;gap:4px 16px;margin:8px 0 0;font-size:var(--fs-s)}
.gl-total{margin:0 0 10px;font-size:var(--fs-s);color:var(--ink2)}
.dec-page section > h2 .ct{margin-left:8px;color:var(--muted);font-weight:400}
.gl-dropped{margin:14px 0 0}
.gl-dropped summary{cursor:pointer;font-size:var(--fs-s);color:var(--muted)}
.gl-reports{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:6px 16px}
.gp-round{display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px;padding:12px 14px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--well)}
.gp-round.done{border-color:var(--ok-line);background:var(--ok-bg)}
.gp-round-text{flex:1;min-width:min(260px,100%);font-size:var(--fs-s);color:var(--ink2)}
.gp-round-text b{color:var(--ink)}
.gp-ask{margin-left:6px;color:var(--muted)}
.gp-goal{display:flex;flex-direction:column;gap:10px;padding:14px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--panel)}
.gp-goal-head{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px}
.gp-goal-head h2{flex:1;min-width:min(200px,100%);margin:0;font-size:var(--fs-m)}
.gp-goal-head .k{font:510 var(--fs-s) var(--mono)}
.gp-goal-head .m{color:var(--muted);font-size:var(--fs-s)}
.gp-goal .gl-warn,.gp-goal .gl-form{margin:0}
.gp-sent{display:inline-flex;align-items:center;gap:4px;font-size:var(--fs-s);color:var(--ok-ink)}
.gp-sent.changed{color:var(--warn-ink)}
.gp-field{display:flex;flex-direction:column;gap:6px;padding-top:10px;border-top:1px solid var(--line)}
.gp-field-head{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;min-height:28px}
.gp-name{font-weight:var(--w-strong);font-size:var(--fs-s)}
.gp-how{color:var(--muted);font-size:var(--fs-xs)}
.gp-field.drafted .gp-how:first-of-type{color:var(--warn-ink)}
.gp-acts{display:inline-flex;gap:4px;margin-left:auto}
.gp-acts .btn{display:inline-flex;align-items:center;gap:4px}
.gp-words{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.5}
.gp-edit{display:flex;flex-direction:column;gap:6px}
.gp-text{width:100%;height:auto;min-height:96px;padding:8px 10px;line-height:1.5;resize:vertical}
.gp-edit-row{display:flex;align-items:center;gap:6px}
.gp-count{margin-right:auto;color:var(--muted);font-size:var(--fs-xs)}
.gp-count.over{color:var(--bad-ink)}
@media (max-width:640px){.gl-tiles{grid-template-columns:1fr}.gl-row{margin-left:calc(var(--depth) * 10px)}}
`;
