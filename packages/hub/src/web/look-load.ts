/**
 * The Health room's look (VAN-3107, VAN-5048): the verdict, a box for every
 * check, Needs a look, the hours and the blocks of where the time goes,
 * each family's table of checks in its fold, and the hub's own parts
 * (`hl-`). The room has three forms by its own width: wide, a middle form
 * that drops the columns that do not fit, and a phone's. A check's color is the health colors of the tokens; an area's
 * is a path color.
 */
export const LOAD_CSS = `
.ld-room{min-width:0;container:ld-room/inline-size}
.ld-verdict{display:flex;align-items:baseline;gap:14px;flex-wrap:wrap;margin:0 0 12px}
.ld-big{font:400 40px/1 var(--display)}
.ld-big b{color:var(--health-ok);font-weight:400}
.ld-pill{font-size:12.5px;border-radius:var(--r-pill);padding:3px 10px;border:1px solid}
.ld-pill.bad{color:var(--bad-ink);background:var(--bad-bg);border-color:var(--bad-line)}
.ld-pill.warn{color:var(--warn-ink);background:var(--warn-bg);border-color:var(--warn-line)}
.ld-pill.few{color:var(--muted);border-color:var(--line2);border-style:dashed}
.ld-how{background:none;border:0;padding:0;cursor:pointer;color:var(--muted);font:12.5px var(--font);text-decoration:underline;text-decoration-color:var(--line2);text-underline-offset:3px}
.ld-judged{flex-basis:100%;margin:0;color:var(--ink2);font-size:12.5px;line-height:1.5;max-width:860px}
.ld-sea{background:var(--panel);border:1px solid var(--line);border-radius:var(--r-l);padding:14px 16px;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px 28px}
.ld-g{display:grid;grid-template-columns:150px minmax(0,1fr);gap:10px;align-items:start}
.ld-gl{display:flex;flex-wrap:wrap;gap:2px 6px;align-items:baseline;font-size:12.5px;color:var(--ink2);text-decoration:none}
.ld-gl small{color:var(--faint)}
.ld-gl b{flex-basis:100%;font-weight:var(--w-medium);font-size:11.5px}
.ld-gl b.bad{color:var(--health-off)}
.ld-gl b.warn{color:var(--health-risk)}
.ld-gl b.few{color:var(--faint)}
.ld-gc{display:flex;flex-wrap:wrap;gap:3px}
.ld-chip{display:inline-flex;gap:5px;align-items:center;font-size:var(--fs-s);color:var(--ink2);margin-right:10px;text-decoration:none}
.ld-c{width:12px;height:12px;border-radius:var(--r-2xs);background:var(--ok-bg);border:1px solid var(--ok-line);position:relative;display:block;flex:none}
.ld-c::after{content:"";position:absolute;left:3.4px;top:1.2px;width:3px;height:6px;border:solid var(--health-ok);border-width:0 1.6px 1.6px 0;transform:rotate(42deg)}
.ld-c.few{background:none;border:1px dashed var(--faint)}
.ld-c.few::after{left:2.5px;top:4.2px;width:5px;height:0;border-width:0 0 1.6px;border-color:var(--faint);transform:none}
.ld-c.warn{background:var(--health-risk);border-color:var(--health-risk)}
.ld-c.warn::after{left:4.3px;top:1.6px;width:1.6px;height:5px;border:0;background:var(--warn-bg);transform:none;box-shadow:0 6.4px 0 -0.1px var(--warn-bg)}
.ld-c.bad{background:var(--health-off);border-color:var(--health-off)}
.ld-c.bad::after{left:4.2px;top:.4px;width:1.6px;height:9px;border:0;background:var(--bad-bg);transform:rotate(45deg)}
.ld-c.bad::before{content:"";position:absolute;left:4.2px;top:.4px;width:1.6px;height:9px;background:var(--bad-bg);transform:rotate(-45deg)}
.ld-stats{display:flex;flex-wrap:wrap;gap:4px 18px;color:var(--muted);font-size:12.5px;margin:10px 2px 0}
.ld-stats b{color:var(--ink);font-weight:var(--w-strong);margin-right:4px;font-variant-numeric:tabular-nums}
.ld-h{font:var(--w-medium) 15px/1.2 var(--font);margin:30px 0 4px;display:flex;gap:8px;align-items:baseline}
.ld-h small{color:var(--faint);font-weight:400;font-size:12.5px}
.ld-say{color:var(--muted);font-size:12.5px;margin:0 0 10px}
.ld-mono{font-family:var(--mono);font-weight:500;font-size:12.5px;overflow-wrap:anywhere}
.ld-m{width:18px;height:18px;border-radius:var(--r-xs);display:inline-grid;place-items:center;font:700 11px/1 var(--font);flex:none}
.ld-m.ok{background:var(--ok-bg);color:var(--health-ok);border:1px solid var(--ok-line)}
.ld-m.few{border:1.5px dashed var(--faint);color:var(--faint)}
.ld-m.warn{background:var(--health-risk);color:var(--warn-bg)}
.ld-m.bad{background:var(--health-off);color:var(--bad-bg)}
.ld-room summary{list-style:none;cursor:pointer}
.ld-room summary::-webkit-details-marker{display:none}
.ld-lks{background:var(--panel);border:1px solid var(--line);border-radius:var(--r-l);overflow:hidden}
.ld-lk{border-top:1px solid var(--line)}
.ld-lk:first-child{border-top:0}
.ld-lkr{display:grid;grid-template-columns:18px minmax(0,1.5fr) minmax(0,1.3fr) 190px minmax(0,2fr);gap:14px;align-items:center;padding:10px 14px}
.ld-lkr small{display:block;color:var(--faint);font-size:11.5px}
.ld-lv b{font-size:15px;font-weight:var(--w-strong);font-variant-numeric:tabular-nums}
.ld-lk.bad .ld-lv b{color:var(--health-off)}
.ld-lk.warn .ld-lv b{color:var(--health-risk)}
.ld-ls{display:flex;gap:8px;align-items:center}
.ld-lw{color:var(--ink2);font-size:12.5px}
.ld-none{padding:12px 14px;margin:0;color:var(--muted);font-size:12.5px}
.ld-sp{display:block;flex:none}
.ld-sp polyline{fill:none;stroke:var(--health-ok);stroke-width:1.6;stroke-linejoin:round;stroke-linecap:round}
.ld-sp.warn polyline{stroke:var(--health-risk)}
.ld-sp.few polyline{stroke:var(--faint)}
.ld-sp.bad polyline{stroke:var(--health-off)}
.ld-open{padding:2px 14px 12px 46px;display:flex;flex-direction:column;gap:10px;font-size:12.5px;line-height:1.5;color:var(--ink2)}
.ld-open dl{display:grid;grid-template-columns:130px minmax(0,1fr);gap:6px 14px;margin:0}
.ld-open dt{color:var(--muted)}
.ld-open dd{margin:0}
.ld-open ul{margin:0;padding-left:18px}
.ld-open a{color:var(--muted);text-underline-offset:3px}
.ld-time{background:var(--panel);border:1px solid var(--line);border-radius:var(--r-l);padding:14px 16px}
.ld-tb{display:flex;gap:12px;align-items:center;margin-bottom:12px;flex-wrap:wrap}
.ld-tb .sp{flex:1}
.ld-tb small{color:var(--faint);font-size:var(--fs-s)}
.ld-hours{display:flex;align-items:flex-end;gap:3px;height:46px;margin-bottom:4px}
.ld-hours.many{gap:1px}
.ld-hours a{flex:1;min-width:0;min-height:2px;display:flex;flex-direction:column;border-radius:var(--r-2xs) var(--r-2xs) 0 0;overflow:hidden;opacity:.45;background:var(--line)}
.ld-hours a:hover{opacity:.8}
.ld-hours a.sel{opacity:1;outline:2px solid var(--ink);outline-offset:1px}
.ld-hours i{display:block}
.ld-ends{display:flex;justify-content:space-between;color:var(--faint);font-size:var(--fs-xs);margin-bottom:12px}
.ld-fr{display:flex;gap:2px;margin-bottom:2px}
.ld-f{flex-basis:0;min-width:0;height:30px;padding:0;border:0;border-radius:var(--r-xs);display:flex;align-items:center;gap:6px;overflow:hidden;white-space:nowrap;font:11.5px var(--font);color:var(--bg);text-align:left}
.ld-f b{font-weight:var(--w-strong);overflow:hidden;text-overflow:ellipsis;margin-left:6px}
.ld-f small{opacity:.75;flex:none;font-size:10px;margin-right:6px}
.ld-f.l2{height:26px;filter:brightness(.86);cursor:pointer}
.ld-f.l3{height:24px;filter:brightness(.72);font-family:var(--mono);font-size:10.5px}
.ld-f.rest{cursor:default}
.ld-f.none{background:transparent}
.ld-f.sel{outline:2px solid var(--ink);outline-offset:-2px;filter:none}
.ld-a-people{background:var(--path-blue)}
.ld-a-agents{background:var(--path-violet)}
.ld-a-in{background:var(--path-emerald)}
.ld-a-jobs{background:var(--path-amber)}
.ld-a-loops{background:var(--path-orange)}
.ld-a-none{background:var(--path-slate)}
.ld-det{margin-top:14px;border-top:1px solid var(--line);padding-top:12px;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);gap:24px}
.ld-det h3{margin:0 0 8px;font:var(--w-medium) var(--fs-m)/1.2 var(--font);display:flex;gap:8px;align-items:center}
.ld-kv{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.ld-kv b{display:block;font-size:17px;font-weight:var(--w-strong);font-variant-numeric:tabular-nums}
.ld-kv small{color:var(--faint);font-size:11.5px}
.ld-kv .over b{color:var(--health-off)}
.ld-stm{font-size:var(--fs-s);font-variant-numeric:tabular-nums}
.ld-stm>div{display:grid;grid-template-columns:minmax(0,1fr) 70px 70px 60px;gap:10px;padding:5px 0;border-top:1px solid var(--line);color:var(--ink2)}
.ld-stm>div:first-child{border:0;color:var(--faint);font-size:var(--fs-xs)}
.ld-stm code{font-family:var(--mono);font-size:11.5px;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ld-fls{display:none}
.ld-fl{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr) 36px;gap:8px;align-items:center;width:100%;padding:5px 0;border:0;background:none;color:inherit;font:var(--fs-s) var(--font);text-align:left;cursor:pointer}
.ld-fl i{height:10px;border-radius:var(--r-2xs);display:block}
.ld-fl b{text-align:right;font-weight:var(--w-medium)}
.ld-fl span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ld-fl.sel span{font-weight:var(--w-strong)}
.ld-folds{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px}
.ld-fold{background:var(--panel);border:1px solid var(--line);border-radius:var(--r-ml);min-width:0}
.ld-fold[open]{grid-column:1/-1;border-radius:var(--r-l);overflow:hidden}
.ld-fh{padding:9px 12px;display:flex;gap:9px;align-items:center;min-width:0}
.ld-fh b{font-weight:var(--w-medium)}
.ld-fh small{color:var(--faint)}
.ld-fh em{margin-left:auto;font-style:normal;color:var(--muted);font-size:12.5px;text-align:right}
.ld-fold[open]>summary .ld-fh{padding:9px 14px;gap:8px;color:var(--muted);font-size:12.5px}
.ld-fold[open]>summary .ld-fh b{font-weight:700}
.ld-fold[open]>summary .ld-fh em{color:inherit}
.ld-th,.ld-tr{display:grid;grid-template-columns:18px minmax(0,1.9fr) repeat(3,128px) 100px 56px minmax(0,1fr);gap:18px;align-items:center;padding:10px 14px}
.ld-fold[data-c="2"] :is(.ld-th,.ld-tr){grid-template-columns:18px minmax(0,1.9fr) repeat(2,128px) 100px 56px minmax(0,1fr)}
.ld-fold[data-c="1"] :is(.ld-th,.ld-tr){grid-template-columns:18px minmax(0,1.9fr) 128px 100px 56px minmax(0,1fr)}
.ld-th{color:var(--faint);font-size:var(--fs-xs);border-bottom:1px solid var(--line)}
.ld-row{border-top:1px solid var(--line)}
.ld-th+.ld-row{border-top:0}
.ld-tr{font-size:12.5px;color:var(--ink2);font-variant-numeric:tabular-nums}
.ld-tr>span{min-width:0;overflow-wrap:anywhere}
.ld-nm{min-width:0;color:var(--ink)}
.ld-nm b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ld-nm small{display:block;font-size:11.5px;color:var(--faint)}
.ld-nm small.bad{color:var(--health-off)}
.ld-nm small.warn{color:var(--health-risk)}
.ld-cell{min-width:0}
.ld-cell .of{display:block;color:var(--faint);font-size:var(--fs-xs)}
.ld-v{display:flex;gap:5px;align-items:baseline;white-space:nowrap;margin-bottom:5px}
.ld-v b{color:var(--ink);font-weight:var(--w-strong);font-size:13px}
.ld-v small{color:var(--faint);font-size:var(--fs-xs)}
.ld-v em{margin-left:auto;font-style:normal;font-size:var(--fs-xs)}
.ld-cell.bad :is(.ld-v b,.ld-v em){color:var(--health-off)}
.ld-cell.warn .ld-v b{color:var(--health-risk)}
.ld-cell.few .ld-v b{color:var(--muted)}
.ld-tn small{color:var(--faint);font-size:var(--fs-xs)}
.ld-tn .ld-sp{width:78px;height:20px}
.ld-bar{position:relative;display:block;height:12px;--fill:var(--ok-fill)}
.ld-bar.bad{--fill:var(--health-off)}
.ld-bar.warn{--fill:var(--warn-fill)}
.ld-bar.few,.ld-key .ld-k-few{--fill:repeating-linear-gradient(115deg,var(--faint) 0 2px,var(--line2) 2px 6px)}
.ld-bt{position:absolute;inset:0 0 5px;background:var(--sunken);border-radius:var(--r-2xs);overflow:hidden}
.ld-bt i{position:absolute;inset:0 auto 0 0;background:var(--fill)}
.ld-bx{position:absolute;top:-1px;bottom:4px;right:7px;width:4px;background:var(--panel);transform:skewX(-20deg)}
.ld-bl{position:absolute;left:50%;top:-3px;bottom:2px;border-left:2px solid var(--ink)}
.ld-bl.own{border-left-style:dotted}
.ld-bn{position:absolute;bottom:0;height:3px;min-width:3px;border-radius:var(--r-2xs);background:var(--path-slate)}
.ld-row .ld-open{padding:2px 14px 16px 50px}
.ld-mr1{display:grid;grid-template-columns:150px minmax(120px,1fr) 88px 128px 122px 150px;gap:16px;align-items:center;padding:7px 0;border-top:1px solid var(--line);font-variant-numeric:tabular-nums}
.ld-mr1.h{border:0;color:var(--faint);font-size:var(--fs-xs);padding-bottom:4px}
.ld-mr1>b{font-weight:var(--w-medium);color:var(--ink)}
.ld-mr1 .now{font-weight:var(--w-strong);color:var(--ink)}
.ld-mr1 .says{color:var(--health-ok)}
.ld-mr1.few .says{color:var(--muted)}
.ld-mr1.bad :is(.now,.says){color:var(--health-off);font-weight:var(--w-strong)}
.ld-mr1.warn :is(.now,.says){color:var(--health-risk);font-weight:var(--w-strong)}
.ld-note{margin:0 0 8px;padding:8px 12px;border-left:3px solid var(--line2);background:var(--bg)}
.ld-note.bad{border-color:var(--health-off);background:color-mix(in srgb,var(--bad-bg) 50%,var(--panel))}
.ld-note.warn{border-color:var(--health-risk);background:color-mix(in srgb,var(--warn-bg) 50%,var(--panel))}
.ld-note p{margin:0}
.ld-split{display:flex;height:8px;border-radius:var(--r-2xs);overflow:hidden;background:var(--line)}
.ld-split i{display:block}
.ld-s-db{background:var(--path-blue)}
.ld-s-own{background:var(--faint)}
.ld-s-x{background:var(--path-amber)}
.ld-mr{padding:9px 14px;border-top:1px solid var(--line);color:var(--muted);font-size:12.5px;display:flex;gap:8px;align-items:center}
.ld-key{display:flex;flex-wrap:wrap;gap:5px 18px;color:var(--muted);font-size:11.5px;margin:0;padding:10px 14px;border-top:1px solid var(--line)}
.ld-key i{display:inline-block;width:9px;height:9px;border-radius:var(--r-2xs);margin-right:5px}
.ld-key :is(.ld-k-ok,.ld-k-bad,.ld-k-warn,.ld-k-few){width:18px;height:7px;background:var(--fill)}
.ld-k-ok{--fill:var(--ok-fill)}
.ld-k-bad{--fill:var(--health-off)}
.ld-k-warn{--fill:var(--warn-fill)}
.ld-key .ld-k-n{width:18px;height:3px;background:var(--path-slate);vertical-align:middle}
.ld-key .ld-k-l{width:0;height:12px;border-left:2px solid var(--ink);border-radius:0;vertical-align:-2px}
.ld-key .ld-k-l.own{border-left-style:dotted}
.ld-in{padding:10px 14px 14px;border-top:1px solid var(--line);display:flex;flex-direction:column;gap:10px;min-width:0}
.ld-in>.st-sec{background:none}
.ld-in .st-stats{font-size:12.5px}
.ld-scroll{overflow-x:auto}
.ld-tbl{margin:0}
.ld-tbl .st-tr{font-size:var(--fs-s);font-variant-numeric:tabular-nums;padding:8px 12px}
.ld-tbl .st-who small{color:var(--muted)}
.ld-h3{margin:8px 0 0;font-size:var(--fs-s);font-weight:var(--w-strong);color:var(--ink2)}
.ld-mem{display:grid;grid-template-columns:140px minmax(0,1fr) 180px;gap:12px;align-items:end;font-size:var(--fs-s)}
.ld-mem small{color:var(--muted)}
.ld-spark{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:2px;align-items:end;height:40px;border-bottom:1px solid var(--line)}
.ld-spark i{display:block;background:var(--accent);min-height:1px;border-radius:var(--r-2xs) var(--r-2xs) 0 0}
.ld-bk h3{margin:6px 0 8px;font-size:var(--fs-m);font-weight:var(--w-strong);display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline}
.ld-bk h3 small{color:var(--muted);font-weight:400;font-size:var(--fs-s)}
.ld-bk .st-tbl{margin:0}
.ld-bk .field{width:100%}
.ld-new{background:var(--sunken)}
.hl-rows{list-style:none;margin:0;padding:0 16px 8px}
.hl-rows li{display:grid;grid-template-columns:minmax(120px,200px) minmax(0,1fr) auto;gap:4px 16px;align-items:baseline;padding:10px 0;border-top:1px solid var(--line);font-size:var(--fs-s);overflow-wrap:anywhere}
.hl-rows li.warn>b{color:var(--warn-ink)}
.hl-rows li.bad>b{color:var(--bad-ink)}
.hl-num{color:var(--muted);font-variant-numeric:tabular-nums;text-align:right}
.hl-said{font-family:var(--mono);font-size:var(--fs-xs);color:var(--ink2)}
.hl-pad{padding:0 16px 14px}
@container ld-room (max-width:1000px){
.ld-th,.ld-tr{grid-template-columns:18px minmax(0,1.3fr) repeat(3,108px) 78px;gap:14px}
.ld-fold[data-c="2"] :is(.ld-th,.ld-tr){grid-template-columns:18px minmax(0,1.3fr) repeat(2,108px) 78px}
.ld-fold[data-c="1"] :is(.ld-th,.ld-tr){grid-template-columns:18px minmax(0,1.3fr) 108px 78px}
.ld-n,.ld-pt,.ld-v em{display:none}
.ld-row .ld-open{padding-left:46px}
.ld-mr1{grid-template-columns:104px minmax(70px,1fr) 70px 104px 96px 106px;gap:10px}
}
@container ld-room (max-width:560px){
.ld-th{display:none}
.ld-tr{grid-template-columns:18px minmax(0,1fr)!important;gap:8px 10px}
.ld-tr>.ld-cell{grid-column:2}
.ld-tr>.ld-cell.none,.ld-tr>.ld-tn{display:none}
.ld-cell .of{display:none}
.ld-cell::before{content:attr(data-l);font-size:var(--fs-xs);color:var(--faint)}
.ld-v em{display:inline}
.ld-mr1{grid-template-columns:minmax(0,1fr) auto;gap:4px 10px}
.ld-mr1.h{display:none}
.ld-mr1 .ld-mb{grid-column:1/3;grid-row:2}
.ld-row .ld-open{padding-left:14px}
.ld-mr1 :is(.now,.nrm){text-align:right}
.ld-mr1 .nrm:not(:empty)::before{content:"normal: "}
.ld-mr1 .says{grid-column:1/3}
.ld-fr{display:none}
.ld-fls{display:block}
}
@container ld-room (max-width:700px){
.ld-big{font-size:32px}
.ld-sea{grid-template-columns:minmax(0,1fr);gap:10px}
.ld-g{grid-template-columns:112px minmax(0,1fr)}
.ld-lkr{grid-template-columns:18px minmax(0,1fr) auto;gap:6px 10px}
.ld-lkr .ld-ls,.ld-lkr .ld-lw,.ld-lv small{grid-column:2/4}
.ld-lv{display:contents}
.ld-lv b{grid-column:3;grid-row:1;align-self:start}
.ld-lv b,.ld-lv small{text-align:right}
.ld-open{padding-left:14px}
.ld-open dl,.ld-mem{grid-template-columns:minmax(0,1fr)}
.ld-det{grid-template-columns:minmax(0,1fr);gap:14px}
.ld-kv{grid-template-columns:repeat(2,minmax(0,1fr))}
.ld-folds{grid-template-columns:minmax(0,1fr)}
.ld-fh{flex-wrap:wrap}
.ld-stm>div{grid-template-columns:minmax(0,1fr) 54px 54px}
.ld-stm>div>span:last-child{display:none}
.hl-rows li{grid-template-columns:minmax(0,1fr)}
.hl-num{text-align:left}
}
`;
