/**
 * The page of an item made of smaller parts (VAN-3181): what marks an epic
 * as one, the blocks on its card, and its parts in groups.
 */
export const ITEM_EPIC_CSS = `
.ep-id{display:inline-flex;align-items:center;gap:10px}
.ep-tag{display:inline-flex;align-items:center;gap:6px;padding:4px 10px 4px 8px;border-radius:var(--r-s);background:color-mix(in srgb,var(--path-violet) 16%,transparent);color:var(--path-violet);font:600 13px/1.4 var(--font)}
.ep-n{color:var(--muted);font-size:13px}
/* An epic's card is a stack: two more edges show under it. */
.ep-stack{position:relative;isolation:isolate;margin-top:20px;padding-bottom:13px}
.oi-main>.ep-stack{margin-top:20px}
.ep-stack::before,.ep-stack::after{content:"";position:absolute;height:22px;border:1px solid var(--line2);border-top:0;border-radius:0 0 var(--r-xl) var(--r-xl);background:var(--panel)}
.ep-stack::before{left:10px;right:10px;bottom:7px;z-index:1}
.ep-stack::after{left:21px;right:21px;bottom:1px;opacity:.75}
.ep-stack>.nw{z-index:2;margin-top:0}
.nw.epic .nw-pill:is(.plain,.work){background:none;border-color:var(--line2);color:var(--ink)}
.nw.epic .nw-pill.plain>i{background:var(--muted)}
.nw.epic .nw-pill.work>i{background:var(--accent)}
.nw.epic .nw-say{margin-top:14px;font-size:23px;line-height:1.2}
.nw.epic .nw-in{padding-bottom:0}
.nw.epic .nw-say2{margin-top:9px;font-size:14px}
.nw.epic .nw-acts{padding:14px 20px 16px;border:0;background:none}
.nw.epic .nw-acts .nw-note{font-size:13px}
.ep-segs{display:flex;gap:2px;margin:14px 0 9px}
.ep-segs>i{flex:1 1 0;min-width:0;height:11px;border-radius:var(--r-2xs)}
.ep-leg{list-style:none;display:flex;flex-wrap:wrap;gap:5px 15px;margin:0;padding:0;color:var(--ink2);font-size:12.5px}
.ep-leg>li{display:inline-flex;align-items:center;gap:6px}
.ep-leg i{width:9px;height:9px;border-radius:var(--r-2xs)}
:is(.ep-segs,.ep-leg) i.shipped{background:var(--path-emerald)}
:is(.ep-segs,.ep-leg) i.working{background:color-mix(in srgb,var(--accent) 50%,var(--ink))}
:is(.ep-segs,.ep-leg) i:is(.next,.ready){background:var(--accent)}
:is(.ep-segs,.ep-leg) i.next+i.ready,.ep-segs i.next~i.ready{opacity:.6}
:is(.ep-segs,.ep-leg) i.later{border:1px dashed var(--faint)}
:is(.ep-segs,.ep-leg) i.yours{background:var(--path-pink)}
:is(.ep-segs,.ep-leg) i.aside{background:var(--line2)}
.ep-last{margin:0 20px;padding:12px 0 12px;border-top:1px solid var(--line)}
.ep-last>h3{margin:0 0 4px;color:var(--muted);font:500 12.5px/1.45 var(--font)}
.ep-last>ul{list-style:none;margin:0;padding:0}
.ep-last li{display:flex;align-items:center;gap:11px;padding:4px 0;color:var(--ink2);font-size:14px;line-height:1.45}
.ep-last li>span{flex:1;min-width:0;overflow-wrap:anywhere}
.ep-last li>span>a,.ep-w>a{color:inherit;text-decoration:underline 1px;text-decoration-color:var(--line2);text-underline-offset:3px}
.ep-ring{flex:none;width:15px;height:15px;border:1.6px solid var(--faint);border-radius:50%}
.ep-ring.yours{border-color:var(--path-pink)}
.ep-ring:is(.later,.aside){border-style:dashed}
.ep-ring.working{border-color:var(--accent);background:linear-gradient(90deg,transparent 50%,var(--accent) 50%)}
.ep-ring.shipped{border-color:var(--path-emerald);background:var(--path-emerald)}
.oi-main>.ep-parts{margin-top:26px}
.ep-h{margin:0;color:var(--ink);font:400 21px/1.2 var(--display)}
.ep-h>span{margin-left:8px;color:var(--muted);font:13px var(--font)}
.ep-g{margin-top:26px;scroll-margin-top:20px}
.ep-h+.ep-g{margin-top:16px}
.oi-main>.ep-about{margin-top:26px}
.ep-g>h3{margin:0 0 6px;color:var(--ink);font:600 14.5px/1.45 var(--font)}
.ep-g>h3>em{margin-left:3px;color:var(--muted);font-style:normal;font-weight:400}
.ep-g>h3>small{margin-left:10px;color:var(--muted);font-size:12.5px;font-weight:400}
.ep-rows{list-style:none;margin:0;padding:0}
.ep-rows>li{display:flex;flex-wrap:wrap;align-items:center;gap:0 12px;min-height:46px;padding:9px 0;border-top:1px solid var(--line);font-size:14px;line-height:1.45}
.ep-t{flex:1 1 0;min-width:0;overflow-wrap:anywhere}
.ep-ti{margin-right:9px;color:var(--ink);text-decoration:none}
.ep-ti:hover{text-decoration:underline 1px;text-decoration-color:var(--line2);text-underline-offset:3px}
.ep-t>.oi-key{margin-right:0;font-size:11.5px}
.ep-chip{margin-left:8px;padding:2px 7px;border-radius:var(--r-xs);background:var(--warn-bg);color:var(--warn-ink);font-size:11.5px;white-space:nowrap}
.ep-w{display:block;margin-top:2px;color:var(--muted);font-size:12.5px}
.ep-r{color:var(--muted);font-size:12.5px;white-space:nowrap}
.ep-r.live{color:var(--accent-ink)}
.ep-rows>li>.pr-ask,.ep-rows>li>.alert{flex:1 0 100%;margin-top:10px}
.ep-more{border-top:1px solid var(--line);font-size:14px}
.ep-folds{margin-top:22px}
.ep-parts .fo-t,.ep-about .fo-t{font:inherit;font-size:14px;letter-spacing:0;color:var(--ink2)}
.ep-parts .fo-b,.ep-about .fo-b{gap:9px}
.ep-parts .fo-r{margin-left:3px;text-align:left}
.ep-about>.rec-body{max-width:none;color:var(--ink2);font-size:14px;line-height:1.45}
.ep-about>.rec-body>*{margin:4px 0 12px}
.ep-parts>.oi-parts{margin-top:0}
@container main (max-width:640px){
.nw.epic .nw-say{font-size:23px}
.nw.epic .nw-acts>.btn.primary{flex:1 0 100%;justify-content:center}
.nw.epic .nw-acts .nw-note{flex:1}
.nw.epic .nw-ends>.btn{display:none}
.ep-g>h3>small{display:block;margin:2px 0 0}
.ep-rows>li{align-items:flex-start}
.ep-r:not(.live,.day){display:none}
.ep-rows .ep-t>.oi-key{display:block;min-height:0}
.ep-chip{margin-left:0}
.item-case .ep-rows .btn,.item-case .ep-last .btn{min-height:44px;min-width:44px}
}
/* The teams on its parts: each a bar filled to its spend, with a mark at its share. */
.tm-rows{list-style:none;display:grid;grid-template-columns:minmax(90px,max-content) 1fr max-content;margin:0;padding:0}
.tm-rows>li{display:grid;grid-template-columns:subgrid;grid-column:1/-1;align-items:center;gap:3px 14px;padding:10px 0;border-top:1px solid var(--line);font-size:14px}
.tm-rows b{font-weight:600;overflow-wrap:anywhere}
.tm-bar{position:relative;height:9px;border-radius:var(--r-2xs);background:var(--line)}
.tm-bar>i{position:absolute;inset:0 auto 0 0;border-radius:inherit;background:var(--accent)}
.tm-bar>i.over{background:var(--bad-ink)}
.tm-bar>s{position:absolute;top:-4px;bottom:-4px;width:2px;margin-left:-1px;background:var(--ink)}
.tm-n{display:flex;justify-content:flex-end;gap:10px;color:var(--muted);font-size:12.5px;white-space:nowrap}
.tm-n .over,.tm-sum.over{color:var(--bad-ink);font-weight:600}
.tm-pace{grid-column:2/-1;color:var(--muted);font-size:12.5px}
.tm-form{display:flex;flex-wrap:wrap;align-items:center;gap:10px 18px;margin:4px 0 14px}
.tm-form>label{display:inline-flex;align-items:center;gap:6px;font-size:14px}
.tm-form input{width:76px}
.tm-sum{flex:1 0 100%;margin:0;color:var(--muted);font-size:12.5px}
.tm-acts{display:flex;gap:8px}
@media(max-width:640px){.tm-rows{display:block}.tm-rows>li{grid-template-columns:1fr auto}.tm-bar{grid-column:1/-1;grid-row:2}.tm-pace{grid-column:1/-1}}
`;
