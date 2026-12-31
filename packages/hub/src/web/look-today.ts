/**
 * Today's look (VAN-5057, VAN-5045): one line with the date in the display
 * serif and the counts as links; the day as a stage across the top; the
 * next ask as the one raised card, the queue under it in a quiet panel;
 * the instruments beside them, each a big number, one sentence, and a
 * small picture. A color here always means a field: an ask's lane, a
 * run's state, a goal behind its pace, a program's health. Under 1100
 * pixels the instruments flow under the asks; on a phone they scroll
 * sideways and the stage gives way to the day's instrument. Your day's
 * ribbon has its own look (look-day.ts); its transcript reader is here.
 */
export const TODAY_CSS = `
.td-page{display:flex;flex-direction:column;gap:12px;width:100%;padding:2px 0 48px}
:is(.td-page,.tb-page)>.phead{padding:0;border:0;column-gap:14px;min-height:40px}
:is(.td-page,.tb-page)>.phead>.plead{grid-column:1;grid-row:1}
:is(.td-page,.tb-page)>.phead>.pacts{grid-column:3;grid-row:1}
:is(.td-page,.tb-page)>.phead .pmain{flex-direction:row;flex-wrap:wrap;align-items:baseline;gap:2px 18px}
:is(.td-page,.tb-page)>.phead h1{white-space:nowrap}
.tb-page:empty{display:none}
.topbar:has(.tb-page:not(:empty)){flex-wrap:nowrap;min-height:52px;padding-block:5px}
.topbar:has(.tb-page:not(:empty)) :is(.crumb,.crumb-ph){display:none}
/* The headline in the top bar: one line beside the bar's own controls. */
.tb-page{flex:1 1 auto;min-width:0}
.td-page.barred{margin-top:-14px}
.tb-page:not(:empty)+.sp{display:none}
.tb-page h1{font-size:var(--fs-2xl)}
.tb-page .td-facts{flex-wrap:nowrap;gap:4px 14px;font-size:var(--fs-s);white-space:nowrap}
.tb-page .td-facts b{font-size:var(--fs-xl)}
.tb-page .pmain{flex-wrap:nowrap}
.tb-page>.phead{min-height:0}
.tb-page~.kbtn{min-width:200px}
@container main (max-width:1389px){.tb-page:has(.td-facts) .td-dl{display:none}.tb-page:has(.td-facts) .td-ds{display:inline}.tb-page .td-cl{display:none}.tb-page~.kbtn{min-width:0}.tb-page~.kbtn :is(.sp,kbd){display:none}}
.td-ds{display:none}
.td-facts{flex:1;display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 18px;margin:0;font-size:var(--fs-m);color:var(--muted)}
.td-facts a,.td-facts span{display:inline-flex;align-items:baseline;gap:6px;min-height:24px;color:var(--muted);text-decoration:none}
.td-facts a:hover{color:var(--ink)}
.td-facts b{font:400 var(--fs-2xl)/1 var(--display);color:var(--ink);font-variant-numeric:lining-nums}
.td-line{display:flex;align-items:center;gap:8px;min-height:40px}
.td-line .td-facts b{font-size:var(--fs-xl)}
.td-facts a.warn b{color:var(--accent-ink)}
.td-eda{display:inline-flex;align-items:center;gap:6px;margin-left:auto}
.td-eda+.btn{margin-left:0}
.td-more{list-style:none;margin:0;padding:4px 12px;display:flex;flex-direction:column}
.td-more li{display:flex;align-items:center;gap:10px;padding:6px 0;color:var(--muted);line-height:1.4}
.td-more li+li{border-top:1px solid var(--line)}
.td-more li>span{flex:1;min-width:0}
.td-more b{color:var(--ink);font-weight:var(--w-medium)}
.es{display:flex;flex-direction:column;align-items:flex-start;gap:6px;margin-top:8px}
.es p{margin:0;font-size:var(--fs-s);line-height:1.45;overflow-wrap:anywhere;text-wrap:pretty}
.es .es-what{color:var(--ink2)}
.es .es-start{color:var(--muted)}
.es .btn{margin-top:4px}
.es-l .es-what{font-size:var(--fs-m)}
.st-row.es-spot{grid-template-columns:minmax(0,1fr);align-items:start}
.es-spot>b{font-weight:var(--w-medium)}
.es-edit{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:6px 12px;align-items:center}
.es-edit label{display:contents}
.es-edit label>span{color:var(--muted);font-size:var(--fs-s)}
.es-failed{flex-direction:row;gap:8px;color:var(--muted)}
.es-failed>svg{flex:none;margin-top:2px;color:var(--warn-ink)}
.td-cols{display:grid;grid-template-columns:minmax(0,1fr) minmax(280px,380px);gap:20px 28px;align-items:start}
.td-cols.alone{grid-template-columns:minmax(0,1fr)}
.td-main,.td-side{display:flex;flex-direction:column;gap:14px;min-width:0}
.td-page.editing .wg{border-radius:var(--r-l);outline:1px dashed var(--accent);outline-offset:0}
.td-page.editing .wg:not(.wg-ins){padding:8px 10px}
.td-page.editing .td-main,.td-page.editing .td-side,.td-page.editing .td-foot{gap:24px}
.wg-sz{margin-right:auto}
.wg{min-width:0;scroll-margin-top:16px}
.wg-mini{list-style:none;margin:6px 0 0;padding:0}
.wg-mini li{display:flex;align-items:baseline;gap:10px;padding:8px 0;font-size:var(--fs-s)}
.wg-mini li+li{border-top:1px solid var(--line)}
.wg-mini .ring,.wg-mini .wg-hd{flex:none;align-self:center}
.wg-mini .key{flex:none}
.wg-mini a:not(.key){flex:1 1 auto;min-width:0;min-height:24px;line-height:24px;color:var(--ink);text-decoration:none;overflow-wrap:anywhere}
.wg-mini a:not(.key):hover{text-decoration:underline;text-underline-offset:3px}
.wg-mini .wg-w{flex:none;color:var(--muted);white-space:nowrap}
.wg-mini .wg-w[data-tone=ask]{color:var(--accent-ink)}
.wg-mini .wg-w[data-tone=late]{color:var(--warn-ink)}
.wg-hd{width:9px;height:9px;border-radius:var(--r-pill);background:var(--health-ok)}
.wg-hd.g-warn{background:var(--health-risk)}
.wg-hd.g-bad{background:var(--health-off)}
.wg-h{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;min-height:28px}
.wg-name{display:inline-flex;align-items:center;gap:7px;margin:0;font:var(--w-medium) var(--fs-s)/1 var(--font);letter-spacing:var(--caps-track);text-transform:uppercase;color:var(--muted)}
.wg-name>svg{color:var(--faint)}
.wg-c{font:400 var(--fs-s)/1 var(--mono);letter-spacing:0;color:var(--faint)}
.wg-hint{font-size:var(--fs-s);color:var(--muted)}
.wg-g{flex:1}
.wg-more{display:inline-flex;align-items:center;gap:2px;min-height:24px;font-size:var(--fs-s);color:var(--muted);text-decoration:none;white-space:nowrap}
.wg-more:hover{color:var(--ink)}
.wg-x{display:inline-grid;place-items:center;width:26px;height:26px;padding:0;border:0;border-radius:var(--r-s);background:none;color:var(--muted);cursor:pointer}
.wg-x:hover{background:var(--hover);color:var(--ink)}
.wg-ed{display:flex;flex:0 1 auto;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:6px;margin-top:4px;padding:6px 0 2px}
.td-page.editing .wg-x{display:none}
.td-page.editing .wg-more{display:none}
.wg-sz{display:inline-flex;gap:2px;padding:2px;border-radius:var(--r-s);background:var(--sunken);box-shadow:inset 0 0 0 1px var(--line)}
.wg-sz button{min-width:26px;height:24px;padding:0 8px;border:0;border-radius:var(--r-xs);background:none;color:var(--muted);font:var(--w-medium) var(--fs-xs)/1 var(--font);cursor:pointer}
.wg-sz button[aria-checked=true]{background:var(--accent);color:var(--on-accent)}
.wg-sz button:disabled{color:var(--faint);cursor:default}
.wg-ins{padding:12px 16px 16px;border-radius:var(--r-l);background:var(--raise);box-shadow:inset 0 0 0 1px var(--line)}
.wg-ins .wg-h{margin:-4px -4px 0 0}
.wg-v{display:flex;align-items:flex-end;gap:12px;margin-top:8px}
.wg-n{font:400 36px/1 var(--display);letter-spacing:-.01em;color:var(--ink);font-variant-numeric:lining-nums}
.wg-n.warn{color:var(--accent-ink)}
.wg-sum{flex:1;min-width:0;padding-bottom:3px;font-size:var(--fs-s);line-height:1.4;color:var(--ink2);overflow-wrap:anywhere;text-wrap:pretty}
.wg-viz{flex:none;display:flex;align-items:flex-end;padding-bottom:3px}
.wg-body{margin-top:12px;padding-top:4px;border-top:1px solid var(--line)}
.wg-none{margin:8px 0 0;font-size:var(--fs-s);color:var(--faint)}
.wg-note{margin:8px 0 0;font-size:var(--fs-s);color:var(--muted)}
.wg-note a{color:var(--ink2)}
.wg-spark{display:flex;align-items:flex-end;gap:2px;width:96px;height:24px}
.wg-spark i{flex:1;min-width:3px;border-radius:var(--r-2xs) var(--r-2xs) 0 0;background:var(--line2)}
.wg-spark.ok i.on{background:var(--health-ok)}
.wg-marks{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:3px;max-width:96px}
.wg-marks i,.wg-rs i{width:9px;height:9px;border-radius:50%;background:var(--k)}
.rs-working{--k:var(--run-work)}.rs-waiting{--k:var(--run-wait)}.rs-finished{--k:var(--run-done)}.rs-failed,.rs-stopped{--k:var(--run-stop)}
.wg-dots{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:3px;max-width:110px}
.wg-dots i{width:9px;height:9px;border-radius:var(--r-2xs);background:var(--health-ok)}
.wg-dots i.g-warn{background:var(--health-risk)}
.wg-dots i.behind{background:var(--run-wait)}
.wg-dots i.g-bad{background:var(--health-off)}
.wg-stack{display:flex;gap:2px;width:96px;height:8px;border-radius:var(--r-pill);overflow:hidden}
.wg-stack i{min-width:3px}
.wg-stack .t-ok{background:var(--health-ok)}.wg-stack .t-blue{background:var(--path-blue)}.wg-stack .t-violet{background:var(--path-violet)}.wg-stack .t-slate{background:var(--line2)}.wg-stack .t-faint{background:var(--faint)}
.wg-runs,.ak-list,.td-goals{list-style:none;margin:0;padding:0}
.wg-runs li{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:baseline;gap:2px 10px;padding:8px 0;border-bottom:1px solid var(--line);font-size:var(--fs-s)}
.wg-runs li:last-child{border-bottom:0}
.wg-rs{display:inline-flex;align-items:center;gap:6px;min-width:66px;font:var(--w-medium) var(--fs-xs)/1 var(--font);color:var(--muted)}
.wg-runs li.rs-failed .wg-rs,.wg-runs li.rs-stopped .wg-rs{color:var(--bad-ink)}
.wg-runs li.rs-waiting .wg-rs{color:var(--warn-ink)}
.wg-runs li.dv-new .wg-rs{color:var(--accent-ink)}
.wg-runs.wg-subj li{grid-template-columns:minmax(0,1fr)}
.wg-rt{color:var(--ink2);overflow-wrap:anywhere}
.wg-rt a{font-weight:var(--w-medium);color:var(--ink);text-decoration:none}
.wg-rt a:hover{text-decoration:underline;text-underline-offset:3px}
.wg-grade{font-weight:var(--w-medium)}
.wg-grade.g-ok{color:var(--ok-ink)}.wg-grade.g-warn{color:var(--warn-ink)}.wg-grade.g-bad{color:var(--bad-ink)}
.wg-split{display:flex;flex-direction:column;gap:5px}
.wg-bar{display:flex;gap:2px;height:6px;border-radius:var(--r-pill);overflow:hidden;background:var(--line)}
.wg-bar i{min-width:3px}
.wg-bar .p-done{background:var(--ok-ink)}.wg-bar .p-doing{background:var(--warn-ink)}.wg-bar .p-todo{background:var(--line2)}.wg-bar .p-parked{background:var(--faint)}
.wg-key{font-size:var(--fs-xs);color:var(--muted);font-variant-numeric:tabular-nums}
.td-goals li{display:grid;grid-template-columns:minmax(0,1fr) minmax(70px,32%) 3em;align-items:center;gap:4px 10px;padding:6px 0}
.td-goals a{font-size:var(--fs-s);color:var(--ink2);text-decoration:none;overflow-wrap:anywhere}
.td-goals a:hover{color:var(--ink);text-decoration:underline;text-underline-offset:3px}
.td-goals a,.wg-rt,.wg-upkeep .ib-batch{text-wrap:pretty}
.wg-ed>.btn{margin-left:auto}
.wg-kw{white-space:nowrap}
.td-gbar{position:relative;height:6px;border-radius:var(--r-pill);background:color-mix(in srgb,var(--ink) 14%,transparent)}
.td-gbar i{position:absolute;inset:0 auto 0 0;border-radius:var(--r-pill);background:var(--ok-ink)}
.td-goals li.behind .td-gbar i{background:var(--run-wait)}
.td-gbar b{position:absolute;top:-4px;bottom:-4px;width:1px;background:var(--ink2)}
.td-gp{font:400 var(--fs-l)/1 var(--display);color:var(--ink2);text-align:right;font-variant-numeric:lining-nums}
.td-goals li.behind .td-gp{color:var(--warn-ink)}
.td-behind{grid-column:1;font:var(--w-medium) var(--fs-xs)/1 var(--font);color:var(--warn-ink)}
.dl-approve{--k:var(--lane-approve)}.dl-answer{--k:var(--lane-answer)}.dl-decide{--k:var(--lane-decide)}.dl-do{--k:var(--lane-do)}
.ak-dia{flex:none;width:9px;height:9px;transform:rotate(45deg);border-radius:var(--r-2xs);background:var(--k)}
.wg-asks{display:flex;flex-direction:column;gap:10px}
.ak-next{padding:18px 20px;border-radius:var(--r-xl);background:var(--raise);box-shadow:inset 0 0 0 1px var(--line2),var(--shadow2)}
.ak-k{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;margin:0 0 8px;font-size:var(--fs-s);color:var(--muted)}
.ak-k b{font-weight:var(--w-medium);color:var(--ink)}
.ak-t{margin:0 0 6px;font:400 28px/1.15 var(--display);letter-spacing:-.01em;overflow-wrap:anywhere}
.ak-t a{color:var(--ink);text-decoration:none}
.ak-t a:hover{text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:5px;text-decoration-color:var(--line2)}
.ak-m{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;margin:0;font-size:var(--fs-s);color:var(--muted)}
.ak-rm{margin:0;font-size:var(--fs-s);line-height:1.5;color:var(--muted);text-wrap:pretty}
.ak-rm>.key{margin-right:8px}
.ak-ago{white-space:nowrap}
.ak-q{margin-top:14px}
.ak-rq{grid-column:2/-1;margin-top:4px}
.ak-open{display:inline-flex;align-items:center;gap:2px;min-height:24px;margin-left:auto;color:var(--muted);text-decoration:none}
.ak-open:hover{color:var(--ink)}
.ak-acts{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.ak-next .ak-acts{margin-top:14px}
.ak-queue{padding:4px 16px 8px;border-radius:var(--r-l);background:var(--raise);box-shadow:inset 0 0 0 1px var(--line)}
.ak-lanes{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:10px 0 8px;border-bottom:1px solid var(--line)}
.ak-then{margin-right:6px;font:var(--w-medium) var(--fs-s)/1 var(--font);letter-spacing:var(--caps-track);text-transform:uppercase;color:var(--muted)}
.ak-lane{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;border:0;border-radius:var(--r-pill);background:none;box-shadow:inset 0 0 0 1px var(--line);color:var(--ink2);font:var(--fs-s)/1 var(--font);cursor:pointer}
.ak-lane b{font-weight:var(--w-medium);color:var(--ink)}
.ak-lane:hover{background:var(--hover)}
.ak-lane[aria-pressed=true]{background:var(--hover);box-shadow:inset 0 0 0 1px var(--ink2);color:var(--ink)}
.ak-row{display:grid;grid-template-columns:9px minmax(0,1fr) auto;align-items:start;gap:4px 12px;padding:11px 0;border-bottom:1px solid var(--line)}
.ak-row:last-child{border-bottom:0}
.ak-row>.ak-dia{margin-top:6px}
.ak-rb{display:flex;flex-direction:column;gap:4px;min-width:0}
.ak-rt{font:var(--w-medium) var(--fs-m)/1.35 var(--font);color:var(--ink);text-decoration:none;overflow-wrap:anywhere;text-wrap:pretty}
.ak-rt:hover{text-decoration:underline;text-underline-offset:3px;text-decoration-color:var(--line2)}
.ak-none,.ak-clear{display:flex;align-items:center;gap:8px;margin:0;padding:12px 0;font-size:var(--fs-m);color:var(--muted)}
.ak-clear{padding:18px 20px;border-radius:var(--r-l);background:var(--raise);box-shadow:inset 0 0 0 1px var(--line);color:var(--ink2)}
.ak-clear>svg{color:var(--ok-ink)}
.ak-past{display:flex;align-items:center;justify-content:flex-end;gap:3px;min-height:32px;font-size:var(--fs-s);color:var(--muted);text-decoration:none}
.ak-past:hover{color:var(--ink)}
.td-foot{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));align-items:stretch;gap:14px}
.wg-all{display:flex;align-items:center;justify-content:flex-end;gap:3px;width:100%;margin-top:6px;min-height:32px;padding:0;border:0;background:none;font:inherit;font-size:var(--fs-s);color:var(--muted);text-decoration:none;cursor:pointer}
.wg-all[aria-expanded=false] svg{transform:rotate(90deg)}
.wg-all[aria-expanded=true] svg{transform:rotate(-90deg)}
.wg-upkeep .ib-up{margin:0}
.wg-upkeep .ib-batches{margin:0;border-radius:0;box-shadow:none}
.wg-upkeep .ib-batch{padding:10px 0}
.wg-all:hover{color:var(--ink)}
.wg-sprout .chf-card{padding:16px;border-radius:var(--r-l);background:color-mix(in srgb,var(--leaf) 7%,var(--raise));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--leaf) 30%,var(--line));font-size:var(--fs-m);line-height:18px}
.chf-acts{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}
.chf-lead,.chf-q{min-height:28px;padding:5px 12px;border:0;border-radius:var(--r-pill);font:var(--fs-s)/1.35 var(--font);text-align:left;cursor:pointer}
.chf-q{background:var(--raise);box-shadow:inset 0 0 0 1px var(--line2);color:var(--ink)}
.chf-q:hover,.chf-tell:hover{background:var(--hover);color:var(--ink)}
.chf-lead{background:color-mix(in srgb,var(--leaf) 90%,var(--ink));color:var(--panel);font-weight:var(--w-strong)}
.chf-lead:hover{background:color-mix(in srgb,var(--leaf) 80%,var(--ink))}
.chf-tell{display:flex;align-items:center;justify-content:space-between;width:100%;min-height:38px;margin-top:12px;padding:8px 12px;border:0;border-radius:var(--r-l);background:var(--raise);box-shadow:inset 0 0 0 1px var(--line2);color:var(--muted);font:var(--fs-m)/1.3 var(--font);text-align:left;cursor:pointer}
.wg-sprout .wg-h{margin-bottom:6px}
.wg-day.wg-l{display:flex;flex-direction:column;gap:10px}
.wg-day .td-arrows{display:inline-flex;align-items:center;gap:2px}
.dw-wide .dd-just{grid-template-columns:16px minmax(0,1fr) auto;align-items:center;margin-bottom:8px;padding:7px 8px 7px 14px}
.dw-wide .dd-just>svg{margin-top:0}
.dw-wide .dd-just>.dd-acts{grid-column:3}
.dw-wide .dd-just b{font-size:var(--fs-xl)}
.dw-narrow{display:none}
.dw-head{display:none}
.dw-small .dd-just,.dw-narrow .dd-just{margin:12px 0 0;padding:10px 12px}
.dw-small .dd-just b,.dw-narrow .dd-just b{font-size:var(--fs-xl)}
.dw-strip{margin-top:12px}
.dw-track{position:relative;height:14px;border-radius:var(--r-xs);background:var(--sunken);box-shadow:inset 0 0 0 1px var(--line)}
.dw-talk{position:absolute;top:2px;bottom:2px;min-width:3px;border-radius:var(--r-2xs);background:var(--k)}
.dw-close{position:absolute;top:-2px;bottom:-2px;width:2px;margin-left:-1px;border-radius:var(--r-2xs);background:var(--k)}
.dw-now{position:absolute;top:-4px;bottom:-4px;width:2px;margin-left:-1px;background:var(--accent)}
.dw-hours{display:flex;justify-content:space-between;margin-top:5px;font:400 var(--fs-xs)/1 var(--mono);color:var(--faint)}
.td-arrows{display:inline-flex;gap:2px}
.td-arrow{display:inline-grid;place-items:center;width:28px;height:28px;padding:0;border:0;border-radius:var(--r-pill);background:none;color:var(--muted);cursor:pointer}
.td-arrow:hover:not(:disabled){background:var(--hover);color:var(--ink)}
.td-arrow:disabled{color:var(--faint);cursor:default}
.wg-day>.alert{margin:8px 0 0}
.wg-day.wg-l>.alert{margin:0}
.td-note{margin:8px 0 0;font-size:var(--fs-s);color:var(--muted)}
.td-note a{color:var(--ink2)}
.td-reader{width:min(720px,calc(100vw - 32px));max-height:min(80vh,860px);padding:0;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--panel);color:var(--ink);box-shadow:var(--shadow3)}
.td-reader::backdrop{background:var(--scrim)}
.td-rd{display:flex;flex-direction:column;max-height:inherit}
.td-rh{display:flex;align-items:flex-start;gap:12px;padding:18px 20px 14px;border-bottom:1px solid var(--line)}
.td-rh>div{flex:1;min-width:0}
.td-rk{margin:0 0 4px;font:var(--w-medium) var(--fs-xs)/1.4 var(--font);text-transform:uppercase;letter-spacing:var(--caps-track);color:var(--faint)}
.td-rh h3{margin:0;font:400 var(--fs-2xl)/1.15 var(--display);overflow-wrap:anywhere}
.td-x{display:inline-grid;place-items:center;width:30px;height:30px;padding:0;border:0;border-radius:var(--r-pill);background:none;color:var(--muted);cursor:pointer}
.td-x:hover{background:var(--hover);color:var(--ink)}
.td-rb{overflow:auto;padding:6px 20px 20px}
.td-lines{list-style:none;margin:0;padding:0}
.td-lines li{display:grid;grid-template-columns:64px minmax(0,1fr);gap:12px;padding:9px 0;border-bottom:1px solid var(--line);font-size:var(--fs-m);line-height:1.5;color:var(--ink2)}
.td-lines li:last-child{border-bottom:0}
.td-lt{font:400 var(--fs-s)/1.7 var(--mono);color:var(--faint)}
.td-lines b{display:block;font-weight:var(--w-medium);color:var(--ink)}
@container main (min-width:1500px){
.td-cols{grid-template-columns:minmax(0,820px) minmax(0,1fr)}
.td-side{display:block;columns:2;column-gap:14px}
.td-side>.wg{break-inside:avoid;margin-bottom:14px}
}
@container main (max-width:899px){
:is(.td-page,.tb-page)>.phead .pmain{display:contents}
.td-page>.phead .ptitle{grid-column:2;grid-row:1}
.td-page>.phead .psub{grid-column:1/-1;grid-row:2}
.td-cols{grid-template-columns:minmax(0,1fr)}
.td-side{flex-direction:row;flex-wrap:wrap;align-items:stretch}
.td-side>.wg{flex:1 1 250px}
.td-side>.wg-m{flex-basis:100%}
}
@container main (max-width:599px){
.ak-rb{display:contents}
.wg-ed{flex-basis:100%;justify-content:flex-start}
.wg-ed:not(:has(.wg-sz)){flex-basis:auto}
/* Thumb sizes on a phone: the widget's own controls are tapped, not clicked. */
.wg-all{min-height:44px;margin-top:0}
.wg-sz button{min-height:44px}
.td-facts a{display:inline-flex;align-items:center;min-height:44px}
.ak-row>.ak-dia{grid-row:1}
.ak-rt{grid-column:2/-1;grid-row:1}
.ak-rm{grid-column:2;grid-row:2;align-self:center}
.ak-row>.ak-acts{grid-column:3;grid-row:2}
.ak-rq{grid-row:3}
.td-eda{margin-left:0}
.td-page{gap:10px}
.td-page>.phead.lead{grid-template-columns:auto minmax(0,1fr) auto;row-gap:4px}
:is(.td-page,.tb-page)>.phead h1{font-size:var(--fs-2xl)}
.td-dl,.td-cl{display:none}
.td-ds{display:inline}
.td-line>.btn{margin-left:auto}
.td-facts{order:2;flex-basis:100%;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;white-space:nowrap}
.td-facts>*{flex:none}
.dw-wide{display:none}
.dw-narrow{display:block}
.dw-head{display:block}
.wg-day.wg-l{padding:12px 14px 14px;border-radius:var(--r-l);background:var(--raise);box-shadow:inset 0 0 0 1px var(--line)}
.ak-next{padding:16px}
.ak-t{font-size:var(--fs-2xl)}
.ak-queue{padding:2px 12px 6px}
.td-side{gap:10px}
.wg-day .wg-hint{display:none}
.td-cols{display:contents}
.td-main{order:1}
.td-page>.wg-day{order:2}
.td-side{display:contents}
.td-side>.wg{order:3;flex:none}
.td-side>.wg-sprout{order:1}
.ak-acts .btn,.chf-q,.chf-lead,.chf-tell,.td-line>.btn,.ak-lane{min-height:40px}
.wg-more,.wg-rt a,.td-goals a{display:inline-flex;align-items:center;min-height:24px}
.ak-rt{min-height:26px;padding:4px 0}
.td-arrow,.td-x,.wg-x{min-height:44px;width:44px}
.td-rh{flex-wrap:wrap}
.td-rh>div{flex-basis:calc(100% - 56px)}
.td-rh .dd-acts{order:3}
.td-lines li{grid-template-columns:minmax(0,1fr);gap:2px}
}
`;
