/**
 * A space's Overview (the app's room.tsx), in Survey (VAN-5045): the health
 * word in the display serif beside its story, the work by where it is as
 * four counts with bars, then two columns of sections under serif
 * headings: goals and Next on the left, Decided and the agents on the
 * right. Titles wrap and never cut; a narrower page stacks the columns.
 */
export const ROOM_CSS = `
.room{display:flex;flex-direction:column;gap:22px;width:100%;max-width:1240px;margin:0 auto;padding-bottom:48px}
.room-views{display:flex}
.room-about{padding-top:8px;border-top:1px solid var(--line)}
.ov-health{display:grid;grid-template-columns:auto minmax(0,1fr);gap:6px 18px;align-items:baseline;padding-bottom:22px;border-bottom:1px solid var(--ink)}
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
.ov-shape{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border-bottom:1px solid var(--line)}
.ov-shape>div{display:flex;flex-direction:column;gap:4px;padding:4px 18px 16px;border-left:1px solid var(--line);min-width:0}
.ov-shape>div:first-child{border-left:0;padding-left:0}
.ov-shape b{font:400 var(--fs-3xl)/1 var(--display);font-variant-numeric:tabular-nums lining-nums;color:var(--ink)}
.ov-shape span{font-size:var(--fs-s);color:var(--muted)}
.ov-shape i{display:block;height:4px;min-width:3px;margin-top:8px;border-radius:var(--r-pill);background:var(--line2)}
.ov-shape [data-class=in-progress] i{background:var(--warn-ink)}
.ov-shape [data-class=done] i{background:var(--ok-ink)}
.ov-shape [data-class=parked] i{background:var(--faint)}
.ov-cols{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:0 44px;align-items:start}
.ov-cols>div{display:flex;flex-direction:column;gap:30px;min-width:0}
.ov-sect{min-width:0}
.ov-sh{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 12px;padding-bottom:10px;border-bottom:1px solid var(--line)}
.ov-sh h2{margin:0;font:400 var(--fs-2xl)/1.1 var(--display);color:var(--ink)}
.ov-ss{font-size:var(--fs-s);color:var(--muted)}
.ov-all{display:inline-flex;align-items:center;gap:3px;min-height:24px;margin-left:auto;font-size:var(--fs-s);color:var(--muted);text-decoration:none}
.ov-all:hover{color:var(--ink)}
.ov-none{margin:10px 0 0;font-size:var(--fs-s);color:var(--muted)}
.ov-next,.ov-dec,.ov-runs,.ov-docs{list-style:none;margin:0;padding:0}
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
@container main (max-width:1000px){.ov-cols{grid-template-columns:minmax(0,1fr)}.ov-cols>div+div{margin-top:30px}.ov-docs{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}}
@container main (max-width:720px){
.ov-health{grid-template-columns:minmax(0,1fr)}
.ov-by,.ov-form{grid-column:1}
.ov-shape{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
.ov-shape>div:nth-child(3){border-left:0;padding-left:0}
.ov-next li{grid-template-columns:22px minmax(0,1fr) auto}
.ov-next li .key{grid-column:2;grid-row:2;justify-self:start}
.ov-docs{grid-template-columns:minmax(0,1fr)}
}
@media (max-width:640px){.ov-docs li,.ov-all,.ov-link{min-height:44px}.room-views .vt-seg{width:100%}}
`;
