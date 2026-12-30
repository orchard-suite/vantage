/**
 * The Control room's look (VAN-5048): one page of hairlines, no cards. The
 * grid of who has what stands at the top with its names at a tilt, the
 * panels beside and under it, and one side sheet for a person, a tool, or a
 * part of the hub. Every rule is under `.op`, the sheet, or a short list.
 * The Changes room (`cg-`) has its filters, then people beside machines.
 */
export const HUB_CSS = `
.op{padding:0 0 64px;color:var(--ink);font:400 var(--fs-m)/1.45 var(--font)}
.op *{box-sizing:border-box}
:where(.op) button:where(:not(.btn,.chip,.seg>*)){font:inherit;color:inherit;background:none;border:0;padding:0;text-align:left;cursor:pointer}
.op h1,.op h2,.op h3,.op p{margin:0}
.op h2{font:400 22px/1.15 var(--display);letter-spacing:-.01em}
.op .mut{color:var(--muted)}
.op .bad{color:var(--bad-ink)}
.op .warn{color:var(--lane-approve)}
.op .num{font-variant-numeric:tabular-nums}
.op .lnk{color:var(--accent-ink);font-weight:510;background:none;border:0;cursor:pointer;font-size:inherit}
.op a.lnk{text-decoration:none}
.op .lnk:hover{text-decoration:underline}
.op .cap{font:500 12px/1.2 var(--font);color:var(--muted)}
.op :focus-visible,.osheet :focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:var(--r-xs)}
/* the marks: what a square says about a person and a tool */
:is(.op,.osheet) .mk{display:inline-block;width:14px;height:14px;border-radius:var(--r-xs);vertical-align:-2px;flex:none}
:is(.op,.osheet) .mk.use{background:var(--ink2)}
:is(.op,.osheet) .mk.idle{box-shadow:inset 0 0 0 1.5px var(--faint)}
:is(.op,.osheet) .mk.fail{background:var(--bad-fill)}
:is(.op,.osheet) .mk.gap{box-shadow:none;border:1.5px dashed var(--lane-approve)}
:is(.op,.osheet) .mk.held{background:var(--bar)}
:is(.op,.osheet) .mk.none{width:4px;height:4px;border-radius:50%;background:var(--line2);vertical-align:3px;margin:0 5px}
.op .legend{display:flex;flex-wrap:wrap;gap:6px 18px;color:var(--muted);font-size:12px;align-items:center}
.op .legend span{display:inline-flex;align-items:center;gap:7px}
/* the sheet: everything about one thing, over the page */
.osheet{position:fixed;inset:0 0 0 auto;width:min(520px,100vw);height:auto;max-width:none;max-height:none;margin:0;padding:0;border:0;background:var(--panel);box-shadow:var(--shadow3);overflow-y:auto;overscroll-behavior:contain;color:var(--ink);font:400 var(--fs-m)/1.45 var(--font);transition:transform var(--d-2) var(--ease)}
.osheet:focus-visible{outline:none;box-shadow:var(--shadow3);border-radius:0}
.osheet::backdrop{background:var(--scrim);opacity:.55;transition:opacity var(--d-2)}
@starting-style{.osheet[open]{transform:translateX(100%)}.osheet[open]::backdrop{opacity:0}}
.osheet>.in{position:relative;min-height:100%;padding:22px 26px 40px}
.osheet *{box-sizing:border-box}
.osheet h2{font:400 30px/1.08 var(--display);letter-spacing:-.015em;margin:0 40px 0 0;overflow-wrap:anywhere}
.osheet h3{font:590 13px/1.3 var(--font);margin:26px 0 6px;display:flex;justify-content:space-between;gap:12px;align-items:baseline}
.osheet h3 small{font-weight:400;color:var(--muted);font-size:12px}
.osheet p{margin:4px 0 0}
.osheet .mut{color:var(--muted)}
.osheet .bad{color:var(--bad-ink)}
.osheet .warn{color:var(--lane-approve)}
.osheet .x{position:absolute;top:18px;right:18px;width:36px;height:36px;border:0;border-radius:var(--r-m);background:none;color:var(--muted);font-size:20px;text-align:center;cursor:pointer}
.osheet .x:hover{background:var(--hover);color:var(--ink)}
.osheet .r{display:grid;grid-template-columns:18px minmax(0,1fr) auto auto;gap:10px;align-items:center;min-height:36px;border-top:1px solid var(--line);padding:5px 0}
.osheet .r .nm{overflow-wrap:anywhere}
.osheet .r .nm small{display:block;font-size:12px;line-height:1.4}
.osheet .r .nm .who{color:inherit;font-weight:400;padding:0}
.osheet .r a{font:510 13px/1.3 var(--font)}
.osheet div.gap,.osheet .under{margin-top:18px}
.osheet .r button,.osheet .lnk{font:510 13px/1.3 var(--font);color:var(--accent-ink);background:none;border:0;cursor:pointer;padding:6px 0;text-align:left}
.osheet .r button:hover,.osheet .lnk:hover{text-decoration:underline}
.osheet .acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}
.osheet .big{display:grid;grid-template-columns:repeat(3,auto);justify-content:start;gap:4px 34px;margin-top:18px}
.osheet .big b{font:400 30px/1 var(--display);display:block}
.osheet .flag{margin-top:14px;padding:9px 12px;border-radius:var(--r-m);background:var(--warn-bg);color:var(--warn-ink)}
.osheet .flag.b{background:var(--bad-bg);color:var(--bad-ink)}
:is(.op,.osheet) .dayb{display:flex;align-items:flex-end;gap:2px;height:52px;margin-top:8px;border-bottom:1px solid var(--line2)}
:is(.op,.osheet) .dayb i{flex:1;background:var(--bar);position:relative;min-height:0;border-radius:var(--r-2xs) var(--r-2xs) 0 0}
:is(.op,.osheet) .dayb i u{position:absolute;left:0;right:0;bottom:0;background:var(--accent);border-radius:var(--r-2xs) var(--r-2xs) 0 0}
:is(.op,.osheet) :is(.dayb,.chart) i s{position:absolute;left:0;right:0;background:var(--path-violet)}
:is(.op,.osheet) .ax{display:flex;justify-content:space-between;color:var(--muted);font-size:12px;margin-top:5px}
.op-pop{position:fixed;inset:auto;margin:0;border:0;background:var(--raise);box-shadow:var(--shadow3);border-radius:var(--r-ml);padding:6px;min-width:230px;max-height:340px;overflow:auto;font:400 13px/1.35 var(--font);color:var(--ink)}
.op-pop :is(button,a){text-decoration:none;display:flex;width:100%;justify-content:space-between;gap:16px;padding:8px 10px;border-radius:var(--r-s);border:0;background:none;color:inherit;font:inherit;cursor:pointer;text-align:left}
.op-pop :is(button,a):is(:hover,:focus-visible,[aria-current]){background:var(--hover)}
.op-pop small{color:var(--muted);font-size:12px}
.op-pop .pg{padding:10px 10px 4px;color:var(--muted);font-size:12px}
@media (max-width:640px){.osheet .acts .btn{min-height:0;position:relative}.osheet .acts .btn::after{content:"";position:absolute;inset:-7px -4px}.osheet>.in{padding:18px 16px 90px}.osheet h2{font-size:26px}.osheet .r{min-height:44px}.op .lnk,.op button{min-height:32px}}
@media (prefers-reduced-motion:reduce){.osheet,.osheet::backdrop{transition:none}}
.op{container-type:inline-size}
.op .hd{display:flex;align-items:flex-start;gap:16px;justify-content:space-between;flex-wrap:wrap}
.op .say{font:400 30px/1.14 var(--display);letter-spacing:-.015em;max-width:760px;text-wrap:balance;flex:1 1 380px}
.op .say h1{font:inherit;letter-spacing:inherit;color:inherit}
.op .hd .rt{display:flex;gap:8px;flex:none}
.op .scope{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:14px 0 16px;position:relative}
.op .scope .fi{flex:0 1 330px;min-width:200px}
.op .scope .chip b{font-weight:590}
.op .scope .chip.on{border-color:var(--accent);background:var(--accent-soft);color:var(--accent-ink)}
.op .pane{display:grid;grid-template-columns:minmax(0,1fr);gap:0 36px}
.op .gridbox{border-top:1px solid var(--line2);min-width:0}
.op .gridhead{display:flex;flex-wrap:wrap;gap:10px 18px;align-items:center;padding:12px 0 0}
.op .gridhead .legend{margin-left:auto}
.op .scr{overflow-x:auto;overscroll-behavior-x:contain;margin-top:4px}
.op .g{border-collapse:separate;border-spacing:0;width:100%}
.op .g th,.op .g td{padding:0;text-align:center;font-weight:400;border-bottom:1px solid var(--line);height:42px}
.op .g thead th{height:146px;vertical-align:bottom;border-bottom:1px solid var(--line2);position:relative;min-width:40px}
.op .g thead th button{position:absolute;z-index:1;left:50%;bottom:7px;transform-origin:0 100%;transform:rotate(-52deg) translateY(4px);white-space:nowrap;font:500 12.5px/1.2 var(--font);color:var(--ink2)}
.op .g thead th button:hover{color:var(--accent-ink);text-decoration:underline}
.op .g thead th.on button{color:var(--accent-ink);font-weight:640}
.op .g thead th.bt,.op .g thead th.nm{padding:0 6px 8px;font:500 12px/1.2 var(--font);color:var(--muted);text-align:right}
.op .g thead th.nm{text-align:left;padding-left:2px}
.op .g .nm{position:sticky;left:0;z-index:2;background:var(--panel);text-align:left;width:196px;min-width:196px}
.op .g .nm>div{display:flex;align-items:center;gap:6px;min-width:0;padding-right:8px}
.op .g .chev{width:24px;height:32px;flex:none;color:var(--muted);text-align:center}
.op .g .who{font-weight:510;overflow-wrap:anywhere;line-height:1.25;padding:4px 0}
.op .g .who:hover{color:var(--accent-ink);text-decoration:underline}
.op .g .who small{font-weight:400;color:var(--muted);font-size:12px;display:inline}
.op .g tr.p :is(td,th){height:34px;border-bottom-color:color-mix(in srgb,var(--line) 55%,transparent)}
.op .g tr.p .who{font-weight:400;padding-left:30px}
.op .g tr.p .who.in{padding-left:4px}
.op .g span.who:hover{color:inherit;text-decoration:none}
.op .g tfoot .nm{padding-left:30px}
.op .g tbody tr:hover :is(td,th){background:var(--hover)}
.op .g :is(tr,tr:hover)>.on:is(td,th){background:var(--accent-soft)}
.op .g td.bt{text-align:right;padding:0 6px;font-variant-numeric:tabular-nums}
.op .g{--f:80px;--l:92px;--s:76px;--u:74px}
.op .g.few{--f:0px}
.op .g .bt{position:sticky;z-index:2;background:var(--panel);right:0}
.op .g .bt.f{min-width:var(--f)}
.op .g .bt.l{min-width:var(--l);right:var(--f)}
.op .g .bt.s{min-width:var(--s);right:calc(var(--f) + var(--l))}
.op .g .bt.u{min-width:var(--u);right:calc(var(--f) + var(--l) + var(--s))}
.op .g .bt:is(.u,.rest),.op .g.few .bt.s{box-shadow:-1px 0 0 var(--line2)}
.op .g thead .bt:is(.u,.s){box-shadow:none}
.op .g thead .bt.u::before,.op .g.few thead .bt.s::before{content:"";position:absolute;left:-1px;bottom:0;width:1px;height:42px;background:var(--line2)}
.op .g td .c{display:block;width:100%;padding:6px 0;text-align:center}
.op .g td .c:hover .mk{box-shadow:0 0 0 2px var(--accent)}
.op .hbar{display:block;margin:4px auto 0;width:28px;height:5px;border-radius:var(--r-2xs);background:var(--line);position:relative;overflow:hidden}
.op .hbar i,.op .hbar u,.op .hbar s{position:absolute;left:0;top:0;bottom:0;background:var(--bar)}
.op .hbar u{background:var(--ink2)}
.op .hbar s{background:var(--bad-fill)}
.op .cn{font-size:12px;line-height:1;color:var(--ink2);font-variant-numeric:tabular-nums}
.op .g tfoot td{height:44px;font-weight:590;border-bottom:1px solid var(--line2)}
.op .rl{font-size:12px;color:var(--ink2)}
.op .rl.owner{font-weight:640;color:var(--ink)}
.op .rl.read{color:var(--muted)}
.op .dy{display:inline-block;width:15px;height:15px;border-radius:var(--r-xs);background:var(--line);vertical-align:-3px}
.op .bpans{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:34px 36px;margin-top:34px}
.op .bpan{min-width:0;border-top:1px solid var(--line2);padding-top:12px}
.op .bpan.full{grid-column:1/-1}
.op .bpan .ph{display:flex;flex-wrap:wrap;gap:6px 14px;align-items:baseline;justify-content:space-between;margin-bottom:8px}
.op .cuts{display:flex;flex-wrap:wrap;gap:2px 14px}
.op .cuts button{color:var(--muted);font-size:12.5px;padding:3px 0;border-bottom:1.5px solid transparent}
.op .cuts button[aria-pressed=true]{color:var(--ink);border-color:var(--ink)}
.op .li{display:grid;grid-template-columns:18px minmax(0,1fr) auto;gap:3px 10px;padding:9px 0;border-top:1px solid var(--line);align-items:baseline}
.op .li:first-of-type{border-top:0}
.op .li p{grid-column:2;color:var(--muted)}
.op .li b{font-weight:510}
.op .hb{display:grid;grid-template-columns:minmax(0,150px) minmax(40px,1fr) auto;gap:12px;align-items:center;min-height:30px}
.op .hb .t{height:10px;border-radius:var(--r-2xs);background:var(--bar);position:relative;min-width:2px;overflow:hidden}
.op .hb .t u{position:absolute;left:0;top:0;bottom:0;background:var(--accent)}
.op .hb .t.r{background:var(--bad-fill)}
.op .op-small{font:400 13px var(--font)}
.op .lead{font:400 26px/1.1 var(--display);margin:2px 0}
.op .chart{display:flex;align-items:flex-end;gap:3px;height:128px;border-bottom:1px solid var(--line2);margin-top:8px}
.op .chart i{flex:1;background:var(--bar);position:relative;border-radius:var(--r-2xs) var(--r-2xs) 0 0}
.op .chart i u{position:absolute;inset:auto 0 0;background:var(--accent);border-radius:var(--r-2xs) var(--r-2xs) 0 0}
.op .bkey{display:flex;gap:16px;font-size:12px;color:var(--muted);margin-top:8px;flex-wrap:wrap;background:none;box-shadow:none;padding:0;border:0}
.op .bkey .told{background:var(--accent)}
.op .bkey .lost{background:var(--bar)}
.op .bkey .seen{background:var(--path-violet)}
.op .bkey i{display:inline-block;width:10px;height:10px;border-radius:var(--r-2xs);margin-right:6px;vertical-align:-1px}
.op .runs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0 36px}
.op .runs button{display:grid;grid-template-columns:18px minmax(0,1fr) auto;gap:10px;align-items:baseline;padding:9px 0;border-top:1px solid var(--line);width:100%}
.op .runs button:hover b{color:var(--accent-ink);text-decoration:underline}
.op .runs b{font-weight:510}
.op .hbtn{display:block;width:100%}
.op .hbtn:hover .hb>span:first-child{color:var(--accent-ink);text-decoration:underline}
.op .says{margin:-6px 0 14px;color:var(--muted)}
.op .chg{display:grid;grid-template-columns:150px minmax(0,1fr) auto;gap:14px;padding:9px 0;border-top:1px solid var(--line);align-items:baseline}
.op .bnone{color:var(--muted);padding:10px 0}
.op .whole{display:flex;flex-wrap:wrap;gap:0 18px;margin-top:9px;font-size:13px}
.op .whole a{padding:3px 0;color:var(--accent-ink);font-weight:510;text-decoration:none}
.op .whole a:hover{text-decoration:underline}
@container (min-width:1340px){.op .pane{grid-template-columns:minmax(0,1fr) 340px;grid-template-rows:auto 1fr}.op .bside{grid-column:2;grid-row:1/3}.op .brest{grid-column:1}.op .base{grid-column:1/-1}.op .bside{border-top:1px solid var(--line2);padding-top:12px;margin:0}.op .bside .bpans{margin-top:0;grid-template-columns:1fr}.op .bside .bpan:first-child{border-top:0;padding-top:0}}
@container (max-width:640px){.op .g .bt{position:static}.op .g .bt:is(.u,.rest),.op .g.few .bt.s{box-shadow:none}.op .g thead .bt::before{content:none!important}}
@container (max-width:760px){.op .bpans{grid-template-columns:minmax(0,1fr)}.op .runs{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:640px){.op .say{font-size:25px}.op .g .nm{width:150px;min-width:150px}.op .g tr.p .who{padding-left:24px}.op .runs{grid-template-columns:1fr}.op .chg{grid-template-columns:minmax(0,1fr) auto}.op .chg .mut{grid-column:1/-1}.op .scope .fi{flex:1 1 100%;height:42px}.op .gridhead .legend{margin-left:0}.op .g tr.p :is(td,th){height:42px}.op .hb{grid-template-columns:minmax(0,120px) minmax(30px,1fr) auto}}
.op .g.d thead th{height:44px}
.op .g thead .day{min-width:19px;padding-bottom:8px;font-size:12px;color:var(--muted)}
.op .g td.bt,.op .g th.bt{white-space:nowrap}
.op .g .chev svg{display:block;margin:auto;transition:transform var(--d-1)}
.op .g .chev[aria-expanded=true] svg{transform:rotate(90deg)}
.op .lists{display:flex;flex-wrap:wrap;gap:6px}
.op .lists .chip b{font-weight:640;font-variant-numeric:tabular-nums}
@media (max-width:640px){.op .scope .chip{height:40px}.op .cuts button{min-width:24px}.op .g thead .day{min-width:25px}}
.cg-filters{display:flex;flex-wrap:wrap;align-items:end;gap:10px 14px;margin:18px 0 26px}
.cg-pick{display:grid;gap:4px;font-size:var(--fs-xs);color:var(--muted)}
.cg-pick .field{min-width:170px}
.cg-cols{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:44px}
.cg-cols h2{margin:0 0 4px;font:400 var(--fs-3xl)/1.1 var(--display);color:var(--ink)}
.cg-day h3{margin:18px 0 2px;font:var(--w-medium) var(--fs-xs)/1.4 var(--font);letter-spacing:var(--caps-track);text-transform:uppercase;color:var(--muted)}
.cg-list{list-style:none;margin:0;padding:0}
.cg-list li{display:grid;grid-template-columns:72px minmax(0,1fr) auto;gap:12px;align-items:baseline;padding:10px 0;border-top:1px solid var(--line);font-size:var(--fs-m);overflow-wrap:anywhere}
.cg-list time{font:400 var(--fs-xs)/1.4 var(--mono);color:var(--faint)}
.cg-list small{font-size:var(--fs-s);color:var(--muted)}
.cg-list li.bad small{color:var(--bad-ink)}
.cg-none{margin:12px 0;font-size:var(--fs-m);color:var(--muted)}
.cg-sub{margin:0 0 12px;font-size:var(--fs-s);color:var(--muted)}
@media (max-width:900px){.cg-cols{grid-template-columns:1fr}}
@media (max-width:720px){.cg-list li{grid-template-columns:56px minmax(0,1fr);gap:4px 10px}.cg-list li>.cg-undo{grid-column:2;justify-self:start}}
`;
