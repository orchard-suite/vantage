/** The Room (the app's room.tsx): the bar of work by class, who holds what as rows of cards, and the lanes under them. */
export const ROOM_CSS = `
.room{display:flex;flex-direction:column;gap:20px}
.rm-faces{display:inline-flex;align-items:center;gap:2px;margin-right:4px}
.rm-views{display:flex}
.rm-bar{display:flex;flex-direction:column;gap:8px}
.rm-strip{display:flex;gap:2px;height:6px;border-radius:var(--r-pill);overflow:hidden;background:var(--sunken)}
.rm-strip i{display:block;min-width:3px}
.rm-strip i.not-started{background:var(--faint)}
.rm-strip i.in-progress{background:var(--path-amber)}
.rm-strip i.done{background:var(--path-emerald)}
.rm-strip i.parked{background:var(--line2)}
.rm-legend{display:flex;flex-wrap:wrap;gap:4px 18px;margin:0;color:var(--muted);font-size:var(--fs-s)}
.rm-legend span{display:inline-flex;align-items:center;gap:6px}
.room h2{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 8px;margin:0 0 10px;font:var(--w-medium) var(--fs-s)/1.4 var(--font);color:var(--ink2)}
.room h2 .ct{color:var(--muted);font-weight:400}
.rm-by{color:var(--muted);font-weight:400}
.rm-all{display:inline-flex;align-items:center;min-height:24px;margin-left:auto;color:var(--accent-ink);text-decoration:none;font-weight:400}
.rm-all:hover{text-decoration:underline}
.rm-grid{border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);overflow:hidden}
.rm-row{display:grid;grid-template-columns:minmax(200px,260px) minmax(0,1fr);border-top:1px solid var(--line)}
.rm-row:first-child{border-top:0}
.rm-who{display:flex;gap:10px;align-items:flex-start;padding:14px 16px;border-right:1px solid var(--line);min-width:0}
.rm-who>div{display:flex;flex-direction:column;gap:2px;min-width:0}
.rm-who b{font-weight:var(--w-medium);overflow-wrap:anywhere}
.rm-who span{color:var(--muted);font-size:var(--fs-s)}
.rm-who .rm-live{display:inline-flex;align-items:center;gap:6px;color:var(--ok-ink)}
.rm-who .rm-live::before{content:"";width:7px;height:7px;border-radius:var(--r-pill);background:var(--path-emerald)}
.rm-you{display:inline-block;margin-left:4px;padding:0 6px;border-radius:var(--r-pill);background:var(--sunken);color:var(--muted);font:400 var(--fs-xs)/18px var(--font);vertical-align:1px}
.rm-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px;padding:12px;align-items:start}
.rm-card{display:flex;flex-direction:column;gap:6px;padding:10px 12px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--bg);min-width:0}
.rm-card:hover{border-color:var(--line2)}
.rm-ch{display:flex;align-items:center;gap:8px}
.rm-size{margin-left:auto;padding:0 6px;border:1px solid var(--line);border-radius:var(--r-xs);font:var(--fs-xs)/18px var(--mono);color:var(--muted)}
.rm-t{color:var(--ink);text-decoration:none;line-height:1.4;min-height:24px;overflow-wrap:anywhere}
.rm-t:hover{text-decoration:underline;text-underline-offset:2px}
.rm-line{color:var(--muted);font-size:var(--fs-s)}
.rm-more{align-self:center;justify-self:start}
.rm-away{margin:0;padding:14px 16px;align-self:center;color:var(--ink2);line-height:1.5}
.rm-away a:not(.key){color:var(--accent-ink)}
.rm-none{margin:0;color:var(--muted);font-size:var(--fs-s)}
.rm-lanes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:24px;padding-top:4px}
.rm-lane ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column}
.rm-lane li{display:flex;align-items:center;gap:8px;min-height:36px;padding:6px 0;border-top:1px solid var(--line);min-width:0}
.rm-lane li:first-child{border-top:0}
.rm-lane li>a:not(.key){flex:1 1 auto;line-height:24px;min-width:0;color:var(--ink);text-decoration:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rm-lane li>a:not(.key):hover{text-decoration:underline;text-underline-offset:2px}
.rm-lane li>.rm-size{margin-left:0}
.rm-lane time,.rm-m{flex:none;color:var(--muted);font-size:var(--fs-s)}
.rm-about{padding-top:8px;border-top:1px solid var(--line)}
.rm-ico{display:inline-grid;place-items:center;color:var(--muted)}
.rm-gsum{display:flex;align-items:center;gap:10px;margin:0 0 10px;color:var(--muted);font-size:var(--fs-s)}
.rm-gcards{padding:0}
.rm-goals{padding-bottom:20px;border-bottom:1px solid var(--line)}
.rm-goals .rm-next-year{margin-left:12px}
@container main (max-width:1000px){.rm-lanes{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.rm-lanes>.rm-lane:first-child{grid-column:1/-1}}
@container main (max-width:720px){
.rm-row{grid-template-columns:minmax(0,1fr)}
.rm-who{border-right:0;border-bottom:1px solid var(--line);padding:12px}
.rm-cards{grid-template-columns:minmax(0,1fr);padding:10px}
.rm-lanes{grid-template-columns:minmax(0,1fr)}
}
@media (max-width:640px){.rm-lane li{min-height:44px}.rm-views .vt-seg{width:100%}}
`;
