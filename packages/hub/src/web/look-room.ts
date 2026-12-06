/** The Room (the app's room.tsx): the bar of work by class, who holds what as rows of cards, and the lanes under them. */
export const ROOM_CSS = `
.room{display:flex;flex-direction:column;gap:20px}
.room-faces{display:inline-flex;align-items:center;gap:2px;margin-right:4px}
.room-views{display:flex}
.room-bar{display:flex;flex-direction:column;gap:8px}
.room-strip{display:flex;gap:2px;height:6px;border-radius:var(--r-pill);overflow:hidden;background:var(--sunken)}
.room-strip i{display:block;min-width:3px}
.room-strip i.not-started{background:var(--faint)}
.room-strip i.in-progress{background:var(--path-amber)}
.room-strip i.done{background:var(--path-emerald)}
.room-strip i.parked{background:var(--line2)}
.room-legend{display:flex;flex-wrap:wrap;gap:4px 18px;margin:0;color:var(--muted);font-size:var(--fs-s)}
.room-legend span{display:inline-flex;align-items:center;gap:6px}
.room h2{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 8px;margin:0 0 10px;font:var(--w-medium) var(--fs-s)/1.4 var(--font);color:var(--ink2)}
.room h2 .ct{color:var(--muted);font-weight:400}
.room-by{color:var(--muted);font-weight:400}
.room-all{display:inline-flex;align-items:center;min-height:24px;margin-left:auto;color:var(--accent-ink);text-decoration:none;font-weight:400}
.room-all:hover{text-decoration:underline}
.room-grid{border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);overflow:hidden}
.room-row{display:grid;grid-template-columns:minmax(200px,260px) minmax(0,1fr);border-top:1px solid var(--line)}
.room-row:first-child{border-top:0}
.room-who{display:flex;gap:10px;align-items:flex-start;padding:14px 16px;border-right:1px solid var(--line);min-width:0}
.room-who>div{display:flex;flex-direction:column;gap:2px;min-width:0}
.room-who b{font-weight:var(--w-medium);overflow-wrap:anywhere}
.room-who span{color:var(--muted);font-size:var(--fs-s)}
.room-who .room-live{display:inline-flex;align-items:center;gap:6px;color:var(--ok-ink)}
.room-who .room-live::before{content:"";width:7px;height:7px;border-radius:var(--r-pill);background:var(--path-emerald)}
.room-you{display:inline-block;margin-left:4px;padding:0 6px;border-radius:var(--r-pill);background:var(--sunken);color:var(--muted);font:400 var(--fs-xs)/18px var(--font);vertical-align:1px}
.room-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px;padding:12px;align-items:start}
.room-card{display:flex;flex-direction:column;gap:6px;padding:10px 12px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--bg);min-width:0}
.room-card:hover{border-color:var(--line2)}
.room-ch{display:flex;align-items:center;gap:8px}
.room-size{margin-left:auto;padding:0 6px;border:1px solid var(--line);border-radius:var(--r-xs);font:var(--fs-xs)/18px var(--mono);color:var(--muted)}
.room-t{color:var(--ink);text-decoration:none;line-height:1.4;min-height:24px;overflow-wrap:anywhere}
.room-t:hover{text-decoration:underline;text-underline-offset:2px}
.room-line{color:var(--muted);font-size:var(--fs-s)}
.room-more{align-self:center;justify-self:start}
.room-away{margin:0;padding:14px 16px;align-self:center;color:var(--ink2);line-height:1.5}
.room-away a:not(.key){color:var(--accent-ink)}
.room-none{margin:0;color:var(--muted);font-size:var(--fs-s)}
.room-lanes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:24px;padding-top:4px}
.room-lane ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column}
.room-lane li{display:flex;align-items:center;gap:8px;min-height:36px;padding:6px 0;border-top:1px solid var(--line);min-width:0}
.room-lane li:first-child{border-top:0}
.room-lane li>a:not(.key){flex:1 1 auto;line-height:24px;min-width:0;color:var(--ink);text-decoration:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.room-lane li>a:not(.key):hover{text-decoration:underline;text-underline-offset:2px}
.room-lane li>.room-size{margin-left:0}
.room-lane time,.room-m{flex:none;color:var(--muted);font-size:var(--fs-s)}
.room-about{padding-top:8px;border-top:1px solid var(--line)}
.room-ico{display:inline-grid;place-items:center;color:var(--muted)}
.room-gsum{display:flex;align-items:center;gap:10px;margin:0 0 10px;color:var(--muted);font-size:var(--fs-s)}
.room-gcards{padding:0}
.room-goals{padding-bottom:20px;border-bottom:1px solid var(--line)}
.room-goals .room-next-year{margin-left:12px}
@container main (max-width:1000px){.room-lanes{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.room-lanes>.room-lane:first-child{grid-column:1/-1}}
@container main (max-width:720px){
.room-row{grid-template-columns:minmax(0,1fr)}
.room-who{border-right:0;border-bottom:1px solid var(--line);padding:12px}
.room-cards{grid-template-columns:minmax(0,1fr);padding:10px}
.room-lanes{grid-template-columns:minmax(0,1fr)}
}
@media (max-width:640px){.room-lane li{min-height:44px}.room-views .vt-seg{width:100%}}
`;
