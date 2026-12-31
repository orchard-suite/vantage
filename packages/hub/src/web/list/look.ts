/**
 * The list engine's look. A list is one grid: its groups, their rows, and
 * each row's cells share its columns (subgrids), each property a column as
 * wide as its widest value, so the title always takes the flexible track
 * and every property lines up down the whole list. At size M, and in a
 * list narrower than its columns, a row's properties fold under its title.
 * The table and the tree share one grid of their own; the board scrolls
 * sideways in its own box; the Display popover's rows sit in the kit's
 * popover. Every color is a token.
 */
export const LIST_CSS = `
.work-page{display:flex;flex-direction:column;gap:14px;min-width:0}
.work-bar{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;border-bottom:1px solid var(--line);padding-bottom:10px}
.work-bar .sp{flex:1}
:is(.work-page:not(.gpl)>.work-bar,.work-page:not(.gpl)>.ctl>.work-bar){border-bottom:0;padding-bottom:0}
@container main (max-width:640px){:is(.work-page:not(.gpl)>.work-bar,.work-page:not(.gpl)>.ctl>.work-bar):not(:has(.wk-save)){flex-wrap:nowrap}:is(.work-page:not(.gpl)>.work-bar,.work-page:not(.gpl)>.ctl>.work-bar)>.btn{flex:none}.wk-keep{position:relative;width:44px;height:44px;padding:0;justify-content:center}.wk-keep>.wk-keep-l{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}}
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
.ls-at{container:ls/inline-size;min-width:0}
.ls-list{display:grid;grid-template-columns:[pick] auto [mark] auto [key] max-content [type] auto [title] minmax(min(100%,280px),1fr) [flag] fit-content(276px) var(--ls-props,);border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);overflow:clip}
.ls-group,.ls-rows{grid-column:1/-1;display:grid;grid-template-columns:subgrid}
.ls-group+.ls-group{border-top:1px solid var(--line)}
.ls-gh{grid-column:1/-1;position:sticky;top:var(--topbar);z-index:2;display:flex;flex-direction:column;gap:3px;padding:10px 14px 9px;border-bottom:1px solid var(--line);background:var(--sunken);font-size:var(--fs-s)}
.ls-gt{display:flex;align-items:center;flex-wrap:wrap;gap:4px 10px}
.ls-gh b{font-weight:var(--w-strong);color:var(--ink)}
.ls-gh .n,.bd-h .n{font:var(--w-medium) var(--fs-xs) var(--mono);color:var(--muted)}
.ls-gh .ring,.bd-h .ring{width:14px;height:14px}
.ls-say-d{margin:0;color:var(--muted);line-height:1.45;text-wrap:pretty}
.ls-ga{margin-left:auto;color:var(--accent-ink);font-size:var(--fs-s)}
.ls-go{font-size:var(--fs-s);color:var(--accent-ink);text-decoration:none;white-space:nowrap}.ls-ga+.ls-go{margin-left:0}.ls-gt>.ls-go:not(.ls-ga+.ls-go){margin-left:auto}
.ls-gt b.you{color:var(--group-you)}
.ls-lbl{font:var(--w-strong) var(--fs-xs) var(--mono);letter-spacing:.1em;text-transform:uppercase;color:var(--faint)}
.ls-lbl.leaf{color:var(--leaf)}
.ls-gu{grid-column:1/-1;display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 10px;padding:10px 14px;background:var(--sunken);border-bottom:1px solid var(--line)}
.ls-gu b{font-weight:var(--w-strong);color:var(--ink)}
.ls-gu .muted{font-size:var(--fs-s)}
.ls-group.sub+.ls-group.sub{border-top:0}
.ls-gh.sub{padding-left:30px;background:color-mix(in srgb,var(--sunken) 40%,var(--panel))}
.ls-group.sub .ls-row{padding-left:30px}
.ls-gb{all:unset;cursor:pointer;border-radius:var(--r-xs)}
.ls-gb:hover b,.ls-gb[aria-expanded=true] b{text-decoration:underline;text-decoration-color:var(--accent);text-underline-offset:3px}
.ls-gb:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.ls-card{left:0;right:auto;width:400px;padding:14px 16px;display:flex;flex-direction:column;gap:10px;font-weight:normal}
.ls-card-t{display:flex;align-items:center;gap:8px}
.ls-card-t b{font-size:var(--fs-l)}
.ls-kv{display:grid;grid-template-columns:96px 1fr;gap:5px 10px}
.ls-kv-r{display:contents}
.ls-kv-r>.mono{color:var(--ink2)}
.ls-srf{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.ls-srf i{font:normal var(--fs-xs) var(--mono);background:var(--panel);border:1px solid var(--line2);border-radius:var(--r-xs);padding:1px 6px}
.ls-src{display:flex;align-items:center;gap:8px;padding-top:9px;border-top:1px solid var(--line);color:var(--muted);font-size:var(--fs-xs)}
.ls-src .btn{margin-left:auto;flex:none}
.ls-gh:has(.ls-card){z-index:3}
.ls-list:has(.ls-card){overflow:visible}
.who-a{color:inherit;text-decoration:underline;text-decoration-color:var(--line2);text-underline-offset:3px}
.who-a:hover{color:var(--ink);text-decoration-color:var(--accent)}
.ls-list:is(.comfortable,.roomy) .ls-p[data-p=holder]:not(:empty)::after{content:"is on it";margin-left:4px;color:var(--muted)}
.ls-row:has(.wb-pick:checked){background:var(--press)}
.ls-say-d a{color:var(--ink2);text-decoration:underline;text-decoration-color:var(--line2);text-underline-offset:3px}
.ls-say-d a:hover{color:var(--ink);text-decoration-color:var(--accent)}
.ls-say-d .btn{margin-left:4px;vertical-align:baseline}
.muted{color:var(--muted)}
.ls-row{grid-column:1/-1;display:grid;grid-template-columns:subgrid;align-items:center;padding:8px 14px;border-top:1px solid var(--line);color:inherit;text-decoration:none;outline-offset:-2px}
.ls-rows>.ls-row:first-child{border-top:0}
.ls-row:hover{background:var(--hover)}
.ls-row[aria-current]{background:var(--press);box-shadow:inset 2px 0 0 var(--accent)}
.ls-row.quiet .ls-t{color:var(--muted)}
.ls-pick{grid-column:pick;padding-right:10px;display:flex;align-items:center}
.ls-mark{grid-column:mark;display:flex;align-items:center;height:20px;padding-right:10px}
.ls-kt{display:contents}
.ls-key{grid-column:key;padding-right:12px;line-height:20px}
.ls-type{grid-column:type;display:flex;align-items:center;padding-right:12px}
.ls-type:empty{padding:0}
.ls-flag{grid-column:flag;display:flex;align-items:center;min-width:0}
.ls-flag:not(:empty){padding-left:16px}
.ls-ty{display:flex;flex:1;align-items:center;justify-content:center;height:20px;padding:0 7px;border-radius:var(--r-xs);background:var(--hover);color:var(--ink2);font-size:var(--fs-xs);font-weight:var(--w-strong);white-space:nowrap}
.ls-ty.epic{background:color-mix(in srgb,var(--path-violet) 16%,transparent);color:var(--path-violet)}
.ls-ty.story{background:var(--accent-soft);color:var(--accent-ink)}
.ls-ty.feature{background:color-mix(in srgb,var(--path-lime) 16%,transparent);color:var(--path-lime)}
.ls-ty.bug{background:var(--bad-bg);color:var(--bad-ink)}
.ls-fl{display:inline-block;max-width:100%;height:20px;padding:0 8px;border-radius:var(--r-pill);font-size:var(--fs-xs);line-height:20px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ls-fl.epic{background:color-mix(in srgb,var(--path-violet) 16%,transparent);color:var(--path-violet)}
.ls-fl.planned{background:var(--warn-bg);color:var(--warn-ink)}
.ls-fl.busy{background:var(--accent-soft);color:var(--accent-ink)}
.ls-title{grid-column:title;display:flex;flex-direction:column;gap:2px;min-width:0}
.ls-t{line-height:20px;overflow-wrap:anywhere;color:var(--ink)}
.ls-sub{color:var(--muted);font-size:var(--fs-s)}
.ls-props{display:contents}
.ls-p{display:flex;align-items:center;min-height:20px;padding-left:16px;white-space:nowrap;color:var(--muted);font-size:var(--fs-s)}
.ls-p[data-p=age]{justify-content:flex-end}
.ls-kp{display:none}
.ls.compact .ls-sub:not(.keep){display:none}
.ls-list:is(.comfortable,.roomy){grid-template-columns:[pick] auto [mark] auto [title] minmax(0,1fr)}
.ls-list:is(.comfortable,.roomy) :is(.ls-key,.ls-type){display:none}
.ls-kp{gap:6px}
.ls-kp .ls-ty{flex:none}
.ls-list:is(.comfortable,.roomy) .ls-kp{display:flex}
.ls-list:is(.comfortable,.roomy) .ls-row{align-items:start;padding-top:10px;padding-bottom:10px}
.ls-list:is(.comfortable,.roomy) .ls-props{grid-column:title;grid-row:2;display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;margin-top:4px}
/* Dots part the facts on a wide M row; folded narrow, a wrapped line would start on one. */
@container ls (min-width:781px){.ls-list:is(.comfortable,.roomy) .ls-props>:not(:empty)~:not(:empty):not(.ls-kp+*):not(.ls-kp+.ls-flag:empty+*):not([data-p=holder]):not([data-p=owner])::before{content:"·";margin-right:8px;color:var(--faint)}.ls-list:is(.comfortable,.roomy) .ls-props>:not(:empty)~[data-p=holder]:not(:empty)::before{content:"·";margin-right:8px;color:var(--faint)}}
/* L adds the item's labels and parent on a line of their own. */
.ls-labels{grid-column:title;grid-row:3;display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:6px;font-size:var(--fs-s)}
.ls-list:is(.comfortable,.roomy) .ls-p,.ls-list:is(.comfortable,.roomy) .ls-kp{padding:0}
.ls-list:is(.comfortable,.roomy) .ls-kp{min-width:64px}
.ls-list:is(.comfortable,.roomy) .ls-p:empty{display:none}
@container ls (max-width:780px){
.ls-list{grid-template-columns:[pick] auto [mark] auto [title] minmax(0,1fr)}
.ls-key,.ls-type{display:none}
.ls-kp{display:flex}
.ls-row{align-items:start;padding-top:10px;padding-bottom:10px}
.ls-props{grid-column:title;grid-row:2;display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;margin-top:4px}
.ls-p{padding:0}
.ls-p:empty,.ls-flag:empty{display:none}
.ls-flag:not(:empty){padding:0}
}
/* A list with a next step keeps it at the row's end at every width (VAN-5084). The key keeps its column down to a phone, where it sits on a line above the title. */
.ls-end{grid-column:end;grid-row:1;align-self:center;justify-content:flex-end}
.ls-list.has-end .ls-row{align-items:center}
.ls-list.has-end:is(.comfortable,.roomy){grid-template-columns:[pick] auto [mark] auto [title] minmax(0,1fr) [end] auto}
@container ls (max-width:780px){
.ls-list.has-end{grid-template-columns:[pick] auto [mark] auto [key] max-content [type] auto [title] minmax(0,1fr) [end] auto}
.ls-list.has-end .ls-key{display:block}
.ls-list.has-end .ls-type{display:flex}
.ls-list.has-end .ls-kp{display:none}
.ls-list.has-end .ls-props:not(:has(.ls-p:not(:empty),.ls-fl)){display:none}
.ls-list.has-end .ls-end{padding-left:12px}
/* What a blocked row comes after sits under its title: beside it, the longest one would take the title's room in every row. */
.ls-list.has-end .ls-row:has(.ls-after) .ls-end{grid-column:title/-1;grid-row:3;justify-content:flex-start;margin-top:6px;padding-left:0}
}
@container ls (max-width:640px){
.ls-list.has-end{grid-template-columns:[pick] auto [mark] auto [title] minmax(0,1fr) [end] auto}
.ls-list.has-end .ls-kt{display:flex;align-items:center;gap:6px;grid-column:mark/-1;grid-row:1;padding:0 0 2px}
.ls-list.has-end .ls-kt>*{padding:0}
.ls-list.has-end .ls-kt .ls-ty{flex:none}
/* A row that says what it is puts its key and type on a line over its title, its flag and facts under it. */
.ls-list:not(.has-end) .ls-row:has(.ls-ty) .ls-kt{display:flex;align-items:center;gap:6px;grid-column:title;grid-row:1;padding-bottom:2px}
.ls-list:not(.has-end) .ls-row:has(.ls-ty) .ls-kt>*{display:flex;padding:0}
.ls-list:not(.has-end) .ls-row:has(.ls-ty) .ls-kt .ls-ty{flex:none}
.ls-list:not(.has-end) .ls-row:has(.ls-ty) .ls-kp{display:none}
.ls-list:not(.has-end) .ls-row:has(.ls-ty) .ls-title{grid-row:2}
.ls-list:not(.has-end) .ls-row:has(.ls-ty) .ls-props{grid-row:3}
.ls-list.has-end :is(.ls-pick,.ls-mark,.ls-title,.ls-end){grid-row:2}
.ls-list.has-end .ls-props{grid-row:3;grid-column:title/-1}
.ls-list.has-end .ls-frees{display:none}
.ls-list.has-end .ls-row:has(.ls-next>:is(a.btn,.ls-after)) .ls-end{grid-column:title/-1;grid-row:3;justify-content:flex-start;margin-top:6px;padding-left:0}
.ls-list.has-end .ls-row:has(.ls-next>:is(a.btn,.ls-after)) .ls-props{grid-row:4}
.ls-fold{min-height:44px}
.ls-start{min-height:44px;padding:0 14px}
}
.ls-fold{all:unset;box-sizing:border-box;display:flex;align-items:center;flex-wrap:wrap;gap:4px 10px;width:100%;min-height:24px;cursor:pointer;border-radius:var(--r-xs)}
.ls-fold:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.ls-shut{margin-left:auto}
.ls-next{position:relative;display:inline-flex;align-items:center;gap:10px}
.ls-frees{color:var(--muted);font-size:var(--fs-s)}
.ls-after{display:inline-flex;align-items:center;min-height:24px;padding:0 9px;border:1px solid var(--warn-line);border-radius:var(--r-pill);color:var(--warn-ink);font-size:var(--fs-xs);white-space:pre}
.ls-after a{display:inline-flex;align-items:center;min-height:24px;color:inherit;text-decoration:none}
.ls-after a:hover{text-decoration:underline;text-underline-offset:2px}
/* A start with something to know first opens under its row, the row's whole width (start-ask.tsx). */
.ls-row:has(.pr-ask) :is(.ls-end,.ls-next){display:contents}
.ls-row:has(.pr-ask) .ls-frees{display:none}
.ls-next:has(.pr-ask)>.ls-start{grid-column:end;grid-row:1;justify-self:end}
.ls-next>.pr-ask{grid-column:title/-1;grid-row:5;padding:8px 0 5px}
@container ls (max-width:640px){.ls-next:has(.pr-ask)>.ls-start{grid-row:2}.pr-ask .btn{min-height:44px}}
.wk-say{margin:0;color:var(--ink2)}
.ls-more{grid-column:1/-1;display:block;padding:9px 14px;border-top:1px solid var(--line);color:var(--muted);font-size:var(--fs-s);text-align:center;text-decoration:none}
.ls-more:hover{background:var(--hover);color:var(--ink)}
.ls-cap{width:100%;border:0;border-top:1px solid var(--line);background:none;font:inherit;font-size:var(--fs-s);text-align:left;cursor:pointer}
.ls-add{grid-column:1/-1;justify-self:start;display:flex;align-items:center;gap:6px;margin:4px 8px 8px;color:var(--muted)}
.peek-b .nw-acts{counter-reset:mv}
.peek-b .nw-acts>button:not([disabled]){counter-increment:mv}
.peek-b .nw-acts>button:not([disabled]):nth-of-type(-n+9)::after{content:counter(mv);margin-left:6px;padding:0 4px;border:1px solid currentColor;border-radius:var(--r-xs);font:var(--fs-xs)/16px var(--mono);color:inherit;opacity:.75}
@media (hover:none){.peek-b .nw-acts>button::after{display:none}}
/* A name in a sentence gains a 24px target without moving the words around it. */
@media (pointer:coarse),(max-width:640px){.ls-say-d a,.who-a{display:inline-block;min-height:24px;line-height:24px;padding:0 3px;margin:0 -3px}}
.ls-earlier{display:block;margin-top:10px;padding:10px 14px;border:1px dashed var(--line2);border-radius:var(--r-l);color:var(--accent-ink);font-size:var(--fs-s);text-align:center;text-decoration:none}
.ls-earlier:hover{background:var(--hover)}
.ls-empty{margin:0;padding:12px 14px;color:var(--muted);font-size:var(--fs-s)}
.cell{display:inline-flex;align-items:center;gap:5px;color:var(--muted);font-size:var(--fs-s);white-space:nowrap}
.cell.size{font:var(--fs-xs) var(--mono);border:1px solid var(--line2);border-radius:var(--r-xs);padding:0 5px;height:20px}
.cell.warn{color:var(--warn-ink)}
.cell.bad{color:var(--bad-ink)}
.cell.tag{border:1px solid var(--line);border-radius:var(--r-pill);padding:0 8px;height:22px}
.cell.late{color:var(--bad-ink);font-weight:var(--w-medium)}
.cell.ask{color:var(--accent-ink);font-weight:var(--w-medium)}
.cell.bad.tag{background:var(--bad-bg);border-color:var(--bad-line)}
.cell.warn.tag{background:var(--warn-bg);border-color:var(--warn-line)}
.work-cell{min-width:0;max-width:320px;gap:6px}
.work-cell .work-t{overflow:hidden;text-overflow:ellipsis}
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
/* A row's box always shows, as a list of things to act on; a card's waits for the pointer, so the card stays a picture. */
.bd-card .wb-pick{opacity:0}
.bd-card:hover .wb-pick,.bd-card:focus-within .wb-pick,.wb-pick:checked,.picking .wb-pick{opacity:1}
@media (hover:none){.bd-card .wb-pick{opacity:1}}
/* A phone acts on one row at a time, from its peek: a box too small to tap only crowds the title. */
@container main (max-width:640px){.bd-card .wb-pick,.tb-key .wb-pick,.ls-list.has-end :is(.ls-pick,.ls-gt>.wb-pick){display:none}.ls-pick .wb-pick,.ls-gt>.wb-pick{width:18px;height:18px}.tr-tog{width:24px;height:24px}.ls a.key{min-width:24px}}
.run-line{display:inline-flex;flex-wrap:wrap;gap:2px 10px}
.live-line::before{content:"";display:inline-block;width:6px;height:6px;border-radius:var(--r-pill);background:var(--path-emerald);margin-right:6px;vertical-align:middle}
.bd-l1 .ring{width:14px;height:14px}
.bd-l3{display:flex;flex-wrap:wrap;gap:6px;align-items:center;color:var(--muted);font-size:var(--fs-xs)}
.bd-l3 .sp{flex:1}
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
.ls.compact .ls-sub:not(.keep){display:none}
.disp{min-width:0}
.pop .pr{display:flex;align-items:center;gap:10px;padding:7px 14px}
.pop .pr>span:first-child{color:var(--muted);min-width:92px}
.pop .pr>.select,.pop .pr>.seg{margin-left:auto}
.pop hr{border:0;border-top:1px solid var(--line);margin:6px 0}
.pop .props{display:flex;flex-wrap:wrap;gap:5px;padding:4px 14px 8px}
.pop .props .chip{height:26px}
.pop .pf{display:flex;gap:8px;padding:8px 14px 6px;justify-content:space-between;flex-wrap:wrap}
.pop .pnote{margin:0;padding:0 14px 8px;color:var(--muted);font-size:var(--fs-xs);line-height:1.45}
@media (max-width:640px){
.ls-row{padding:12px}
.bd-tabs{display:flex;gap:2px;margin-bottom:10px;overflow-x:auto;scrollbar-width:none}
.bd-tabs [role=tab]{flex:1 0 auto;min-width:72px;display:flex;flex-direction:column;align-items:center;gap:2px;min-height:52px;padding:6px 10px;border:0;border-radius:var(--r-m);background:none;color:var(--muted);font:var(--w-medium) var(--fs-s) var(--font);cursor:pointer}
.bd-tabs [role=tab] .n{font:600 var(--fs-l) var(--font);color:var(--ink2)}
.bd-tabs .lb{text-align:center;white-space:nowrap;line-height:1.2}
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
