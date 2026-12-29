/**
 * Orchestrate (the app's orchestrate*.tsx and plan-centre.tsx; VAN-3180,
 * VAN-3211): the one bar on top, the list at the left, a plan with its
 * facts and its rows, the table of work with its filters, the bar of picks
 * at the foot, and the menus. Everything sits under `.oz`, so its short
 * names stay its own. The map and its card are look-orchestrate-map.ts.
 * The narrow rules come last, so they win: a narrow page folds the list
 * away, and every menu opens as a sheet from the foot.
 */
const EDGE = 'color-mix(in srgb,var(--accent) 28%,var(--line))';

export const ORCHESTRATE_CSS = `
.main:has(>.wrap>.oz) .topbar:not(:has(.ctray-btn)){display:none}
.oz{position:relative;display:grid;grid-template-rows:auto minmax(0,1fr);background:var(--bg);color:var(--ink);font-size:var(--fs-m);line-height:1.45;--gap:24px}
.oz *{box-sizing:border-box}
.oz.one{grid-template-rows:minmax(0,1fr)}
.oz a{color:inherit;text-decoration:none}
.oz .top{display:flex;align-items:center;gap:18px;height:52px;padding:0 18px;border-bottom:1px solid var(--line);min-width:0}
.oz .top h1{margin:0;font:400 23px/1 var(--display);letter-spacing:0;white-space:nowrap;display:flex;align-items:baseline;gap:8px}
.oz .top h1 a{color:var(--muted);padding:2px 0}
.oz .top h1 a:hover{color:var(--ink)}
.oz .top h1 a:after{content:"/";margin-left:8px;color:var(--faint)}
.oz .otabs{display:flex;gap:2px;height:100%}
.oz .otabs a{display:inline-flex;align-items:center;padding:0 12px;color:var(--muted);border-block:2px solid transparent;font-weight:var(--w-medium);white-space:nowrap}
.oz .otabs a:hover{color:var(--ink)}
.oz .otabs .on{color:var(--ink);border-bottom-color:var(--accent)}
.oz .sp{flex:1}
.oz .btn{height:32px;min-height:0;border-radius:var(--r-s);border:1px solid var(--line2);background:var(--raise);color:var(--ink);padding:0 12px;box-shadow:none;cursor:pointer;white-space:nowrap;font:var(--w-medium) var(--fs-m)/1 var(--font);display:inline-flex;align-items:center;gap:7px}
.oz .btn:hover{background:var(--hover)}
.oz .btn[aria-expanded=true]{background:var(--press)}
.oz .btn:is(.p,.primary){background:var(--accent);color:var(--on-accent);border-color:var(--accent);font-weight:var(--w-strong)}
.oz .btn:is(.p,.primary):hover{background:var(--accent-hover)}
.oz .btn.g{border-color:transparent;background:none;color:var(--muted)}
.oz .btn.g:is(:hover,[aria-expanded=true]){background:var(--hover);color:var(--ink)}
.oz .btn.s{height:27px;padding:0 9px;font-size:var(--fs-s)}
.oz .btn:disabled{opacity:.5;cursor:default}
.oz .search{flex:0 1 220px;min-width:0}
.oz .search input{width:100%;height:32px;border:1px solid var(--line2);border-radius:var(--r-s);background:var(--sunken);color:var(--ink);padding:0 10px;font:inherit}
.oz input::placeholder,.oz textarea::placeholder{color:var(--faint)}
.oz-body{min-height:0;min-width:0;display:grid;grid-template:minmax(0,1fr)/minmax(0,1fr)}
.oz-body.t-work,.oz-two{display:grid;grid-template:minmax(0,1fr)/264px minmax(0,1fr);min-height:0;min-width:0}
.oz .side{border-right:1px solid var(--line);overflow:auto;padding:12px 10px;display:flex;flex-direction:column;gap:2px}
.oz .side section{display:grid;gap:2px}
.oz h3{margin:0;font:inherit}
.oz :is(.side,.oz-views) h3{font:var(--w-medium) var(--fs-s)/1 var(--font);color:var(--faint);margin:16px 8px 6px}
.oz :is(.side,.oz-views) h3:first-child:not(section>h3){margin-top:4px}
.oz .side h3.fold{margin:16px 4px 0}
.oz .fold button{display:flex;align-items:center;gap:5px;width:100%;padding:3px 4px 6px 0;border:0;background:none;color:inherit;font:inherit;cursor:pointer}
.oz .fold button:hover{color:var(--ink)}
.oz .fold svg{flex:none}
.oz .fold .shut{transform:rotate(-90deg)}
.oz .fold i{font-style:normal;margin-left:auto;margin-right:2px;color:var(--muted);font-variant-numeric:tabular-nums}
.oz .sl{display:block;width:100%;text-align:left;background:none;border:0;border-radius:var(--r-m);padding:8px 10px;font:inherit;color:var(--ink);cursor:pointer}
.oz .sl:hover{background:var(--hover)}
.oz .sl.on{background:var(--accent-soft);box-shadow:inset 0 0 0 1px ${EDGE}}
.oz .sl b{font-weight:550;display:flex;justify-content:space-between;gap:8px}
.oz .sl b i{flex:none;font-style:normal;color:var(--muted);font-weight:400;font-variant-numeric:tabular-nums}
.oz .sl small{display:block;color:var(--muted);font-size:var(--fs-s);margin-top:2px}
.oz .sl.v{padding:6px 10px}
.oz .sl.v b{font-weight:450}
.oz .sl.add{color:var(--muted)}
.oz .sl:disabled{opacity:.6;cursor:default}
.oz .none{color:var(--faint);padding:2px 10px 6px;margin:0;font-size:var(--fs-s)}
.oz .none.pad{padding:10px var(--gap)}
.oz-mine{position:relative;display:block}
.oz-mine .sl{padding-right:30px}
.oz-x{display:inline-grid;place-items:center;width:24px;height:24px;border:0;border-radius:var(--r-s);background:none;color:var(--muted);cursor:pointer}
.oz-x:hover{background:var(--press);color:var(--ink)}
.oz-mine .oz-x{position:absolute;right:3px;top:4px;opacity:0}
.oz-mine:is(:hover,:focus-within) .oz-x{opacity:1}
.oz-mine:is(:hover,:focus-within) .sl b i{visibility:hidden}
.oz .bar{height:4px;border-radius:var(--r-2xs);background:var(--line2);margin-top:7px;display:flex;overflow:hidden;gap:1px}
.oz .bar i{display:block;height:100%}
.oz .oz-work{overflow:auto;min-width:0;position:relative}
.oz .ph{padding:18px var(--gap) 14px;display:grid;gap:8px}
.oz .ph .r{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.oz .ph h2{font:400 30px/1.1 var(--display);letter-spacing:0;margin:0;flex:1 1 300px;overflow-wrap:anywhere}
.oz .ph p{margin:0;color:var(--ink2);max-width:78ch}
.oz .ph p a,.oz .olink{color:var(--accent-ink)}
.oz .ph p a:hover,.oz .olink:hover{text-decoration:underline;text-underline-offset:3px}
.oz .ph>.bar{height:7px;margin:4px 0 0}
.oz .facts{display:flex;gap:4px 18px;flex-wrap:wrap;color:var(--muted)}
.oz .facts b{color:var(--ink);font-weight:var(--w-strong)}
.oz .dot{width:8px;height:8px;border-radius:50%;display:inline-block;flex:none}
.oz-title{flex:1 1 300px;display:flex;align-items:center;gap:8px}
.oz-title input{flex:1;min-width:0;border:0;border-bottom:1px solid var(--accent);background:none;color:var(--ink);font:400 30px/1.1 var(--display);padding:0;outline:0}
.oz-about{display:flex;flex-wrap:wrap;align-items:flex-end;gap:10px}
.oz-about label,.oz-ask label{display:grid;gap:4px;font-size:var(--fs-s);color:var(--muted)}
.oz-about .wide{flex:1 1 100%}
.oz-about .wide input{max-width:78ch}
.oz :is(.oz-about,.oz-add,.oz-ask) :is(input,select),.oz-find{height:32px;width:100%;border:1px solid var(--line2);border-radius:var(--r-s);background:var(--sunken);color:var(--ink);padding:0 10px;font:inherit}
.oz-add{display:flex;gap:8px;padding:0 var(--gap) 14px}
.oz .oz-add input{flex:1;min-width:0}
.oz .note{margin:0 var(--gap) 14px;border:1px solid ${EDGE};background:var(--accent-soft);border-radius:var(--r-ml)}
.oz .note .h{display:flex;align-items:center;gap:10px;padding:10px 14px;flex-wrap:wrap}
.oz .note .h b{font-weight:var(--w-strong)}
.oz .note .h span{color:var(--ink2);flex:1 1 200px}
.oz .ch{border-top:1px solid ${EDGE};padding:8px 14px;display:grid;grid-template-columns:20px 62px minmax(0,1fr);gap:8px;align-items:start}
.oz .ch em{font-style:normal;font-weight:var(--w-strong)}
.oz .ch small{display:block;color:var(--muted);font-size:var(--fs-s)}
.oz .big{border-top:1px solid ${EDGE};padding:10px 14px 12px;display:grid;gap:9px}
.oz .big h4{margin:0;font:var(--w-medium) var(--fs-s)/1.4 var(--font);color:var(--muted)}
.oz .cz{display:flex;gap:12px;align-items:baseline;justify-content:space-between}
.oz .cz b{font-weight:var(--w-medium)}
.oz .cz small{display:block;color:var(--muted);font-size:var(--fs-s)}
.oz .cz>i{font-style:normal;flex:none;color:var(--ink2);font-size:var(--fs-s)}
.oz .lk{flex:none;vertical-align:-2px;color:var(--muted)}
.oz .ask{border-top:1px solid ${EDGE};padding:10px 14px;display:flex;gap:8px}
.oz .ask input{flex:1;min-width:0;height:32px;border:1px solid var(--line2);background:var(--sunken);border-radius:var(--r-s);color:var(--ink);padding:0 10px;font:inherit}
.oz .ask .btn{height:32px}
.oz .ck{position:relative;width:15px;height:15px;border:1.5px solid var(--faint);border-radius:var(--r-xs);display:inline-grid;place-items:center;flex:none;background:none;padding:0;cursor:pointer}
.oz .ck.on{background:var(--accent);border-color:var(--accent)}
.oz .ck.on:after{content:"";width:7px;height:4px;border-left:2px solid var(--on-accent);border-bottom:2px solid var(--on-accent);transform:rotate(-45deg) translate(.5px,-1px)}
.oz button.ck:before{content:"";position:absolute;inset:-7px}
.oz .ch .ck{margin-top:2px}
.oz .gh{display:flex;align-items:center;gap:8px;padding:9px var(--gap);background:var(--sunken);border-block:1px solid var(--line);font-weight:var(--w-strong);position:sticky;top:0;z-index:2}
.oz .gh span{color:var(--muted);font-weight:400}
.oz .gh b{font-weight:inherit;white-space:nowrap}
.oz .gh a:hover,.oz .row .t>a:hover,.oz td.t a:hover{text-decoration:underline;text-underline-offset:3px}
.oz .row{position:relative;display:grid;grid-template-columns:22px 82px minmax(0,1fr) 190px 60px 26px;gap:10px;align-items:center;padding:7px var(--gap);border-bottom:1px solid var(--line)}
.oz .row:hover{background:var(--hover)}
.oz .row.drag{cursor:grab}
.oz :is(.row,tr).before{box-shadow:inset 0 2px 0 var(--accent)}
.oz :is(.row,tr).after{box-shadow:inset 0 -2px 0 var(--accent)}
.oz .k{font:12px/1.3 var(--mono);color:var(--muted);white-space:nowrap}
.oz .n{color:var(--faint);font-variant-numeric:tabular-nums;text-align:right}
.oz .m{color:var(--muted);font-size:var(--fs-s)}.oz .m.nxt{color:var(--accent-ink)}
.oz button.m{border:0;background:none;padding:0;text-align:left;font-family:inherit;color:var(--muted);cursor:pointer}
.oz .m.you{color:color-mix(in srgb,var(--group-you) 76%,var(--ink))}
.oz .m.act{display:grid;gap:6px;justify-items:start}
.oz .needs{color:var(--group-you);font-weight:var(--w-strong)}
.oz .sz{color:var(--muted);text-align:center}
.oz .row .t{min-width:0;overflow-wrap:anywhere}
.oz .row .j{display:block;color:var(--muted);font-size:var(--fs-s)}
.oz-out{position:absolute;right:2px;top:50%;translate:0 -50%;display:grid;place-items:center;width:22px;height:22px;border:0;border-radius:var(--r-s);background:none;color:var(--muted);cursor:pointer;opacity:0}
.oz .row:is(:hover,:focus-within) .oz-out{opacity:1}
.oz-out:hover{background:var(--press);color:var(--ink)}
.oz .orows>section:last-child{padding-bottom:40px}
.oz .orows .pl-w{padding-left:calc(var(--gap) + 114px)}
.oz .orows .pr-ask{padding:10px var(--gap) 12px calc(var(--gap) + 114px);border-bottom:1px solid var(--line)}
.oz-empty{margin:0;padding:14px var(--gap);color:var(--muted)}
.oz .fbar{display:flex;align-items:center;gap:8px;padding:12px 18px;flex-wrap:wrap}
.oz .fchip{height:28px;border-radius:var(--r-s);background:var(--accent-soft);border:1px solid ${EDGE};color:var(--accent-ink);display:inline-flex;align-items:center;gap:7px;padding:0 4px 0 9px;white-space:nowrap}
.oz .fchip button{display:grid;place-items:center;width:20px;height:20px;border:0;border-radius:var(--r-xs);background:none;color:inherit;opacity:.7;cursor:pointer}
.oz .fchip button:hover{opacity:1}
.oz .wkb{height:100%;display:grid;grid-template-rows:auto minmax(0,1fr) auto;overflow:hidden}
.oz .tw{overflow:auto;min-height:0}
.oz .tw table{border-collapse:collapse;width:100%;min-width:760px}
.oz th{position:sticky;top:0;background:var(--sunken);z-index:2;font-weight:var(--w-medium);color:var(--muted);text-align:left;font-size:var(--fs-s);border-block:1px solid var(--line);height:32px;padding:0 10px;white-space:nowrap}
.oz th>button:not(.ck){border:0;background:none;padding:0;font:inherit;color:inherit;cursor:pointer;height:30px}
.oz th>button:not(.ck):hover,.oz th.sorted{color:var(--ink)}
.oz td{border-bottom:1px solid var(--line);height:34px;padding:4px 10px;vertical-align:middle}
.oz td:is(.m,.ty){white-space:nowrap;max-width:260px;overflow:hidden;text-overflow:ellipsis}
.oz td.t{min-width:260px}
.oz td.t small{display:block;color:var(--muted);font-size:var(--fs-s)}
.oz :is(th,td):first-child{padding-left:18px;width:42px}
.oz td .ck,.oz th .ck{display:grid}
.oz tbody tr:hover td{background:var(--hover)}
.oz tbody tr.on td{background:color-mix(in srgb,var(--accent) 9%,var(--bg))}
.oz table.drag tbody tr{cursor:grab}
.oz tr.gr td{background:var(--sunken);height:36px;color:var(--muted)}
.oz tr.gr b{color:var(--ink);font-weight:var(--w-strong);margin-left:9px}
.oz tr.gr .ck{display:inline-grid;vertical-align:-3px}
.oz-more{border:0;background:none;color:var(--accent-ink);font:inherit;padding:14px 18px;cursor:pointer}
.oz .tray{background:var(--raise);border-top:1px solid var(--line2);display:flex;align-items:center;gap:10px;padding:11px 18px;flex-wrap:wrap}
.oz .tray>div:first-child{flex:1 1 0;min-width:min(130px,100%)}
.oz .tray small{display:block;color:var(--muted);font-size:var(--fs-s)}
.oz-drop{position:relative;display:inline-flex}
.oz-pop{position:absolute;z-index:12;top:calc(100% + 6px);left:0;display:grid;gap:1px;align-content:start;width:max-content;min-width:210px;max-width:320px;padding:6px;background:var(--raise);border:1px solid var(--line2);border-radius:var(--r-ml);box-shadow:var(--shadow3);white-space:normal;font-weight:400}
.oz-pop.right{left:auto;right:0}
.oz-pop.up{top:auto;bottom:calc(100% + 6px)}
.oz-pop.wide{max-width:none;padding:0}
.oz-pop hr,.oz .np hr{border:0;border-top:1px solid var(--line);width:100%;margin:4px 0}
.oz-list{display:grid;gap:1px;max-height:320px;overflow:auto}
.oz-ln{display:flex;align-items:center;gap:8px;width:100%;padding:7px 9px;border:0;border-radius:var(--r-s);background:none;color:var(--ink);font:inherit;text-align:left;cursor:pointer}
.oz-ln:hover{background:var(--hover)}
.oz-ln.on{background:var(--press)}
.oz-ln:disabled{opacity:.5;cursor:default}
.oz-ln .t{flex:1;min-width:0}
.oz-ln small{display:block;color:var(--muted);font-size:var(--fs-s)}
.oz-ln i{font-style:normal;color:var(--muted);font-variant-numeric:tabular-nums}
.oz-panes{display:grid;grid-template-columns:170px 250px}
.oz-panes>div{padding:8px;display:grid;gap:1px;align-content:start}
.oz-panes>div+div{border-left:1px solid var(--line)}
.oz-panes .oz-find{margin-bottom:5px}
.oz-name{display:flex;gap:6px;padding:4px 2px}
.oz-name .oz-find{height:27px;min-width:0;margin:0}
.oz .save{padding:12px 8px 14px;display:grid;gap:12px}
.oz .save>b{font:400 22px/1 var(--display)}
.oz .save label{display:grid;gap:4px;color:var(--muted);font-size:var(--fs-s)}
.oz .save :is(input,select){height:32px;width:100%;min-width:0;border:1px solid var(--line2);border-radius:var(--r-s);background:var(--sunken);color:var(--ink);padding:0 10px;font:var(--fs-m)/1.4 var(--font)}
.oz .two{display:flex;flex-wrap:wrap;gap:12px 10px}
.oz .two label{flex:3 1 126px}
.oz .two label+label{flex:1 1 84px}
.oz .save .tk{display:flex;gap:9px;align-items:start;color:var(--ink);font-size:var(--fs-m);cursor:pointer}
.oz .tk .ck{margin-top:3px}
.oz .tk small{display:block;color:var(--muted);font-size:var(--fs-s)}
.oz-ask{display:grid;gap:10px;width:270px;padding:8px}
.oz-ask p{margin:0;color:var(--ink2)}
.oz-ask .btn{justify-self:start}
.oz .np{position:absolute;right:18px;top:58px;z-index:14;width:430px;max-width:calc(100% - 28px);background:var(--raise);border:1px solid var(--line2);border-radius:var(--r-l);box-shadow:var(--shadow3);padding:16px;display:grid;gap:9px}
.oz .np>b{font:400 22px/1 var(--display)}
.oz .np>label{color:var(--muted);font-size:var(--fs-s)}
.oz .np .r{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.oz .np .r>.m{flex:1 1 200px}
.oz .ta{width:100%;border:1px solid var(--line2);background:var(--sunken);border-radius:var(--r-m);padding:10px;min-height:62px;resize:vertical;color:var(--ink);font:inherit}
.oz .ta:focus{border-color:var(--accent);outline:0}
.oz-ts{position:absolute;right:18px;bottom:18px;z-index:16;display:flex;align-items:center;gap:10px;max-width:min(560px,calc(100% - 36px));background:var(--raise);border:1px solid var(--line2);border-radius:var(--r-l);box-shadow:var(--shadow3);padding:10px 10px 10px 14px}
.oz:has(.tray) .oz-ts{bottom:76px}
.oz .oseg{display:inline-flex;border:1px solid var(--line2);border-radius:var(--r-s);overflow:hidden}
.oz .oseg button{padding:5px 10px;border:0;background:none;color:var(--muted);font:inherit;cursor:pointer}
.oz .oseg button:hover{color:var(--ink)}
.oz .oseg .on{background:var(--press);color:var(--ink)}
.oz .mb{display:none}
.oz-day{padding-bottom:40px}
.oz-day>:not(.gh){margin-inline:var(--gap)}
.oz-review{border-top:1px solid var(--line);padding:0 12px 40px}
@container main (max-width:1028px){
.oz .search{display:none}
.oz .row{grid-template-columns:22px 82px minmax(0,1fr) 110px 46px 26px}
.oz .row .el{overflow:hidden;text-overflow:clip}
.oz-body.t-work,.oz-two{grid-template-columns:220px minmax(0,1fr)}
}
/* Between a phone and a wide page the bar stays one line: its gaps close, then its title gives way, so New plan is never cut off. */
@container main (min-width:701px) and (max-width:860px){
.oz .top{gap:6px;padding:0 14px}
.oz .top h1{min-width:0;overflow-x:clip}
.oz .top>:not(h1){flex-shrink:0}
}
@container main (max-width:560px){.oz .cz{display:grid;gap:2px}}
@container main (max-width:700px){
.oz{--gap:16px}
.oz .btn,.oz .btn.s{height:44px;min-width:44px;justify-content:center;padding:0 13px}
.oz .top{height:auto;flex-wrap:wrap;gap:6px 10px;padding:10px 14px 0}
.oz .top .oz-drop:has(>.hide){display:none}
.oz .otabs{order:9;width:100%;height:44px}
.oz .otabs a{min-width:64px;justify-content:center}
.oz .fchip{height:36px}
.oz .fchip button{width:28px;height:34px}
.oz-body{display:block;overflow:auto}
.oz-body.t-work,.oz-two{display:block}
.oz .side{display:none;border:0}
.oz-two:not(.in) .side{display:flex}
.oz-two:not(.in) .oz-work{display:none}
.oz .oz-work{position:static;overflow:visible}
.oz .ph{padding:14px 16px}
.oz .ph h2,.oz-title{flex-basis:100%;font-size:26px}
.oz-title input{font-size:26px}
.oz .row{grid-template-columns:22px minmax(0,1fr) 26px;padding:9px 16px}
.oz .row .n{grid-area:1/1}
.oz .row .t{grid-area:1/2}
.oz .row .k{grid-area:2/2}
.oz .row .m{grid-area:3/2}
.oz .row .sz{grid-area:1/3}
.oz .row .m:has(.lk){grid-area:2/3;justify-self:center}
.oz .row .el{display:none}
.oz .row{row-gap:2px}
.oz .row :is(a.k,.olink),.oz .gh a{display:inline-flex;align-items:center;min-height:24px;justify-self:start}
.oz .sl{min-height:44px}
.oz .row .m:empty{display:none}
.oz-out{opacity:1;right:14px;top:auto;bottom:6px;translate:none;width:32px;height:32px}
.oz .orows .pl-w{padding-left:48px}
.oz .orows .pr-ask{padding:10px 16px 12px 48px}
.oz .mb{display:inline-flex}
.oz .ch{grid-template-columns:20px 50px minmax(0,1fr)}
.oz .ask{flex-wrap:wrap}
.oz .ask input{flex:1 1 100%;height:44px}
.oz .ask .btn{height:44px}
.oz .wkb{height:auto;display:block;overflow:visible}
.oz .tw{overflow:visible;padding-bottom:170px}
.oz .tw table{min-width:0}
.oz thead,.oz .dn{display:none!important}
.oz tbody,.oz table{display:block}
.oz tbody tr{display:grid;grid-template-columns:34px minmax(0,1fr);padding:9px 14px;border-bottom:1px solid var(--line)}
.oz tbody tr.on{background:color-mix(in srgb,var(--accent) 9%,var(--bg))}
.oz tbody tr.gr{display:block}
.oz td{display:block;height:auto;min-width:0;border:0;padding:0}
.oz :is(th,td):first-child{padding:0;width:auto}
.oz td.c1{grid-row:1/4;padding-top:2px}
.oz-drop{position:static}
.oz-pop,.oz-pop.right,.oz-pop.up{left:10px;right:10px;top:auto;bottom:10px;width:auto;max-width:none;max-height:75%;overflow:auto;border-radius:var(--r-l)}
.oz .tray .oz-pop{left:0;right:0;bottom:calc(100% + 8px);max-height:50vh}
.oz .np .oz-pop{bottom:auto;top:calc(100% - 60px);max-height:45vh}
.oz-panes{grid-template-columns:minmax(0,2fr) minmax(0,3fr)}
.oz-ln{min-height:44px}
.oz .np{right:10px;left:10px;width:auto;max-width:none}
.oz .tray{position:absolute;left:10px;right:10px;bottom:10px;z-index:10;border:1px solid var(--line2);border-radius:var(--r-l);padding:12px}
.oz .tray>div:first-child{flex:1 1 100%}
.oz-ts{left:10px;right:10px;bottom:10px;max-width:none}
.oz:has(.tray) .oz-ts{bottom:10px}
.oz .oz-find,.oz .save :is(input,select){height:44px}
.oz .fold button{min-height:44px}
}
@media (hover:none){.oz-out,.oz-mine .oz-x{opacity:1}.oz-mine .sl b i{visibility:hidden}}
`;
