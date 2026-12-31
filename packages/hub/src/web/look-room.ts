/**
 * A space's page and its parts as widgets (the app's room.tsx and
 * widgets/space*.tsx), in Survey (VAN-5045): the health word in the display
 * serif beside its story and the counts that set it, its next moves (the
 * first as a raised card, the rest as sentences in lanes, each lane's
 * diamond in its color), the column beside them as plain sections, the
 * work by where it is as four counts with bars, and each list of the space
 * as rows. Color means a field: a lane, or health. Titles wrap and never
 * cut.
 */
export const ROOM_CSS = `
.room{display:flex;flex-direction:column;gap:22px;width:100%;padding-bottom:48px}
.room>.db-page{padding:0}
.db-page.in-space .db-head{flex-wrap:nowrap}
.db-page.in-space .db-from{order:0;flex:1 1 auto;flex-basis:auto;min-width:0}
@container main (max-width:720px){.db-page.in-space .db-head{flex-wrap:wrap}}
.room-about{padding-top:8px;border-top:1px solid var(--line)}
.ov-line{margin:2px 0 0;display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 8px;font-size:var(--fs-m);line-height:1.45;color:var(--ink)}
.ov-line a{color:var(--ink);text-decoration:underline;text-decoration-color:var(--line2);text-underline-offset:3px}
.ov-chip{padding:1px 8px;border-radius:var(--r-xs);font-weight:var(--w-medium);color:var(--ink);background:color-mix(in srgb,var(--health-ok) 22%,var(--panel))}
.ov-chip[data-tone=warn]{background:color-mix(in srgb,var(--health-risk) 26%,var(--panel))}
.ov-chip[data-tone=bad]{background:color-mix(in srgb,var(--health-off) 22%,var(--panel))}
.ov-health{display:grid;grid-template-columns:auto minmax(0,1fr);column-gap:16px;align-items:baseline}
.ov-word{display:inline-flex;align-items:center;gap:8px;font:400 30px/1 var(--display);white-space:nowrap;color:var(--ink)}
.ov-word::before{content:"";width:10px;height:10px;border-radius:var(--r-2xs);transform:rotate(45deg);background:currentColor}
.ov-word[data-tone=ok]{color:var(--health-ok)}
.ov-word[data-tone=warn]{color:var(--health-risk)}
.ov-word[data-tone=bad]{color:var(--health-off)}
.ov-story{margin:0;font:400 25px/1.2 var(--display);color:var(--ink);text-wrap:balance}
.ov-why{grid-column:2;display:flex;flex-wrap:wrap;gap:6px 14px;margin:8px 0 0;padding:0;list-style:none;font-size:13px;color:var(--ink2)}
.ov-why li{display:inline-flex;align-items:center;gap:6px}
.ov-why li[data-tone]::before{content:"";width:7px;height:7px;border-radius:var(--r-pill);background:var(--health-risk)}
.ov-why li[data-tone=off]::before{background:var(--health-off)}
.ov-story a,.ov-by .ov-link,.ov-order .ov-link{color:var(--ink);text-decoration:underline;text-decoration-color:var(--line2);text-underline-offset:3px}
.ov-story a:hover,.ov-link:hover{text-decoration-color:var(--ink)}
.ov-by{grid-column:2;margin:6px 0 0;font-size:var(--fs-s);color:var(--faint)}
.ov-by .ov-link{color:var(--accent-ink);text-decoration:none}
.ov-link{padding:0;border:0;background:none;font:inherit;color:var(--ink2);cursor:pointer;text-decoration:underline;text-decoration-color:var(--line2);text-underline-offset:3px}
.ov-form{grid-column:2;display:flex;flex-direction:column;gap:8px;max-width:640px;margin-top:8px}
.ov-fl{font-size:var(--fs-s);color:var(--muted)}
.ov-form textarea{width:100%;padding:8px 10px;border:1px solid var(--line2);border-radius:var(--r-m);background:var(--bg);color:var(--ink);font:var(--fs-m)/1.5 var(--font);resize:vertical}
.ov-fa{display:flex;gap:8px}
.ov-shape{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));margin-top:10px}
.ov-shape>div{display:flex;flex-direction:column;gap:4px;padding:4px 18px 4px;border-left:1px solid var(--line);min-width:0}
.ov-shape>div:first-child{border-left:0;padding-left:0}
.ov-shape b{font:400 var(--fs-3xl)/1 var(--display);font-variant-numeric:tabular-nums lining-nums;color:var(--ink)}
.ov-shape span{font-size:var(--fs-s);color:var(--muted)}
.ov-shape i{display:block;height:4px;min-width:3px;margin-top:8px;border-radius:var(--r-pill);background:var(--line2)}
.ov-shape [data-class=in-progress] i{background:var(--warn-ink)}
.ov-shape [data-class=done] i{background:var(--ok-ink)}
.ov-shape [data-class=parked] i{background:var(--faint)}
.ov-big{margin:10px 0 0;font:400 var(--fs-3xl)/1 var(--display);font-variant-numeric:tabular-nums lining-nums;color:var(--ink)}
.ov-split{display:flex;gap:2px;height:6px;margin-top:12px;border-radius:var(--r-pill);overflow:hidden;background:var(--sunken)}
.ov-split i{display:block;height:100%;min-width:3px}
.ov-leg{display:flex;flex-wrap:wrap;gap:4px 14px;margin:8px 0 0;padding:0;list-style:none;font-size:var(--fs-s);color:var(--muted)}
.ov-leg li{display:inline-flex;align-items:center;gap:6px}
.ov-leg i{width:8px;height:8px;border-radius:var(--r-pill)}
.ov-split [data-i="0"],.ov-leg [data-i="0"]{background:var(--ink2)}
.ov-split [data-i="1"],.ov-leg [data-i="1"]{background:var(--faint)}
.ov-split [data-i="2"],.ov-leg [data-i="2"]{background:var(--line2)}
.ov-split [data-review],.ov-leg [data-review]{background:var(--accent)}
.ov-line{margin:8px 0 0;font-size:var(--fs-s);color:var(--muted)}
.ov-none{margin:10px 0 0;font-size:var(--fs-s);color:var(--muted)}
.wg-sp .ov-next li:last-child,.wg-sp .ov-dec li:last-child,.wg-sp .ov-runs li:last-child,.wg-sp .ov-docs.one li:last-child{border-bottom:0}
.ov-docs.one{grid-template-columns:minmax(0,1fr)}
.wg-sp .ord-list{margin-top:6px}
.ov-next,.ov-dec,.ov-runs,.ov-docs{list-style:none;margin:6px 0 0;padding:0}
.ov-next li{display:grid;grid-template-columns:22px auto minmax(0,1fr) auto;gap:10px;align-items:baseline;padding:10px 0;border-bottom:1px solid var(--line)}
.ov-o{font:400 var(--fs-l)/1 var(--display);color:var(--faint);text-align:right}
.ov-next a:not(.key),.ov-dec a:not(.key),.ov-runs a:not(.key){min-height:24px;color:var(--ink);text-decoration:none;line-height:24px;overflow-wrap:anywhere}
.ov-story a,.ov-ra a,.ov-by .ov-link{padding:3px 0}
.ov-next a:not(.key):hover,.ov-dec a:not(.key):hover,.ov-runs a:not(.key):hover,.ov-docs a:hover{text-decoration:underline;text-underline-offset:3px}
.ov-sz{padding:2px 5px;border-radius:var(--r-xs);box-shadow:inset 0 0 0 1px var(--line);font:var(--fs-xs)/1 var(--mono);color:var(--muted)}
.ov-order{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding-top:12px;font-size:var(--fs-s);color:var(--muted)}
.ov-stuck{margin-top:16px;padding:2px 0 2px 14px;border-left:2px solid var(--warn-ink)}
.ov-stuck p{margin:0 0 6px;font-size:var(--fs-s);color:var(--ink2)}
.ov-stuck b{margin-right:6px;font:400 var(--fs-2xl)/1 var(--display);color:var(--warn-ink)}
.ov-sk{color:var(--muted)}
.ov-dec li{display:grid;grid-template-columns:14px minmax(0,1fr) auto;gap:10px;align-items:baseline;padding:10px 0;border-bottom:1px solid var(--line)}
.ov-dec li>span{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 8px;min-width:0}
.ov-dec time,.ov-runs time{font:var(--fs-xs)/1.4 var(--mono);color:var(--faint);white-space:nowrap}
.ov-runs li{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:4px 10px;align-items:start;padding:10px 0;border-bottom:1px solid var(--line)}
.ov-rw{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 8px;min-width:0;line-height:1.4}
.ov-ra{grid-column:2/4;font-size:var(--fs-s);color:var(--muted)}
.ov-ra a{color:var(--ink2);text-decoration:underline;text-decoration-color:var(--line2);text-underline-offset:3px}
.ov-runs li[data-state=stopped] .ov-ra{color:var(--warn-ink)}
.ov-docs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0 24px}
.ov-docs li{display:flex;align-items:center;gap:10px;min-height:40px;padding:8px 0;border-bottom:1px solid var(--line);min-width:0;color:var(--muted)}
.ov-docs a{flex:1 1 auto;min-width:0;min-height:24px;line-height:24px;color:var(--ink);text-decoration:none;overflow-wrap:anywhere}
.ov-docs span{flex:none;font:var(--fs-xs)/1 var(--mono);color:var(--faint)}
@container main (max-width:1000px){.ov-docs{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}}
@container main (max-width:720px){
.ov-health{grid-template-columns:minmax(0,1fr)}
.ov-by,.ov-form,.ov-why{grid-column:1}
.ov-story{font-size:22px}
.ov-shape{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
.ov-shape>div:nth-child(3){border-left:0;padding-left:0}
.ov-next li{grid-template-columns:22px minmax(0,1fr) auto}
.ov-next li .key{grid-column:2;grid-row:2;justify-self:start}
.ov-docs{grid-template-columns:minmax(0,1fr)}
}
@media (max-width:640px){.ov-docs li,.ov-link{min-height:44px}}
.mv-d{display:inline-block;flex:none;width:8px;height:8px;border-radius:var(--r-2xs);transform:rotate(45deg);background:var(--lane,var(--faint))}
.wg-space-moves [data-lane=do]{--lane:var(--lane-do)}.wg-space-moves [data-lane=decide]{--lane:var(--lane-decide)}.wg-space-moves [data-lane=tidy]{--lane:var(--lane-tidy)}
.mv-lead{margin-top:20px;padding:18px 20px;border-radius:var(--r-l);background:var(--raise);box-shadow:var(--shadow2)}
.mv-kick{display:flex;align-items:center;gap:8px;margin:0;font:500 12px/1 var(--font);color:var(--lane)}
.mv-lead h3{margin:8px 0 4px;font:400 26px/1.15 var(--display);color:var(--ink)}
.mv-why{margin:0;color:var(--ink2)}
.mv-lines{list-style:none;margin:12px 0 0;padding:0;border-top:1px solid var(--line)}
.mv-lines li{display:grid;grid-template-columns:86px minmax(0,1fr) 104px;gap:10px;align-items:baseline;padding:7px 0;border-bottom:1px solid var(--line);font-size:13.5px}
.mv-st{font-size:var(--fs-s);color:var(--faint);text-align:right;overflow-wrap:anywhere}
.mv-acts{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px}
.mv-lead .mv-acts{margin-top:14px}
.wg-space-moves>.mv-lead:first-child{margin-top:0}
.mv-e a.key{display:inline;min-height:0;padding:5px 0}
.mv-meta{margin-left:auto;font-size:var(--fs-s);color:var(--faint)}
.mv-sec{margin-top:28px}
.mv-own{margin:4px 0 0;font-size:12.5px;line-height:1.45;color:var(--muted)}
.mv-sec>h3{display:flex;align-items:center;gap:8px;margin:0 0 4px;font:500 11px/1.2 var(--font);letter-spacing:.04em;text-transform:uppercase;color:var(--muted)}
.mv-sec>h3 span{font-weight:400;color:var(--faint)}
.mv-sec>.mv-acts{padding-top:12px;border-top:1px solid var(--line)}
.mv{display:grid;grid-template-columns:14px minmax(0,1fr) auto;gap:4px 12px;align-items:start;padding:12px 0;border-top:1px solid var(--line)}
.mv>.mv-d{margin-top:7px}
.mv-t{margin:0;font-size:15px;font-weight:500;line-height:1.35;color:var(--ink)}
.mv-e{grid-column:2;margin:0;font-size:13px;line-height:1.5;color:var(--muted);overflow-wrap:anywhere}
.mv>.mv-acts{grid-row:1/span 2;grid-column:3;justify-content:flex-end;align-items:flex-start;max-width:300px}
.sd-pulse{display:grid;grid-template-columns:1fr 1fr;gap:12px 16px;margin:6px 0 0}
.sd-pulse div{min-width:0}
.sd-pulse dt{font:400 30px/1 var(--display);color:var(--ink);font-variant-numeric:lining-nums}
.sd-pulse dd{margin:0;font-size:var(--fs-s);color:var(--muted)}
.sd-pulse dt[data-tone=risk]{color:var(--health-risk)}.sd-pulse dt[data-tone=off]{color:var(--health-off)}
.sd-flow{display:flex;gap:2px;margin:6px 0}
.sd-flow i{display:block;flex:1 1 0;min-width:0;font-size:12px;font-style:normal;color:var(--muted)}
.sd-flow i::before{content:"";display:block;height:8px;margin-bottom:4px;border-radius:var(--r-xs);background:linear-gradient(90deg,var(--health-risk) var(--stalled),var(--bar) var(--stalled))}
.sd-rows{display:flex;flex-direction:column;gap:6px;margin:6px 0 0;padding:0;list-style:none;font-size:13px}
.sd-rows li{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:8px;align-items:baseline}
.sd-s{font-size:11.5px;color:var(--faint);white-space:nowrap}
.sd-hn{margin:8px 0 2px;font-size:var(--fs-xs);letter-spacing:.04em;text-transform:uppercase;color:var(--faint)}
.sd-hz:first-of-type .sd-hn{margin-top:4px}
.sd-foot{margin:4px 0 0;font-size:var(--fs-s);color:var(--faint)}.sd-foot[data-over]{color:var(--bad-ink)}
.sd-lib{margin:6px 0 0;font-size:13px;color:var(--muted)}
.sd-lib a{color:var(--ink);text-decoration:none}
.sd-lib a:hover{text-decoration:underline;text-underline-offset:3px}
.sd-cover{margin-top:10px}.sd-cover dl{margin:4px 0 0;font-size:13px}
.sd-cover dl>div{display:grid;grid-template-columns:84px minmax(0,1fr);gap:8px;padding:2px 0}
.sd-cover dt{color:var(--muted)}
.sd-cover dd{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:center;margin:0;font-variant-numeric:tabular-nums}
.sd-cover i{display:block;height:6px;border-radius:var(--r-xs);background:var(--line)}
.sd-cover b{display:block;height:100%;border-radius:inherit;background:var(--accent)}
.sd-cover summary{margin-top:4px;min-height:24px;line-height:24px;font-size:var(--fs-s);color:var(--muted);cursor:pointer}
.sd-cover ul{margin:2px 0 0;padding:0;list-style:none;font-size:13px}
.sd-cover li{display:flex;justify-content:space-between;gap:10px;min-height:24px;align-items:baseline}
.sd-cover li>:first-child{min-width:0;overflow-wrap:anywhere}
.sd-under{margin:6px 0 0;padding:0;list-style:none}
.sd-under li{display:grid;grid-template-columns:12px minmax(0,1fr) auto;gap:2px 8px;align-items:baseline;padding:8px 0;border-top:1px solid var(--line);font-size:13px}
.sd-under li:first-child{border-top:0;padding-top:0}
.sd-under i{align-self:center;width:7px;height:7px;border-radius:var(--r-pill);background:var(--bar)}
.sd-under a{padding:3px 0;font-weight:500;color:var(--ink);text-decoration:none}
.sd-under a:hover{text-decoration:underline;text-underline-offset:3px}
.sd-w{font-size:var(--fs-s);white-space:nowrap;color:var(--faint)}
.sd-l{grid-column:2/4;font-size:12.5px;line-height:1.45;color:var(--muted)}
.sd-more{color:var(--faint)}
.sd-under [data-tone=risk] i{background:var(--health-risk)}.sd-under [data-tone=risk] .sd-w{color:var(--health-risk)}
.sd-under [data-tone=off] i{background:var(--health-off)}.sd-under [data-tone=off] .sd-w{color:var(--health-off)}
.sd-under [data-tone=ok] i{background:var(--health-ok)}.sd-under [data-tone=ok] .sd-w{color:var(--health-ok)}
.wg-space-goals.wg-s .td-goals li{grid-template-columns:minmax(0,1fr) auto;grid-template-areas:"t p" "b b";gap:2px 8px;padding:0 0 8px}
.wg-space-goals.wg-s .td-goals a{grid-area:t;font-size:13px;color:var(--ink)}
.wg-space-goals.wg-s .td-gbar{grid-area:b;height:4px}
.wg-space-goals.wg-s .td-gbar i{background:var(--health-ok)}.wg-space-goals.wg-s .behind .td-gbar i{background:var(--health-risk)}
.wg-space-goals.wg-s .td-gp{grid-area:p;font:400 var(--fs-s)/1.4 var(--font);color:var(--health-ok)}
.wg-space-goals.wg-s .behind .td-gp{color:var(--health-risk)}
.wg-space-goals.wg-s .td-behind{display:none}
@container main (max-width:639px){
.mv{grid-template-columns:14px minmax(0,1fr)}
.mv>.mv-acts{grid-row:auto;grid-column:2;justify-content:flex-start;max-width:none;margin-top:6px}
.mv-lines li{grid-template-columns:80px minmax(0,1fr)}
.mv-st{grid-column:2;text-align:left}
.mv-meta{width:100%;margin-left:0}
.mv-sec>h3,.sd-hn,.sd-s{font-size:12px}
}
`;
