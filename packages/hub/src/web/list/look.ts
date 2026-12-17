/**
 * The list engine's look. A list row lays its cells in named grid columns
 * shared by every row of its group (a subgrid), each cell placed by its own
 * name, so the title always takes the flexible track and keys line up.
 * The table and the tree share one grid of their own; the board scrolls
 * sideways in its own box; the Display popover's rows sit in the kit's
 * popover. Every color is a token.
 */
export const LIST_CSS = `
.work-page{display:flex;flex-direction:column;gap:14px;min-width:0}
.work-facts{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.work-facts .chip{height:24px;padding:0 9px;text-decoration:none}
.work-facts .chip.bad{background:var(--bad-bg);border-color:var(--bad-line);color:var(--bad-ink)}
.work-facts .chip.warn{background:var(--warn-bg);border-color:var(--warn-line);color:var(--warn-ink)}
.work-facts .chip.ok{background:var(--ok-bg);border-color:var(--ok-line);color:var(--ok-ink)}
.facts-sum{display:none;margin:0;color:var(--muted);font-size:var(--fs-s)}
.work-bar{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;border-bottom:1px solid var(--line);padding-bottom:10px}
.work-bar .sp{flex:1}
.ls-say{margin:0;color:var(--bad-ink)}
.bv-bar{display:flex;flex-wrap:wrap;gap:8px 10px;align-items:center}
.bv-bar .sp{flex:1}
.bv-bar .chip{height:26px;padding:0 10px;text-decoration:none}
.bv-said{color:var(--muted);font-size:var(--fs-s)}
.pr-fixed{color:var(--muted)}
.bd-add{margin-left:auto;display:grid;place-items:center;width:22px;height:22px;border-radius:var(--r-s);border:1px solid transparent;background:none;color:var(--muted);cursor:pointer}
.bd-add:hover,.bd-add:focus-visible{border-color:var(--line);color:var(--ink)}
.bd-cell .bd-add{margin:2px auto 0}
.bd-lim{font:var(--w-medium) var(--fs-xs) var(--mono);color:var(--muted);padding:0 5px;border-radius:var(--r-xs);box-shadow:inset 0 0 0 1px var(--line)}
.bd-lim.over{color:var(--bad-ink);background:var(--bad-bg);box-shadow:inset 0 0 0 1px var(--bad-line)}
.bd-over{box-shadow:inset 0 0 0 1px var(--bad-line)}
.ls{min-width:0}
.fc{display:flex;flex-direction:column;gap:26px;max-width:980px}
.fc-sec{display:flex;flex-direction:column;gap:8px}
.fc-sec>h2{display:flex;align-items:center;gap:8px;margin:0;font:var(--w-strong) var(--fs-m) var(--font);color:var(--ink)}
.fc-sec>h2 .n{font:var(--w-medium) var(--fs-xs) var(--mono);color:var(--muted)}
.fc-dot{width:8px;height:8px;border-radius:var(--r-pill);background:var(--path-slate)}
.fc-yours .fc-dot{background:var(--accent-ink)}
.fc-moving .fc-dot{background:var(--path-amber)}
.fc-sec>.ls-rows{border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);overflow:hidden}
.fc-yours>.ls-rows{border-color:var(--line2);box-shadow:inset 3px 0 0 var(--accent-ink)}
.fc-none{margin:0;color:var(--muted);font-size:var(--fs-s)}
.fc-all{align-self:flex-start;display:inline-flex;align-items:center;min-height:28px;color:var(--accent-ink);font-size:var(--fs-s);text-decoration:none}
.fc-all:hover{text-decoration:underline}
.fc-shelf{display:flex;flex-wrap:wrap;gap:8px;padding-top:6px;border-top:1px solid var(--line)}
.fc-shelf a{display:inline-flex;align-items:baseline;gap:6px;min-height:36px;padding:8px 14px;border:1px solid var(--line);border-radius:var(--r-pill);color:var(--muted);font-size:var(--fs-s);text-decoration:none}
.fc-shelf a:hover{border-color:var(--line2);color:var(--ink)}
.fc-shelf b{color:var(--ink);font-weight:var(--w-strong);font-variant-numeric:tabular-nums}
.fc-shelf a.done b{color:var(--ok-ink)}
.ls-group{border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);margin:0 0 12px;overflow:hidden}
.ls-gh{display:flex;align-items:center;gap:8px;padding:9px 14px;border-bottom:1px solid var(--line);background:var(--sunken);font-size:var(--fs-s)}
.ls-gh b{font-weight:var(--w-medium)}
.ls-gh .n,.bd-h .n{font:var(--w-medium) var(--fs-xs) var(--mono);color:var(--muted)}
.ls-gh .ring,.bd-h .ring{width:14px;height:14px}
.muted{color:var(--muted)}
.ls-rows{display:grid;grid-template-columns:[pick] auto [mark] minmax(16px,auto) [key] max-content [title] minmax(0,1fr) [props] auto;column-gap:0}
.ls-row{grid-column:1/-1;display:grid;grid-template-columns:subgrid;align-items:start;padding:10px 14px;border-top:1px solid var(--line);color:inherit;text-decoration:none;outline-offset:-2px}
.ls-row:first-child{border-top:0}
.ls-row:hover{background:var(--hover)}
.ls-row.quiet .ls-t{color:var(--muted)}
.ls-pick{grid-column:pick;padding-right:10px}
.ls-mark{grid-column:mark;display:flex;align-items:center;height:20px}
.ls-key{grid-column:key;padding:0 14px 0 10px;line-height:20px}
.ls-title{grid-column:title;display:flex;flex-direction:column;gap:2px;min-width:0}
.ls-t{line-height:20px;overflow-wrap:anywhere}
.ls-sub{color:var(--muted);font-size:var(--fs-s)}
.ls-props{grid-column:props;display:flex;gap:6px;align-items:center;justify-content:flex-end;padding-left:12px;min-height:20px}
.ls.compact .ls-row{padding-top:6px;padding-bottom:6px}
.ls.compact .ls-sub{display:none}
.ls-more{display:block;padding:8px 14px;border-top:1px solid var(--line);color:var(--muted);font-size:var(--fs-s);text-align:center;text-decoration:none}
.ls-more:hover{background:var(--hover);color:var(--ink)}
.ls-add{display:flex;align-items:center;gap:6px;margin:4px 8px 8px;color:var(--muted)}
.ls-empty{margin:0;padding:12px 14px;color:var(--muted);font-size:var(--fs-s)}
.cell{display:inline-flex;align-items:center;gap:5px;color:var(--muted);font-size:var(--fs-s);white-space:nowrap}
.cell.size{font:var(--fs-xs) var(--mono);border:1px solid var(--line2);border-radius:var(--r-xs);padding:0 5px;height:20px}
.cell.warn{color:var(--warn-ink)}
.cell.bad{color:var(--bad-ink)}
.cell.tag{border:1px solid var(--line);border-radius:var(--r-pill);padding:0 8px;height:22px}
.cell.late{color:var(--bad-ink);font-weight:var(--w-medium)}
.cell.bad.tag{background:var(--bad-bg);border-color:var(--bad-line)}
.cell.warn.tag{background:var(--warn-bg);border-color:var(--warn-line)}
[data-drag]{cursor:grab}
.dragging{opacity:.5}
.drop-before{box-shadow:inset 0 2px 0 var(--accent)!important}
.drop-after{box-shadow:inset 0 -2px 0 var(--accent)!important}
.drop-on{box-shadow:0 0 0 2px var(--accent)!important}
.ls-table,.ls-tree{border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);overflow-x:auto}
.tb{display:grid;grid-template-columns:var(--tb-cols);min-width:max-content}
.tb-r{grid-column:1/-1;display:grid;grid-template-columns:subgrid;border-top:1px solid var(--line);align-items:start}
.tb-r>span{padding:9px 12px;min-width:0;line-height:20px}
.tb-h{border-top:0;position:sticky;top:0;background:var(--sunken);z-index:1}
.tb-h>span{color:var(--muted);font-size:var(--fs-s);font-weight:var(--w-medium);white-space:nowrap}
.tb-h>[aria-sort]{color:var(--ink)}
.tb-r:not(.tb-h):hover{background:var(--hover)}
.tb-r.quiet .ls-t{color:var(--muted)}
.tb-key{display:flex;gap:8px;align-items:center}
.tb-title{display:flex;gap:8px;align-items:flex-start;max-width:520px}
.tb-mark{display:flex;align-items:center;height:20px;flex:none}
.ls.compact .tb-r>span{padding-top:5px;padding-bottom:5px}
.ls-tree.line .tb-r{align-items:center}
.ls-tree.line .tb-r.tr-r>span{display:flex;align-items:center;min-height:44px;padding-top:10px;padding-bottom:10px}
.ls-tree.line .tr-words{white-space:nowrap;overflow-wrap:normal}
.ls-tree.line .tr-strong{background:color-mix(in srgb,var(--panel) 60%,var(--raise))}
.ls-tree.line .tr-strong .ls-t{font-weight:var(--w-medium)}
@container main (max-width:640px){
.ls-tree.line>.tb{display:block;min-width:0}
.ls-tree.line .tb-h{display:none}
.ls-tree.line .tb-r.tr-group{display:block}
.ls-tree.line .tb-r.tr-r{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px 12px;padding:10px 14px}
.ls-tree.line .tb-r.tr-r>span{padding:0;min-height:0}
.ls-tree.line .tb-r.tr-r>span:empty{display:none}
.ls-tree.line .tr-r>.tr-title{flex:1 1 100%;padding-left:calc(var(--depth) * 12px)!important}
.ls-tree.line .tr-words{white-space:normal;overflow-wrap:anywhere}
.ls-tree.line .tr-r>span:has(.gl-bar){flex:1 1 100%}
}
.tr-tools{display:flex;gap:8px;justify-content:flex-end;padding:8px 12px;border-bottom:1px solid var(--line)}
.tr-title{display:flex;gap:6px;align-items:flex-start;padding-left:calc(12px + var(--depth) * 22px)!important}
.tr-tog{width:20px;height:20px;flex:none;display:grid;place-items:center;border:0;background:none;color:var(--muted);border-radius:var(--r-xs);cursor:pointer}
button.tr-tog:hover{background:var(--hover);color:var(--ink)}
@media (pointer:coarse){button.tr-tog{position:relative}button.tr-tog::after{content:"";position:absolute;inset:-10px}}
.tr-tog[aria-expanded=false]>svg{transform:rotate(-90deg)}
.tr-words{min-width:0;overflow-wrap:anywhere}
.tr-words .ls-sub{display:block}
.row-badge{display:inline-grid;place-items:center;height:20px;min-width:26px;padding:0 5px;flex:none;border-radius:var(--r-xs);box-shadow:inset 0 0 0 1px var(--line2);color:var(--ink2);font:var(--w-strong) var(--fs-xs) var(--font);letter-spacing:.02em}
.row-badge.violet{background:color-mix(in srgb,var(--path-violet) 18%,var(--panel));color:color-mix(in srgb,var(--path-violet) 65%,var(--ink));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--path-violet) 40%,var(--panel))}
.row-badge.amber{background:color-mix(in srgb,var(--path-amber) 14%,var(--panel));color:color-mix(in srgb,var(--path-amber) 55%,var(--ink));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--path-amber) 40%,var(--panel))}
.row-tag{display:inline-block;margin-left:8px;padding:0 7px;border:1px solid var(--line2);border-radius:var(--r-pill);color:var(--muted);font-size:var(--fs-s);white-space:nowrap}
.hue-dot{display:inline-block;width:8px;height:8px;margin-right:6px;border-radius:var(--r-2xs);flex:none}
.tr-group{background:var(--sunken)}
.tr-group>span{grid-column:1/-1;display:flex;align-items:baseline;gap:8px;font-size:var(--fs-s);color:var(--muted)}
.tr-group b{font-weight:var(--w-medium);color:var(--ink)}
.tr-group .n{font:var(--w-medium) var(--fs-xs) var(--mono)}
.tb-r.tr-group:hover{background:var(--sunken)}
.ls-board{min-width:0}
.bd{display:flex;gap:12px;overflow-x:auto;align-items:flex-start;padding-bottom:8px;min-height:240px}
.bd-col{flex:0 0 288px;max-width:288px;background:var(--sunken);border:1px solid var(--line);border-radius:var(--r-l)}
.bd-in{display:flex;flex-direction:column;gap:8px;padding:10px}
.bd-h{display:flex;align-items:center;gap:8px;padding:2px 4px 4px;font-size:var(--fs-s)}
.bd-h b{font-weight:var(--w-medium)}
.bd-note{margin:-4px 4px 2px;color:var(--muted);font-size:var(--fs-xs)}
.bd-card{display:flex;flex-direction:column;gap:6px;padding:10px 12px;border-radius:var(--r-m);background:var(--panel);border:1px solid var(--line);outline-offset:-2px}
.bd-card:hover{border-color:var(--line2)}
.bd-card.quiet .ls-t{color:var(--muted)}
.bd-l1{display:flex;align-items:center;gap:8px}
.bd-l1 .sp{flex:1}
.bd-card .wb-pick,.ls-row .wb-pick{opacity:0}
.bd-card:hover .wb-pick,.bd-card:focus-within .wb-pick,.ls-row:hover .wb-pick,.ls-row:focus-within .wb-pick,.wb-pick:checked,.picking .wb-pick{opacity:1}
@media (hover:none){.bd-card .wb-pick,.ls-row .wb-pick{opacity:1}}
.run-line{display:inline-flex;flex-wrap:wrap;gap:2px 10px}
.live-line::before{content:"";display:inline-block;width:6px;height:6px;border-radius:var(--r-pill);background:var(--path-emerald);margin-right:6px;vertical-align:middle}
.bd-l1 .ring{width:14px;height:14px}
.bd-l3{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.bd-empty{margin:0;padding:8px 4px;color:var(--muted);font-size:var(--fs-s)}
.bd-more{align-self:stretch}
.bd-fold{flex:0 0 auto;max-width:288px}
.bd-fold>summary{list-style:none;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:8px;padding:10px 8px;color:var(--muted);font-size:var(--fs-s)}
.bd-fold>summary::-webkit-details-marker{display:none}
.bd-fold .vt{writing-mode:vertical-rl}
.bd-fold[open]{flex-basis:288px}
.bd-fold[open]>summary{flex-direction:row;padding-bottom:0}
.bd-fold[open]>summary .vt{writing-mode:horizontal-tb}
.bd-tabs{display:none}
.bd-lanes{display:grid;grid-template-columns:repeat(var(--cols),minmax(240px,288px));gap:8px 12px;align-items:start}
.bd-lanes .bd-col{flex:none;max-width:none}
.bd-colh{display:flex;align-items:center;gap:8px;padding:8px 12px;font-size:var(--fs-s)}
.bd-colh b,.bd-lane-h b{font-weight:var(--w-medium)}
.bd-colh .n,.bd-lane-h .n{font:var(--w-medium) var(--fs-xs) var(--mono);color:var(--muted)}
.bd-colh .ring,.bd-lane-h .ring{width:14px;height:14px}
.bd-lane-h{grid-column:1/-1;position:sticky;left:0;width:max-content;display:flex;align-items:center;gap:8px;padding:10px 2px 0;font-size:var(--fs-s)}
.bd-cell{display:flex;flex-direction:column;gap:8px;padding:8px;min-height:56px}
.bd-cell:empty{min-height:40px}
.bd-cell:empty::after{content:"Nothing here.";color:var(--muted);font-size:var(--fs-s);padding:2px 4px}
.ls.compact .bd-card{padding:7px 10px;gap:4px}
.ls.compact .ls-sub{display:none}
.disp{min-width:0}
.pop .pr{display:flex;align-items:center;gap:10px;padding:7px 14px}
.pop .pr>span:first-child{color:var(--muted);min-width:92px}
.pop .pr>.select,.pop .pr>.seg{margin-left:auto}
.pop hr{border:0;border-top:1px solid var(--line);margin:6px 0}
.pop .props{display:flex;flex-wrap:wrap;gap:5px;padding:4px 14px 8px}
.pop .props .chip{height:26px}
.pop .pf{display:flex;gap:8px;padding:8px 14px 6px;justify-content:space-between;flex-wrap:wrap}
.pop .pnote{margin:0;padding:0 14px 8px;color:var(--muted);font-size:var(--fs-xs);line-height:1.45}
@container main (max-width:640px){.fc-all,.fc-shelf a{min-height:44px;min-width:44px}}
@container main (max-width:760px){.ls-key{display:none}.ls-rows{grid-template-columns:[pick] auto [mark] minmax(20px,auto) [key] 0 [title] minmax(0,1fr) [props] auto}}
@media (max-width:640px){
.work-facts{display:none}
.bd-card .wb-pick,.ls-row .ls-pick,.tb-key .wb-pick{display:none}
.tr-tog{width:24px;height:24px}
.ls a.key{min-width:24px}
.facts-sum{display:block}
.ls-rows{grid-template-columns:[pick] auto [mark] minmax(24px,auto) [key] 0 [title] minmax(0,1fr) [props] 0}
.ls-row{padding:12px}

.ls-props{grid-column:title;grid-row:2;justify-content:flex-start;padding:6px 0 0;flex-wrap:wrap}
.ls-props:empty{display:none}
.bd-tabs{display:flex;flex-wrap:wrap;gap:2px;margin-bottom:10px}
.bd-tabs [role=tab]{flex:1 1 30%;min-width:0;display:flex;flex-direction:column;align-items:center;gap:2px;min-height:52px;padding:6px 10px;border:0;border-radius:var(--r-m);background:none;color:var(--muted);font:var(--w-medium) var(--fs-s) var(--font);cursor:pointer}
.bd-tabs [role=tab] .n{font:600 var(--fs-l) var(--font);color:var(--ink2)}
.bd-tabs .lb{text-align:center;overflow-wrap:anywhere;line-height:1.2}
.bd-tabs [aria-selected=true]{background:var(--press);color:var(--ink)}
.bd{display:block;overflow:visible;min-height:0}
.bd-colh{display:none!important}
.bd-lane-h{padding-top:12px}
.bd-col,.bd-fold{display:none;max-width:none}
.bd-col.on{display:block}
.bd-fold>summary{display:none}
.bd-col.bd-fold.on>.bd-in{display:flex}
.tb-r>span{padding:10px}
.pop .pr{flex-wrap:wrap}
}
`;
