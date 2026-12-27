/**
 * Orchestrate as one page that zooms (the app's map.tsx and its
 * orchestrate-* parts, VAN-3180, VAN-0032): the header with the three looks
 * and the loop's stops, the crumb and the goals, one sentence, then the
 * board of level lines, groups, and epic and item lines beside the one
 * tray. The five groups take their colors from the tokens (`--group-*`). The
 * narrow rules come last, so they win.
 */
export const ORCHESTRATE_CSS = `
.oz{display:flex;flex-direction:column;min-width:0}
.oz .dot{display:inline-block;width:8px;height:8px;border-radius:50%;flex:none}
.oz .muted{color:var(--muted)}
.oz .faint{color:var(--faint)}
.oz a{text-decoration:none}
.oz .btn{height:28px;font-size:13px;padding:0 12px}
.oz .btn.danger{border-color:var(--group-waiting);color:var(--group-waiting);background:transparent}
.oz-looks{display:flex;gap:2px}
.oz-looks a{padding:4px 10px;border-radius:var(--r-s);color:var(--muted);font-weight:500}
.oz-looks a[aria-current]{background:var(--raise);color:var(--ink)}
.oz-loop{display:flex;align-items:center;gap:2px;padding:3px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--sunken)}
.oz-loop a{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 8px;border-radius:var(--r-s);color:var(--ink2);font-size:13px;white-space:nowrap}
.oz-loop a b{color:var(--group-you);font-weight:700;font-size:12px}
.oz-loop a[aria-current]{background:var(--accent-soft);color:var(--ink);box-shadow:inset 0 0 0 1px var(--accent)}
.oz-loop a.cross{box-shadow:inset 0 0 0 1px var(--line2);margin:0 3px}
.oz-loop a.cross[aria-current]{box-shadow:inset 0 0 0 1px var(--accent)}
.oz-loop .div{width:1px;height:18px;background:var(--line2);margin:0 3px}
.oz-loop .shelf{color:var(--muted)}
.oz-sub{display:flex;align-items:center;gap:6px 16px;flex-wrap:wrap;margin:12px 0 6px;font-size:13px;color:var(--muted)}
.oz-crumb{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap}
.oz-crumb a{color:var(--accent-ink)}
.oz-crumb b{color:var(--ink);font-weight:600}
.oz-goals{display:inline-flex;gap:8px;align-items:center;flex-wrap:wrap}
.oz-goals .gc{border:1px solid var(--line2);border-radius:var(--r-s);padding:1px 8px;color:var(--ink2)}
.oz-goals .gc.none{border-style:dashed;color:var(--muted)}
.oz-sub .sp{flex:1}
.oz-seg{display:inline-flex;border:1px solid var(--line2);border-radius:var(--r-s);overflow:hidden}
.oz-seg :is(a,button){padding:2px 9px;color:var(--muted);font-size:12.5px}
.oz-seg button{border:0;background:none;font-family:inherit;cursor:pointer}
.oz-seg :is(a[aria-current],button[aria-pressed=true]){background:var(--raise);color:var(--ink)}
.oz-say{font:400 26px/1.2 var(--display);margin:2px 0 12px;color:var(--ink)}
.oz-cmd{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:16px;align-items:start}
.oz-board{border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);min-width:0}
.oz-key{display:flex;flex-wrap:wrap;gap:4px 14px;padding:7px 12px;font-size:12.5px;color:var(--muted);border-bottom:1px solid var(--line);background:var(--sunken);border-radius:var(--r-l) var(--r-l) 0 0}
.oz-key span{display:inline-flex;align-items:center;gap:5px}
.oz-key .sp{flex:1}
.oz-lv{display:grid;grid-template-columns:minmax(150px,220px) repeat(5,34px) minmax(0,1fr);align-items:center;gap:0 2px;padding:7px 12px;border-top:1px solid var(--line);color:var(--ink)}
.oz-key+.oz-lv{border-top:0}
.oz-lv.up{background:var(--sunken)}
a.oz-lv:hover{background:var(--hover)}
.oz-lv .n{font-weight:600;display:flex;align-items:center;gap:7px;min-width:0}
.oz-lv .n small{font-weight:400;color:var(--muted);font-size:12px;white-space:nowrap}
.oz-lv .n .t{min-width:0;overflow-wrap:anywhere}
.oz-lv .x{display:flex;flex-wrap:wrap;gap:2px 16px;align-items:center;padding-left:10px;font-size:12.5px;color:var(--muted);min-width:0}
.oz .ct{text-align:center;font-variant-numeric:tabular-nums;font-weight:600;color:var(--c)}
.oz .ct.z{color:var(--faint);font-weight:400}
.oz .tag{font-size:12px;padding:0 6px;border-radius:var(--r-xs);border:1px solid var(--line2);color:var(--ink2);white-space:nowrap}
.oz .tag.run{border-color:var(--group-building);color:var(--group-building)}
.oz .tag.x{border-color:var(--group-waiting);color:var(--group-waiting)}
.oz .tag.q{border-color:var(--warn-line);color:var(--warn-ink)}
.oz .tag.back{border-color:var(--accent);color:var(--accent-ink)}
.oz .num{display:inline-grid;place-items:center;min-width:18px;height:18px;padding:0 4px;border-radius:var(--r-m);background:var(--accent);color:var(--on-accent);font-size:12px;font-weight:700;flex:none}
.oz .num.off{background:transparent;color:var(--faint);box-shadow:inset 0 0 0 1px var(--line2)}
.oz-grp{border-top:1px solid var(--line);padding:8px 12px 10px}
.oz-grp>h3{margin:0 0 6px;font-size:13px;font-weight:600;display:flex;align-items:center;gap:7px;color:var(--c)}
.oz-grp>h3 .kc{color:var(--muted);font-weight:500}
.oz-grp>h3 .sp{flex:1}
.oz-grp .none{color:var(--faint);font-size:12.5px}
.oz .more{color:var(--accent-ink);font-size:12.5px;padding:4px 0 0;display:inline-block;background:none;border:0;cursor:pointer;font-family:inherit}
.oz-el{display:grid;grid-template-columns:22px minmax(0,300px) minmax(120px,1fr) 170px;gap:4px 10px;align-items:center;padding:7px 0;border-top:1px solid var(--line)}
.oz-el:first-of-type{border-top:0}
.oz-el .nm{font-weight:500;overflow-wrap:anywhere;color:var(--ink)}
.oz-el .nm small,.oz-il .nm small{display:block;color:var(--muted);font-size:12px;font-weight:400}
.oz-el .w{grid-column:2/-1;font-size:12.5px;color:var(--muted);display:flex;flex-wrap:wrap;gap:2px 10px}
.oz-el .w .hw{color:var(--ink2)}
.oz-el .w .wait{color:var(--group-waiting)}
.oz-el .w .you{color:var(--group-you)}
.oz-el>.btn,.oz-el>.tag,.oz-el>.oz-act{justify-self:end}
.oz-el .btn,.oz-il .btn{height:26px;font-size:12.5px}
.oz-trk{display:flex;align-items:center;gap:2px;min-width:0;height:10px}
.oz-trk .done{height:6px;border-radius:var(--r-xs);background:var(--group-shipped);flex:none}
.oz-trk i{flex:1 1 0;max-width:9px;min-width:2px;height:6px;border-radius:var(--r-2xs);background:var(--line2)}
.oz-trk i.at{background:var(--group-building)}
.oz-trk i.nx{background:var(--group-ready)}
.oz-trk i.pz{background:transparent;box-shadow:inset 0 0 0 1.5px var(--group-ready)}
.oz-trk i.wt{background:var(--group-waiting)}
.oz-trk i.yo{background:var(--group-you)}
.oz-il{display:grid;grid-template-columns:minmax(0,1fr) 34px 84px;gap:2px 10px;align-items:center;padding:7px 0;border-top:1px solid var(--line)}
.oz-il:first-of-type{border-top:0}
.oz-il .nm{font-weight:500;overflow-wrap:anywhere;color:var(--ink)}
.oz .k2{font:12px var(--mono);color:var(--faint);margin-right:6px}
.oz-il .m{grid-column:1;font-size:12.5px;color:var(--muted)}
.oz-il .m .you{color:var(--group-you)}
.oz-il .m .wait{color:var(--group-waiting)}
.oz-il .size{font-size:12px;color:var(--muted);border:1px solid var(--line2);border-radius:var(--r-xs);padding:0 5px;justify-self:center}
.oz-il>.btn,.oz-il>.oz-act{justify-self:end}
.oz-plans{border-top:1px solid var(--line)}
.oz-band>h3{margin:0;padding:6px 12px;font:600 11.5px/1.4 var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--accent-ink);background:var(--sunken);border-bottom:1px solid var(--line)}
.oz-band+.oz-band>h3{border-top:1px solid var(--line)}
.oz-band .none{padding:8px 12px;color:var(--faint);font-size:12.5px}
.oz-band .more{padding:6px 12px}
.oz-plan{display:grid;grid-template-columns:minmax(140px,220px) minmax(0,1fr) auto;gap:4px 14px;align-items:center;padding:8px 12px;border-top:1px solid var(--line)}
.oz-band>h3+.oz-plan{border-top:0}
.oz-plan .nm{font-weight:600;color:var(--ink);overflow-wrap:anywhere}
.oz-plan .ln{font-size:13px;color:var(--ink2);min-width:0}
.oz-plan .ln .you{color:var(--group-you);font-weight:600}
.oz-plan .rt{justify-self:end}
.oz-plan .btn{height:26px;font-size:12.5px}
.oz-loose{display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:13px;color:var(--ink2);padding:9px 12px;border-top:1px solid var(--line)}
.oz-loose .chip{border:1px dashed var(--line2);border-radius:var(--r-s);padding:0 7px;color:var(--muted);font-size:12px}
.oz-loose .sp{flex:1}
.oz-sh{padding:12px;border-top:1px solid var(--line);display:grid;gap:7px;background:var(--raise)}
.oz-sh .t{display:flex;align-items:baseline;gap:6px 12px;flex-wrap:wrap}
.oz-sh .t b{font-size:16px;color:var(--ink)}
.oz-sh .t .sp{flex:1}
.oz-sh .acts{display:flex;gap:6px;flex-wrap:wrap}
.oz-stk{display:flex;gap:2px;height:8px;border-radius:var(--r-xs);overflow:hidden}
.oz-stk span{display:block}
.oz-gs{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:13px;color:var(--ink2)}
.oz-gs>span{display:inline-flex;align-items:center;gap:5px}
.oz-gs b{color:var(--ink)}
.oz-gs .lead{color:var(--group-you)}
.oz-three{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;padding:10px 12px 12px;border-top:1px solid var(--line)}
.oz-three h4{margin:0 0 4px;font-size:12.5px;color:var(--muted);font-weight:600}
.oz-three .r{font-size:13px;padding:3px 0;overflow-wrap:anywhere;display:block;color:var(--ink)}
.oz-item{padding:12px;border-top:1px solid var(--line);display:grid;gap:10px;background:var(--raise)}
.oz-item h2{margin:0;font-size:18px;font-weight:600;color:var(--ink)}
.oz-item h2 .k2{font-size:13px}
.oz-item .hint{font-size:12.5px}
.oz-grp h3 .plain{font-weight:400}
.oz-day{margin-top:16px;min-width:0}
.oz-board .more.bare{padding:0}
.oz-item .kv{display:grid;grid-template-columns:120px minmax(0,1fr);gap:5px 12px;font-size:13px;color:var(--ink)}
.oz-item .kv>span:nth-child(odd){color:var(--muted)}
.oz-actrow{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.oz-pick{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;color:var(--muted)}
.oz-pick select{height:26px;border:1px solid var(--line2);border-radius:var(--r-s);background:var(--raise);color:var(--ink);font:inherit;font-size:12.5px;padding:0 6px;max-width:220px}
.oz-lane{display:grid;grid-template-columns:120px 54px minmax(0,1fr);gap:8px;align-items:center;padding:6px 0;border-top:1px solid var(--line);font-size:13px}
.oz-lane:first-of-type{border-top:0}
.oz-lane .who{color:var(--ink2)}
.oz-lane .ds{font-size:12px;color:var(--muted);text-align:center;border-right:1px solid var(--line2);padding-right:6px}
.oz-lane .cards{display:flex;gap:4px;min-width:0}
.oz-card{border:1px solid var(--line2);border-left:3px solid var(--c);border-radius:var(--r-s);padding:3px 7px;background:var(--panel);font-size:12.5px;min-width:0;overflow-wrap:anywhere;color:var(--ink)}
.oz-card small{color:var(--muted);display:block;font-size:12px}
.oz-lane.free .cards{color:var(--faint);font-size:12.5px}
.oz-lims{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:12.5px;color:var(--muted);font-weight:400}
.oz-lims b{color:var(--ink)}
.oz-tl{display:grid;grid-template-columns:minmax(150px,230px) minmax(0,1fr);gap:4px 10px;align-items:center;padding:4px 0;font-size:13px}
.oz-tl .bar2{height:12px;border-radius:var(--r-xs);background:var(--c);opacity:.85}
.oz-tl .nm{overflow-wrap:anywhere;color:var(--ink)}
.oz-ticks{display:grid;grid-template-columns:minmax(150px,230px) minmax(0,1fr);gap:10px;font-size:12px;color:var(--faint);padding-bottom:4px}
.oz-ticks div{display:flex;justify-content:space-between}
.oz-tray{border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);padding:12px 14px;display:grid;gap:4px;position:sticky;top:12px;min-width:0}
.oz-tray h3{margin:0;font-size:14px;font-weight:600;display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;color:var(--ink)}
.oz-tray h3 span{font-weight:400;color:var(--muted);font-size:12.5px}
.oz-tray h3 .sp{flex:1}
.oz-tray>p{margin:0 0 6px;color:var(--muted);font-size:12.5px}
.oz-tray>.btn{justify-self:start}
.oz-tr{display:grid;gap:3px;padding:8px 0;border-top:1px solid var(--line)}
.oz-tr .t{font-weight:600;display:flex;gap:6px;align-items:baseline;flex-wrap:wrap;color:var(--ink)}
button.oz-lv{width:100%;background:none;border:0;border-top:1px solid var(--line);text-align:left;font:inherit;cursor:pointer}
.oz-pickrow{background:none;border:0;padding:0;font:inherit;color:inherit;cursor:pointer;text-align:left}
.oz-tr .t span{font-weight:400;color:var(--muted);font-size:12.5px}
.oz-tr .t span.num{color:var(--on-accent);font-size:12px;font-weight:700}
.oz-tr .f{font-size:12.5px;color:var(--ink2)}
.oz-tr .f.you{color:var(--group-you)}
.oz-tr .f.warn{color:var(--group-ready)}
.oz-tr .row{display:flex;flex-wrap:wrap;gap:5px;margin-top:3px;align-items:center}
.oz-tr .row .btn{height:24px;font-size:12px;padding:0 8px}
.oz-tr.on{background:var(--raise);margin:0 -14px;padding:8px 14px}
.oz-tr[draggable=true]{cursor:grab}
.oz-tr.drag{outline:1px dashed var(--accent);outline-offset:-2px;margin:0 -6px;padding:8px 6px}
.oz-hint{font-size:12.5px;color:var(--accent-ink);background:var(--accent-soft);border-radius:var(--r-s);padding:5px 8px}
.oz-tfoot{border-top:1px solid var(--line);padding-top:8px;font-size:12.5px;color:var(--muted);display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.oz-tfoot .sp{flex:1}
.oz-tfoot .btn{height:24px;font-size:12px}
.oz-sheet{display:grid;gap:4px}
.oz-sheet h3{font-size:15px}
.oz-sheet .sec{border-top:1px solid var(--line);padding:8px 0;display:grid;gap:4px;font-size:13px}
.oz-sheet .sec h4{margin:0;font-size:12px;color:var(--muted);font-weight:600}
.oz-sheet .sec .r{display:flex;gap:8px;align-items:baseline;color:var(--ink2)}
.oz-sheet .sec .r::before{content:"";width:6px;height:6px;border-radius:50%;background:var(--c,var(--line2));flex:none;transform:translateY(-1px)}
.oz-sheet .opt{display:grid;gap:4px}
.oz-sheet .opt label{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;padding:6px 8px;border:1px solid var(--line2);border-radius:var(--r-m);font-size:13px;color:var(--ink);cursor:pointer}
.oz-sheet .opt label.on{border-color:var(--accent);background:var(--accent-soft)}
.oz-sheet .opt input{position:absolute;opacity:0;pointer-events:none}
.oz-sheet .opt label i{width:10px;height:10px;border-radius:50%;box-shadow:inset 0 0 0 1.5px var(--muted);flex:none;transform:translateY(1px)}
.oz-sheet .opt label.on i{box-shadow:inset 0 0 0 3px var(--accent)}
.oz-sheet .opt input[type=date]{margin-left:auto;position:static;opacity:1;pointer-events:auto;height:24px;border:1px solid var(--line2);border-radius:var(--r-s);background:var(--raise);color:var(--ink);font:inherit;font-size:12.5px}
.oz-sheet .go{display:flex;gap:6px;flex-wrap:wrap;padding-top:8px;border-top:1px solid var(--line)}
.oz-done{font-size:13px;color:var(--ink2);background:var(--sunken);border:1px solid var(--line);border-radius:var(--r-m);padding:8px 10px;display:grid;gap:4px}
.oz-done b{color:var(--ink)}
@media (max-width:1100px){
.oz-cmd{grid-template-columns:1fr}
.phead:has(.oz-loop){grid-template-columns:28px minmax(0,1fr)}
.phead:has(.oz-loop)>:is(.ptile,.pmain){grid-row:1}
.phead:has(.oz-loop)>.pacts{grid-column:1/-1;grid-row:2;justify-content:flex-start}
.oz-tray{position:static}
.oz-three{grid-template-columns:1fr}
}
@media (max-width:720px){
.oz-loop{order:5;width:100%;flex-wrap:wrap}
.oz-say{font-size:21px}
.oz-lv{grid-template-columns:minmax(0,1fr) repeat(5,24px)}
.oz-lv .x{grid-column:1/-1;padding:4px 0 0}
.oz-plan{grid-template-columns:minmax(0,1fr) auto}
.oz-plan .ln{grid-column:1/-1;grid-row:2}
.oz-el{grid-template-columns:22px minmax(0,1fr) auto}
.oz-el .oz-trk{grid-column:2/-1;grid-row:2}
.oz-el .w{grid-column:2/-1}
.oz-il{grid-template-columns:minmax(0,1fr) 84px}
.oz-il .size{display:none}
.oz-lane{grid-template-columns:90px minmax(0,1fr)}
.oz-lane .ds{display:none}
.oz-lane .cards{flex-wrap:wrap}
.oz-tl,.oz-ticks{grid-template-columns:120px minmax(0,1fr)}
.oz-item .kv{grid-template-columns:100px minmax(0,1fr)}
.oz-tray.first{order:-1}
.ptitle:has(>.pmode .oz-looks){flex-wrap:wrap}
.pmode:has(.oz-looks){margin-left:0;flex-basis:100%}
.oz-loose a,.oz-el a.nm,.oz-il a.nm{display:inline-block;padding-block:4px}
.oz-seg a,.oz-goals a,.oz-crumb a,.oz-item .kv a{display:inline-flex;align-items:center;min-height:28px}
}
`;
