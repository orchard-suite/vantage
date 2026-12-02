/**
 * The roadmap surface's look (VAN-3036). It reads only the shared tokens,
 * so it wears the viewer's colors on a document and the hub's on the Work
 * tab. A roadmap is read like a page: text keeps its size, the bar and the
 * names stay pinned, and a phone gets one horizon at a time.
 */
export const RM_CSS = `
.rm{position:relative;display:flex;flex-direction:column;min-height:0;height:100%;background:var(--bg);color:var(--ink);font-size:var(--fs-s)}
.rm-bar{position:sticky;top:0;z-index:4;display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding:10px 16px;border-bottom:1px solid var(--line);background:var(--panel)}
.rm-title{display:flex;flex-direction:column;gap:2px;margin-right:auto;min-width:0}
.rm-title b{font-size:var(--fs-m);font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rm-title span{color:var(--muted);font-size:var(--fs-xs)}
.rm-seg{display:inline-flex;gap:2px;padding:2px;border:1px solid var(--line2);border-radius:var(--r-pill);background:var(--sunken)}
.rm-seg button{height:28px;padding:0 12px;border:0;border-radius:var(--r-pill);background:none;color:var(--ink2);font:inherit;font-weight:590;cursor:pointer}
.rm-seg button[aria-pressed=true]{background:var(--panel);color:var(--accent-ink);box-shadow:var(--shadow)}
.rm-fresh{color:var(--muted);font-size:var(--fs-xs);white-space:nowrap}
.rm-fresh::before{content:"";display:inline-block;width:7px;height:7px;margin-right:6px;border-radius:var(--r-pill);background:var(--ok-ink);vertical-align:1px}
.rm-error{margin:0;padding:8px 16px;background:var(--bad-bg);color:var(--bad-ink)}
.rm-body{flex:1;min-height:0;overflow:auto;-webkit-overflow-scrolling:touch}
.rm-none{padding:32px 16px;color:var(--muted);text-align:center}
.rm-pill{display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:var(--r-pill);background:var(--sunken);color:var(--ink2);font-size:var(--fs-xs);font-weight:590;white-space:nowrap}
.rm-t-in-progress{--tone:var(--accent)}.rm-t-done{--tone:var(--ok-ink)}.rm-t-not-started,.rm-t-parked{--tone:var(--faint)}
.rm-t-late{--tone:var(--bad-ink)}.rm-t-asking,.rm-t-quiet{--tone:var(--warn-ink)}
.rm-pill.rm-t-in-progress{background:var(--accent-soft);color:var(--accent-ink)}.rm-pill.rm-t-done{background:var(--ok-bg);color:var(--ok-ink)}
.rm-pill.bad{background:var(--bad-bg);color:var(--bad-ink)}.rm-pill.warn{background:var(--warn-bg);color:var(--warn-ink)}
.rm-key{font:590 var(--fs-xs) var(--mono);color:var(--muted);white-space:nowrap}

.rm-tabs{display:none}
.rm-cols{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(280px,1fr);gap:16px;padding:16px;align-items:start;min-width:min-content}
.rm-col{display:flex;flex-direction:column;gap:8px;padding:10px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--sunken);min-height:120px}
.rm-col.drop-to{border-color:var(--accent)}
.rm-col h3{display:flex;justify-content:space-between;align-items:baseline;margin:2px 4px 4px;font-size:var(--fs-m);font-weight:650}
.rm-col h3 span{color:var(--muted);font-size:var(--fs-xs);font-weight:510}
.rm-card{position:relative;display:flex;flex-direction:column;gap:6px;padding:10px 12px 10px 15px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--panel);cursor:pointer}
.rm-card::before{content:"";position:absolute;left:0;top:10px;bottom:10px;width:3px;border-radius:var(--r-pill);background:var(--tone)}
.rm-card:hover{border-color:var(--line2)}
.rm-card:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.rm-card.rm-t-late,.rm-card.rm-t-asking{border-color:var(--tone)}
.rm-card.dim,.rm-card.rm-t-quiet{opacity:.62}
.rm-card.dragging{opacity:.4}.rm-card.drop-to{border-color:var(--accent)}
.rm-card[draggable=true]{cursor:grab}
.rm-card-head{display:flex;align-items:center;gap:8px}
.rm-card-head .rm-pill{margin-left:auto}
.rm-card b{font-size:var(--fs-m);font-weight:650;line-height:1.3}
.rm-note{color:var(--ink2);line-height:1.4;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.rm-meter{display:flex;align-items:center;gap:8px;color:var(--muted);font-size:var(--fs-xs)}
.rm-meter i{display:block;flex:0 0 96px;height:5px;border-radius:var(--r-pill);background:var(--line)}
.rm-meter i b{display:block;height:100%;border-radius:var(--r-pill);background:var(--tone)}
.rm-meta{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;color:var(--muted);font-size:var(--fs-xs)}
.rm-meta .warn{color:var(--warn-ink);font-weight:590}.rm-meta .bad{color:var(--bad-ink);font-weight:590}
.rm-meta .end{margin-left:auto;color:var(--ink);font-weight:590}
.rm-move{display:flex;flex-wrap:wrap;gap:6px}
.rm-move button,.rm-shelf{height:26px;padding:0 10px;border:1px solid var(--line);border-radius:var(--r-pill);background:var(--panel);color:var(--ink2);font:inherit;font-size:var(--fs-xs);cursor:pointer}
.rm-move button:disabled{opacity:.45;cursor:default}
.rm-shelf{height:auto;min-height:32px;padding:6px 12px;border-style:dashed;border-radius:var(--r-m);background:none;text-align:left}
.rm-card:has(>.wb-pick){padding-right:34px}
.rm-card .wb-pick{position:absolute;right:6px;top:6px;width:24px;height:24px;margin:0}

.rm-tl{display:grid;min-width:min-content;position:relative}
.rm-tl-corner,.rm-tl-axis{position:sticky;top:0;z-index:3;height:40px;background:var(--panel);border-bottom:1px solid var(--line)}
.rm-tl-corner{left:0;z-index:4;display:flex;align-items:flex-end;padding:0 12px 8px;color:var(--muted);font-size:var(--fs-xs);border-right:1px solid var(--line)}
.rm-tl-axis{position:sticky}
.rm-tl-tick{position:absolute;bottom:8px;color:var(--muted);font-size:var(--fs-xs);white-space:nowrap;transform:translateX(4px)}
.rm-tl-group{grid-column:1 / -1;padding:12px 0 4px;color:var(--muted);font-size:var(--fs-xs);font-weight:700;letter-spacing:.06em;text-transform:uppercase;background:var(--bg)}
.rm-tl-name{position:sticky;left:0;z-index:2;display:flex;border:0;align-items:flex-start;gap:8px;min-width:0;min-height:34px;padding:7px 12px;border-right:1px solid var(--line);border-bottom:1px solid var(--line);background:var(--panel);cursor:pointer;text-align:left;font:inherit;color:inherit}
.rm-tl-name span{line-height:20px}
.rm-tl-name span:last-child{min-width:0;overflow-wrap:anywhere}
.rm-tl-name.crit span:last-child{font-weight:650}
.rm-tl-name:hover{background:var(--hover)}
.rm-tl-track{position:relative;min-height:34px;border-bottom:1px solid var(--line)}
.rm-tl-line{position:absolute;top:0;bottom:0;border-left:1px solid var(--line)}
.rm-tl-today{position:absolute;top:0;bottom:0;border-left:2px solid var(--accent);z-index:1}
.rm-tl-flag{position:absolute;bottom:6px;z-index:1;padding:1px 8px;border-radius:var(--r-pill);background:var(--accent);color:var(--on-accent);font-size:var(--fs-xs);font-weight:700;transform:translateX(-50%)}
.rm-tl-ms{position:absolute;top:0;bottom:0;border-left:1px dashed var(--ink2)}
.rm-tl-ms.risk{border-left-color:var(--bad-ink)}
.rm-tl-bar{position:absolute;top:10px;height:14px;border-radius:var(--r-s);background:var(--tone)}
.rm-tl-bar.hollow{background:none;border:2px dashed var(--tone)}
.rm-tl-band{position:absolute;top:13px;height:8px;border-radius:var(--r-s);border:1px dashed var(--tone);background:color-mix(in srgb,var(--tone) 12%,transparent)}
.rm-tl-band.near{border-style:solid;background:color-mix(in srgb,var(--tone) 35%,transparent)}
.rm-tl-band.lead{top:16px;height:0;border-width:1px 0 0;border-style:dotted;background:none}
.rm-tl-mid{position:absolute;top:8px;height:18px;border-left:2px solid var(--tone)}
.rm-tl-plan{position:absolute;top:27px;height:3px;border-radius:var(--r-pill);background:var(--line2)}
.rm-tl-promise{position:absolute;top:6px;height:22px;border-left:2px solid var(--ink)}
.rm-tl-promise.late{border-left-color:var(--bad-ink)}
.rm-tl-ring{position:absolute;top:6px;height:22px;border:1px solid var(--bad-ink);border-radius:var(--r-m);opacity:.6}
.rm-tl-note{position:absolute;top:9px;color:var(--muted);font-size:var(--fs-xs);white-space:nowrap}
.rm-tl-group span,.rm-tl-foot span{position:sticky;left:12px;z-index:2}
.rm-tl-foot{grid-column:1 / -1;padding:10px 0;color:var(--muted);font-size:var(--fs-xs)}
.rm-tl-foot.risk{color:var(--bad-ink);font-weight:590}

.rm-path{position:relative;margin:16px}
.rm-path svg{position:absolute;inset:0;overflow:visible;pointer-events:none}
.rm-path .rm-card{position:absolute;box-sizing:border-box;overflow:hidden;gap:4px;padding:8px 12px 8px 15px}
.rm-path .rm-card b{font-size:var(--fs-s);line-height:1.3;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:1;overflow-wrap:anywhere}
.rm-path .crit{border-color:var(--bad-ink)}
.rm-path .rm-meta{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rm-path .rm-meta.crit{color:var(--bad-ink);font-weight:590}
.rm-path-note{position:absolute;color:var(--muted);font-size:var(--fs-xs)}
.rm-path-ms{position:absolute;display:flex;align-items:center;gap:8px;font-weight:650;white-space:nowrap}
.rm-path-ms i{width:22px;height:22px;transform:rotate(45deg);background:var(--ink)}
.rm-path-ms.risk{color:var(--bad-ink)}.rm-path-ms.risk i{background:var(--bad-ink)}
.rm-steps{display:none;padding:12px 16px;flex-direction:column;gap:14px}
.rm-step h4{margin:0 0 6px;color:var(--muted);font-size:var(--fs-xs);font-weight:700;letter-spacing:.06em;text-transform:uppercase}
.rm-step .rm-card{margin-bottom:8px}
.rm-wait{color:var(--muted);font-size:var(--fs-xs)}

.rm-sheet{position:absolute;top:0;right:0;bottom:0;z-index:6;box-sizing:border-box;display:flex;flex-direction:column;gap:12px;width:min(380px,100%);padding:16px;overflow:auto;border-left:1px solid var(--line2);background:var(--panel);box-shadow:var(--shadow3)}
.rm-sheet[hidden]{display:none}
.rm-sheet-head{display:flex;align-items:center;gap:8px}
.rm-sheet-head button{margin-left:auto;height:28px;padding:0 10px;border:1px solid var(--line);border-radius:var(--r-pill);background:none;color:var(--ink2);font:inherit;cursor:pointer}
.rm-sheet h2{margin:0;font-size:var(--fs-l);line-height:1.3}
.rm-sheet dl{display:grid;grid-template-columns:auto 1fr;gap:6px 12px;margin:0}
.rm-sheet dt{color:var(--muted)}.rm-sheet dd{margin:0}
.rm-sheet ul{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px}
.rm-sheet li>*{display:flex;gap:8px;align-items:baseline;color:inherit;text-decoration:none}
.rm-sheet li>a{margin:-4px -6px;padding:4px 6px;border-radius:var(--r-s)}.rm-sheet li>a:hover{background:var(--hover)}
.rm-sheet a.rm-open{align-self:flex-start;color:var(--accent);font-weight:590;text-decoration:none}

@media (max-width:720px){
  .rm-bar{padding:8px 12px}
  .rm-tabs{display:flex;gap:6px;padding:8px 12px 0;overflow-x:auto}
  .rm-tabs button{flex:0 0 auto;height:30px;padding:0 12px;border:1px solid var(--line);border-radius:var(--r-pill);background:var(--panel);color:var(--ink2);font:inherit;font-weight:590}
  .rm-tabs button[aria-current=true]{border-color:var(--accent);color:var(--accent-ink);background:var(--accent-soft)}
  .rm-cols{grid-auto-columns:100%;gap:0;padding:8px 0;overflow-x:auto;scroll-snap-type:x mandatory;min-width:0;scrollbar-width:none}
  .rm-col{scroll-snap-align:start;box-sizing:border-box;margin:0;border:0;padding:4px 12px;background:none}
  .rm-col h3{display:none}
  .rm-tl-name{max-width:160px}
  .rm-path{display:none}
  .rm-steps{display:flex}
  .rm-sheet{top:auto;left:0;width:100%;max-height:75%;border-left:0;border-top:1px solid var(--line2);border-radius:var(--r-xl) var(--r-xl) 0 0}
}
`;
