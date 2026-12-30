/**
 * The look of the tabs beside Today and of a dashboard (VAN-5058): the tab
 * row under the page's top, then the board, a grid of twelve columns where
 * each widget is as wide as its size or its width spans (VAN-5072); six
 * columns under 1100 pixels and one on a phone. A section starts a board of
 * its own under its heading, so packing never pulls a widget across it. A
 * board that holds a widget that leads draws in two columns instead: the
 * lead and each widget as wide as the board in the main one, the rest as
 * plain sections in a column beside it, as Today's asks sit beside its
 * instruments; one column on a phone. While its owner edits it, each widget wears a dashed
 * outline and a bar with its grip, its sizes, its arrows, and Remove. The
 * widgets that point at one thing (an item, a program, an Orrery query)
 * look like Today's instruments: a raised card, the thing's name in the
 * display serif, and one line of state.
 */
export const DASHBOARD_CSS = `
.hb-tabs{display:flex;align-items:center;gap:8px;min-width:0;padding-bottom:10px;border-bottom:1px solid var(--line)}
.hb-tabs>.vtabs-at{flex:1 1 auto;min-width:0}
.hb-act{display:flex;align-items:center;gap:8px;width:100%;min-height:32px;padding:6px 10px;border:0;border-radius:var(--r-s);background:none;color:var(--ink2);font:400 var(--fs-s) var(--font);text-align:left;white-space:nowrap;cursor:pointer}
.hb-act:hover:not(:disabled),.hb-act:focus-visible{background:var(--hover);color:var(--ink)}
.hb-act>svg{flex:none;color:var(--muted)}
.hb-make{display:flex;gap:6px;padding:4px}
.hb-make .field{flex:1;min-width:0}
.pacts>.hb-tabs{padding:0;border:0}
.hb-new{position:relative;flex:none}
.hb-new>summary{list-style:none}
.hb-new>summary::-webkit-details-marker{display:none}
.hb-menu{position:absolute;right:0;top:calc(100% + 6px);z-index:30;display:flex;flex-direction:column;gap:12px;width:min(340px,calc(100vw - 32px));padding:12px;border-radius:var(--r-l);background:var(--raise);box-shadow:var(--shadow3)}
.hb-menu form{display:flex;flex-direction:column;align-items:stretch;gap:10px}
.hb-menu form>.btn{align-self:flex-end}
.hb-menu label,.pin-new label{display:flex;flex-direction:column;gap:4px;flex:1;min-width:0;font-size:var(--fs-s);color:var(--muted)}
@media (max-width:600px){.db-share>.hb-menu{right:auto;left:0}}
.hb-hid{display:flex;flex-direction:column;align-items:flex-start;gap:6px;padding-top:10px;border-top:1px solid var(--line)}
.hb-hid p{margin:0;font-size:var(--fs-xs);color:var(--muted)}
.db-page{display:flex;flex-direction:column;gap:18px;width:100%;padding:6px 0 48px}
.db-head{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px}
.db-name{flex:1 1 260px;min-width:0}
.db-name .field{width:100%;max-width:none}
.db-grid{--db-gap:16px;--db-unit:4px;display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:var(--db-gap);align-items:start}
/* Packed (board-pack.ts): thin rows, each cell as tall as its widget, so nothing is stretched and no hole sits under a short one. */
.db-grid.packed{grid-auto-rows:var(--db-unit);grid-auto-flow:row dense;row-gap:0}
.db-cell{min-width:0}
.db-cols{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:20px 40px;align-items:start}
.db-main,.db-side{display:flex;flex-direction:column;min-width:0}
.db-main{gap:20px}
.db-foot{grid-column:1/-1;display:flex;flex-direction:column;gap:20px;min-width:0;padding-top:20px;border-top:1px solid var(--line)}
.db-cols .wg-ins{padding:0;border-radius:0;background:none;box-shadow:none}
.db-page:not(.editing) .db-main .wg-sp>.wg-h{display:none}
.db-side .db-in>.wg{padding:14px 0;border-top:1px solid var(--line)}
.db-side>.db-cell:first-child .db-in>.wg{border-top:0;padding-top:4px}
.db-side .db-in:empty,.db-side .db-cell:has(>.db-in:empty){display:none}
.db-side .wg-name>svg{display:none}
.db-side .wg-more{color:var(--accent-ink)}
@container main (min-width:1360px){.db-cols{grid-template-columns:minmax(0,1fr) 400px}}
@container main (max-width:899px){.db-cols{grid-template-columns:minmax(0,1fr) 300px;column-gap:28px}}
.db-in{position:relative;display:flex;flex-direction:column;min-width:0}
/* A long name wraps under itself; its link stays on the header line. */
.db-cell .wg-h{flex-wrap:nowrap}
.db-cell .wg-name{min-width:0;line-height:1.3}
.db-cell.s3{grid-column:span 3}.db-cell.s4{grid-column:span 4}.db-cell.s6{grid-column:span 6}.db-cell.s8{grid-column:span 8}.db-cell.s9{grid-column:span 9}.db-cell.s12{grid-column:span 12}
/* Customizing it: each widget is outlined and dragged whole; its controls are a row under its title, as on Today, and its corner sizes it. */
.db-page.editing .db-cell{cursor:grab}
.db-page.editing .db-in>.wg{outline:1px dashed var(--accent);outline-offset:-1px}
.db-page.editing .wg-more,.db-page.editing .wg-x{display:none}
.db-page.editing .db-cell .wg-h{flex-wrap:wrap}
.db-page.editing .wg-ed{flex-basis:100%;justify-content:flex-start;margin-top:2px}
.db-page.editing .db-in>.wg-ins{padding-bottom:28px}
.db-page.dropping .db-in>.wg{outline-style:solid}
.wg-mv{display:inline-flex;gap:2px;margin-left:auto}
.wg-mv .btn{min-width:28px;justify-content:center;padding:0 6px}
.db-corner{position:absolute;right:4px;bottom:4px;z-index:2;width:14px;height:14px;border-right:2px solid var(--accent);border-bottom:2px solid var(--accent);border-radius:0 0 var(--r-xs) 0;cursor:ew-resize;touch-action:none}
.db-empty{display:flex;flex-direction:column;align-items:center;gap:12px;padding:56px 24px;border:1px dashed var(--line2);border-radius:var(--r-l);text-align:center;color:var(--muted)}
.db-empty p{max-width:44ch;margin:0;font-size:var(--fs-m);line-height:1.5}
.wgal{padding:14px 16px 16px;border-radius:var(--r-l);background:var(--raise);box-shadow:inset 0 0 0 1px var(--line)}
.wgal-h{display:flex;align-items:center;justify-content:space-between;gap:8px}
.wgal-h h2{margin:0;font:400 var(--fs-xl)/1.2 var(--display);color:var(--ink)}
.wgal-g{margin:14px 0 8px;font:var(--w-medium) var(--fs-xs)/1 var(--font);letter-spacing:var(--caps-track);text-transform:uppercase;color:var(--muted)}
.wgal-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px;margin:0;padding:0;list-style:none}
.wgal-card>button{display:flex;flex-direction:column;align-items:flex-start;gap:4px;width:100%;height:100%;padding:10px 12px;border:0;border-radius:var(--r-m);background:var(--sunken);box-shadow:inset 0 0 0 1px var(--line);color:var(--ink);font:inherit;text-align:left;cursor:pointer}
.wgal-card>button:hover:not(:disabled){box-shadow:inset 0 0 0 1px var(--accent)}
.wgal-card>button:disabled{cursor:default}
.wgal-card>button:disabled .wgal-name{color:var(--muted)}
.wgal-card.open{display:flex;flex-direction:column;gap:8px;grid-column:1/-1;padding:10px 12px;border-radius:var(--r-m);background:var(--sunken);box-shadow:inset 0 0 0 1px var(--accent)}
.wgal-name{display:inline-flex;align-items:center;gap:7px;font-size:var(--fs-m);font-weight:var(--w-medium)}
.wgal-name>svg{color:var(--muted)}
.wgal-on{margin-left:auto;padding:1px 8px;border-radius:var(--r-pill);background:var(--accent-soft);font:var(--w-medium) var(--fs-xs)/1.5 var(--font);color:var(--accent-ink)}
.wgal-shows{font-size:var(--fs-s);line-height:1.4;color:var(--muted)}
.wgal-which{display:flex;flex-wrap:wrap;align-items:flex-end;gap:8px 12px}
.wgal-which label{display:flex;flex:1 1 220px;flex-direction:column;gap:4px;min-width:0;font-size:var(--fs-s);color:var(--muted)}
.wgal-which .field{max-width:none}
.wgal-acts{display:inline-flex;gap:6px}
.wgal-wait{color:var(--faint)}
.wg-pt{display:block;min-height:24px;margin:6px 0 0;font:400 var(--fs-xl)/1.25 var(--display);color:var(--ink);text-decoration:none;overflow-wrap:anywhere;text-wrap:pretty}
.wg-pt:hover{text-decoration:underline;text-underline-offset:3px}
.wg-pst{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 12px;margin:8px 0 0;font-size:var(--fs-s);line-height:1.4;color:var(--ink2)}
.wg-cls{display:inline-flex;align-items:center;gap:6px;font-weight:var(--w-medium);color:var(--ink)}
.wg-cls::before{content:"";width:8px;height:8px;border-radius:50%;background:var(--k)}
.wg-cls.c-not-started{--k:var(--line2)}.wg-cls.c-in-progress{--k:var(--warn-ink)}.wg-cls.c-done{--k:var(--ok-ink)}.wg-cls.c-parked{--k:var(--faint)}
.wg-pbar{position:relative;height:6px;margin-top:12px;border-radius:var(--r-pill);background:color-mix(in srgb,var(--ink) 14%,transparent)}
.wg-pbar i{position:absolute;inset:0 auto 0 0;border-radius:var(--r-pill);background:var(--ok-ink)}
.wg-pbar.behind i{background:var(--run-wait)}
.wg-pbar b{position:absolute;top:-3px;bottom:-3px;width:2px;margin-left:-1px;background:var(--ink2)}
.wg-crh{margin:8px 0 4px;font-size:var(--fs-xs);color:var(--muted)}
.wg-crit{margin:0;padding:0;list-style:none}
.wg-crit li{display:grid;grid-template-columns:14px minmax(0,1fr);gap:8px;padding:5px 0;font-size:var(--fs-s);line-height:1.45;color:var(--ink2);overflow-wrap:anywhere}
.wg-crit li>svg{margin-top:3px;color:var(--faint)}
.wg-crit li.met{color:var(--muted)}
.wg-crit li.met>svg{color:var(--ok-ink)}
.wg-miss{display:flex;align-items:flex-start;gap:8px;margin:8px 0 0;font-size:var(--fs-s);line-height:1.45;color:var(--muted);overflow-wrap:anywhere}
.wg-miss>svg{flex:none;margin-top:2px;color:var(--warn-ink)}
.pin-dlg{width:min(420px,calc(100vw - 32px));padding:0;border:0;background:none}
.mv-dlg{width:min(480px,calc(100vw - 32px))}
.mv-what{margin:0;font-size:var(--fs-s);color:var(--ink2);overflow-wrap:anywhere}
.pin-dlg::backdrop{background:var(--scrim)}
.pin-sheet{display:flex;flex-direction:column;gap:10px;padding:14px 16px 16px;border-radius:var(--r-xl);background:var(--raise);box-shadow:var(--shadow3)}
.pin-sheet>header{display:flex;align-items:center;justify-content:space-between;gap:8px}
.pin-sheet h2{margin:0;font:400 var(--fs-xl)/1.2 var(--display);color:var(--ink)}
.pin-ch{display:flex;flex-direction:column;gap:2px;min-width:240px}
.pin-ch>button{display:flex;align-items:center;gap:8px;min-height:34px;padding:0 10px;border:0;border-radius:var(--r-s);background:none;color:var(--ink);font:inherit;font-size:var(--fs-m);text-align:left;cursor:pointer}
.pin-ch>button:hover:not(:disabled){background:var(--hover)}
.pin-ch>button:disabled{cursor:default;color:var(--muted)}
.pin-ch>button>svg{flex:none;color:var(--muted)}
.pin-new{display:flex;align-items:flex-end;gap:8px;margin-top:6px;padding:10px 8px 4px;border-top:1px solid var(--line)}
.pin-wait{margin:6px 10px;font-size:var(--fs-s);color:var(--faint)}
/* Orrery actions (VAN-5058 point 8): one pinned, or the list a person may run, each with Run; its form in a dialog. */
.wg-action,.wg-actions{display:flex;flex-direction:column}
.oa-what{margin:6px 0 0;font-size:var(--fs-s);line-height:1.45;color:var(--muted);text-wrap:pretty;overflow-wrap:anywhere}
.oa-foot{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-top:auto;padding-top:12px}
.oa-foot>.btn{margin-left:auto}
.oa-last{font-size:var(--fs-s);color:var(--muted)}
.oa-last a{color:inherit;text-underline-offset:3px}
.oa-last.oa-ok a,.oa-ran.oa-ok b{color:var(--ok-ink)}
.oa-last.oa-bad a,.oa-ran.oa-bad b{color:var(--bad-ink)}
.oa-last.oa-wait a,.oa-ran.oa-wait b{color:var(--warn-ink)}
.oa-list{list-style:none;margin:8px 0 0;padding:0;display:flex;flex-direction:column}
.oa-row{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;padding:8px 0;border-top:1px solid var(--line)}
.oa-row:first-child{border-top:0}
.oa-sec{margin:14px 0 0;font:var(--w-medium) var(--fs-xs) var(--font);letter-spacing:var(--caps-track);text-transform:uppercase;color:var(--muted)}
/* Large: the sections flow in columns, each kept whole, so Run stays beside its name however wide the widget is. */
.wg-actions.wg-l .oa-blocks{columns:280px;column-gap:32px}
.oa-block{break-inside:avoid}
/* In columns a section's top margin survives only in the first column; the blocks space themselves from below so every column's heading lines up. */
.oa-blocks>.oa-block{padding-bottom:14px}
.oa-blocks>.oa-block>.oa-sec{margin-top:0}
.oa-blocks>.oa-block:last-child{padding-bottom:0}
.oa-t{display:flex;flex-direction:column;gap:2px;flex:1 1 180px;min-width:0}
.oa-name{font-size:var(--fs-m);color:var(--ink);overflow-wrap:anywhere}
.oa-dlg{width:min(520px,calc(100vw - 32px))}
.oa-form{flex-direction:column;align-items:stretch}
.oa-form .ap-in{flex:none;min-width:0}
.oa-acts{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:8px}
.oa-note{margin-right:auto;font-size:var(--fs-s);color:var(--muted)}
.oa-out,.oa-check{display:flex;flex-direction:column;align-items:flex-start;gap:10px}
.oa-out p,.oa-check p{margin:0;font-size:var(--fs-s);color:var(--muted)}
.oa-check dl{display:grid;grid-template-columns:max-content 1fr;gap:6px 14px;margin:0;font-size:var(--fs-s)}
.oa-check dl>div{display:contents}
.oa-check dt{color:var(--muted)}
.oa-check dd{margin:0;color:var(--ink);overflow-wrap:anywhere}
.oa-check .oa-acts{align-self:stretch}
.oa-ran{display:flex;flex-direction:column;align-items:flex-start;gap:6px;font-size:var(--fs-s);color:var(--ink)}
.oa-ran>.oa-acts{align-self:stretch;margin-top:6px}
.db-del{margin-right:8px}
.oa-ran a{display:inline-flex;align-items:center;gap:4px;min-height:24px;color:var(--accent-ink)}
.pin>.menu{width:300px}
.at-change{margin:6px 0 0;font-size:var(--fs-s);color:var(--ok-ink)}
.at-change.down{color:var(--warn-ink)}
.rp-of{margin:10px 0 0;font-size:var(--fs-s);color:var(--muted)}
.rp-of a,.rp-name a,.rp-side a{color:var(--accent-ink);text-underline-offset:3px}
.rp-row{font-size:var(--fs-s);color:var(--muted)}
.rp-name{font-size:var(--fs-m);color:var(--ink)}
.rp-said{flex:1 1 100%;color:var(--ink);overflow-wrap:anywhere;text-wrap:pretty}
.rp-wrap{overflow-x:auto;margin-top:8px}
.rp-side{width:100%;border-collapse:collapse;font-size:var(--fs-m)}
.rp-side th,.rp-side td{padding:8px 12px 8px 0;border-top:1px solid var(--line);text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.rp-side thead th,.rp-side thead td{border-top:0;font:var(--w-medium) var(--fs-xs) var(--font);letter-spacing:var(--caps-track);text-transform:uppercase}
.rp-side th[scope=row]{text-align:left;font-weight:400;color:var(--muted);white-space:normal}
.rp-side td:last-child{color:var(--ink);font-weight:var(--w-medium)}
@container main (max-width:1099px){
.db-grid{grid-template-columns:repeat(6,minmax(0,1fr))}
.db-cell.s3,.db-cell.s4{grid-column:span 3}
.db-cell.s6,.db-cell.s8,.db-cell.s9,.db-cell.s12{grid-column:span 6}
}
@container main (max-width:639px){
.db-grid,.db-cols{grid-template-columns:minmax(0,1fr)}
.db-side{margin-top:24px;padding-top:12px;border-top:1px solid var(--line)}
.db-cell.s3,.db-cell.s4,.db-cell.s6,.db-cell.s8,.db-cell.s9,.db-cell.s12{grid-column:auto}
.db-page .pacts .btn{min-height:40px}
@media (max-width:640px){.db-page .pacts{flex-wrap:wrap;overflow-x:visible;white-space:normal}.db-page .pacts::after{content:none}}
.wg-mv .btn{min-height:44px;min-width:44px}
.wgal-h .btn.sm,.pin-sheet>header .btn.sm{min-width:44px}
.pin-new .btn,.pin-new .field{height:44px}
.pin-ch>button{min-height:44px}
.wg-pt{display:flex;align-items:center;min-height:44px}
.oa-ran a{min-height:44px}
/* One column: a widget is the page's width, so its corner has nothing to size. */
.db-corner{display:none}
}
`;
