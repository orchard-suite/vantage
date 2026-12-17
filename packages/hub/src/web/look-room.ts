/**
 * A space's page and its parts as widgets (the app's room.tsx and
 * widgets/space.tsx), in Survey (VAN-5045): the health word in the display
 * serif beside its story, the work by where it is as four counts with
 * bars, each list of the space as rows, and each small card as a number
 * with a split bar, or a few rows each with one word. Titles wrap and
 * never cut.
 */
export const ROOM_CSS = `
.room{display:flex;flex-direction:column;gap:22px;width:100%;padding-bottom:48px}
.room>.db-page{padding:0}
.db-page.in-space .db-head{flex-wrap:nowrap}
.db-page.in-space .db-from{order:0;flex:1 1 auto;flex-basis:auto;min-width:0}
@container main (max-width:720px){.db-page.in-space .db-head{flex-wrap:wrap}}
.room-about{padding-top:8px;border-top:1px solid var(--line)}
.ov-health{display:grid;grid-template-columns:auto minmax(0,1fr);gap:6px 18px;align-items:baseline;margin-top:10px}
.ov-word{display:inline-flex;align-items:center;gap:10px;font:400 var(--fs-3xl)/1 var(--display);color:var(--ink)}
.ov-word::before{content:"";width:10px;height:10px;border-radius:var(--r-2xs);transform:rotate(45deg);background:currentColor}
.ov-word[data-tone=ok]{color:var(--ok-ink)}
.ov-word[data-tone=warn]{color:var(--warn-ink)}
.ov-word[data-tone=bad]{color:var(--bad-ink)}
.ov-story{margin:0;max-width:74ch;font-size:var(--fs-l);line-height:1.55;color:var(--ink2)}
.ov-story a,.ov-by .ov-link,.ov-order .ov-link{color:var(--ink);text-decoration:underline;text-decoration-color:var(--line2);text-underline-offset:3px}
.ov-story a:hover,.ov-link:hover{text-decoration-color:var(--ink)}
.ov-by{grid-column:2;margin:0;font-size:var(--fs-s);color:var(--muted)}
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
.ov-mini{list-style:none;margin:6px 0 0;padding:0}
.ov-mini li{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:baseline;gap:10px;padding:8px 0;font-size:var(--fs-s)}
.ov-mini li+li{border-top:1px solid var(--line)}
.ov-mini a{min-width:0;min-height:24px;line-height:24px;color:var(--ink);text-decoration:none;overflow-wrap:anywhere}
.ov-mini a:hover{text-decoration:underline;text-underline-offset:3px}
.ov-mini .ov-w{color:var(--muted);white-space:nowrap}
.ov-mini .ov-w[data-tone=ask]{color:var(--accent-ink)}
.ov-mini .ov-w[data-tone=late]{color:var(--warn-ink)}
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
.ov-by,.ov-form{grid-column:1}
.ov-shape{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
.ov-shape>div:nth-child(3){border-left:0;padding-left:0}
.ov-next li{grid-template-columns:22px minmax(0,1fr) auto}
.ov-next li .key{grid-column:2;grid-row:2;justify-self:start}
.ov-docs{grid-template-columns:minmax(0,1fr)}
}
@media (max-width:640px){.ov-docs li,.ov-link{min-height:44px}}
`;
