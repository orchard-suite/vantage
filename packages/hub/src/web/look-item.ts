/** One item's page (item-page.ts): its warning, its rail of moves, fields, and forecast, its parts, and its history. */
export const ITEM_CSS = `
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
.item-acts{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:18px 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
.item-mv{display:contents}
.item-mv[open]>form{flex-basis:100%;display:flex;flex-direction:column;gap:6px}
.item-mv .field{width:100%;height:30px}
.item-more{position:relative;margin-left:auto}
.item-more>summary{list-style:none}
.item-more:not(.item-hand)>summary{width:28px;padding:0;justify-content:center}
.item-more>summary::-webkit-details-marker{display:none}
.item-hand+.item-more{margin-left:0}
.sg-bar .snooze>.menu{top:auto;bottom:calc(100% + 4px)}
.iq{margin:12px 0}.iq-box{display:flex;flex-direction:column;gap:8px;padding:20px 12px 12px;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--panel)}.iq-box .field{max-width:none;resize:vertical}
.iq-foot{display:flex;align-items:center;gap:8px;justify-content:flex-end}.iq-said{margin-right:auto;color:var(--muted);font-size:var(--fs-s)}
.snooze-day{display:flex;flex-wrap:wrap;align-items:end;gap:6px;padding:8px;border-top:1px solid var(--line)}.snooze-day label{display:flex;flex-direction:column;gap:4px;font-size:var(--fs-s);color:var(--muted)}
.item-more>.menu{position:absolute;right:0;top:calc(100% + 4px);z-index:6;min-width:180px}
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
.item-when .tiles{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.item-when .tiles div{padding:10px 12px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--panel)}
.item-when .tiles div:only-child{grid-column:1/-1}
.item-when small{display:block;color:var(--muted);font-size:var(--fs-xs)}
.item-when strong{font-size:var(--fs-m);font-weight:var(--w-strong)}
.item-when p{margin:8px 0 0;color:var(--muted);font-size:var(--fs-s);line-height:1.5}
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
.gl-track{display:inline-flex;width:120px;height:8px;border-radius:var(--r-pill);background:var(--well);overflow:hidden}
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
.gl-warn{margin:6px 0;padding:8px 12px;border-radius:var(--r-m);background:var(--warn-bg);color:var(--warn-ink);font-size:var(--fs-s)}
.gl h3{margin:14px 0 6px;font-size:var(--fs-m)}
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
@media (max-width:640px){.gl-tiles{grid-template-columns:1fr}.gl-row{margin-left:calc(var(--depth) * 10px)}}
`;
