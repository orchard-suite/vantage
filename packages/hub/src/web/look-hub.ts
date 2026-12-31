/**
 * The Control room's look (VAN-5048): one page of hairlines, no cards. The
 * grid of who has what stands at the top, one row a person, the panels
 * beside and under it, and one side sheet for a person, a tool, or a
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
@media (max-width:640px){.osheet .acts .btn{min-height:0;position:relative}.osheet .acts .btn::after{content:"";position:absolute;inset:-7px -4px}.osheet>.in{padding:18px 16px 90px}.osheet h2{font-size:26px}.osheet .r{min-height:44px}.op .lnk,.op button{min-height:32px}.osheet .r a.lnk{display:flex;align-items:center}}
@media (prefers-reduced-motion:reduce){.osheet,.osheet::backdrop{transition:none}}
.op{container-type:inline-size}
.op .hd{display:flex;align-items:flex-start;gap:16px;justify-content:space-between;flex-wrap:wrap}
.op .say{font:400 30px/1.14 var(--display);letter-spacing:-.015em;max-width:760px;text-wrap:balance;flex:1 1 380px}
.op .say h1{font:inherit;letter-spacing:inherit;color:inherit}
.op .hd .rt{display:flex;gap:8px;flex:none}
.op .scope{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:12px 0;position:relative}
.op .scope .find-ic{flex:0 1 290px;min-width:200px;display:flex;align-items:center}
.op .scope .find-ic>svg{display:none}
.op .scope .fi{flex:1;min-width:0;height:32px;border:1px solid var(--line2);background:var(--panel)}
.op .scope .bt{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 11px;border:1px solid var(--line2);border-radius:var(--r-m);font-weight:510;color:var(--ink2);white-space:nowrap}
.op .scope .bt:is(:hover,[aria-expanded=true]){background:var(--hover)}
.op .scope .bt b{font-weight:590;color:var(--ink)}
.op-cols{max-height:min(420px,60vh);overflow:auto}
.op-cols .oui-item{outline:none}
.op-cols .oui-item-on:not(:hover,:focus-visible){background:none}
.op-cols .ck{flex:none;width:12px;color:var(--ok-fill)}
.op .scope .chip b{font-weight:590}
.op .scope .chip.on{border-color:var(--accent);background:var(--accent-soft);color:var(--accent-ink)}
.op .pane{display:grid;grid-template-columns:minmax(0,1fr);gap:0 36px}
.op .gridbox{min-width:0}
.op .wg{min-width:0;--oui-bg:var(--panel);--oui-head-bg:var(--bg)}
.op .wg .oui-scroll{max-height:max(420px,calc(100dvh - 276px));border-radius:var(--r-m);overscroll-behavior:contain}
.op .wg .oui-th{height:42px}
.op .wg .oui-pin-last{box-shadow:1px 0 0 var(--line2)}
.op .wg .hd-b{display:flex;align-items:flex-end;gap:3px;width:100%;height:42px;padding:0 8px 6px;font:510 12px/1.2 var(--font);color:var(--muted)}
.op .wg .hd-b:hover{background:var(--hover);color:var(--ink)}
.op .wg .hd-b.on{color:var(--ink)}
.op .wg .hd-b.lit{color:var(--accent-ink)}
.op .wg .oui-end .hd-b{justify-content:flex-end;text-align:right}
.op .wg :is(.oui-td,.oui-tf){display:flex;align-items:center;padding:0 8px;white-space:nowrap;overflow:hidden;font-size:13px}
.op .wg .oui-end:is(.oui-td,.oui-tf){justify-content:flex-end}
.op .wg :is(.oui-td,.oui-tf,.oui-th):first-child{padding-left:12px}
.op .wg .oui-th:first-child{padding-left:4px}
.op .wg :is(.oui-td,.oui-tf,.oui-th):has(>.edge){box-shadow:inset -1px 0 0 var(--line)}
.op .wg .oui-tf>span{margin:0}
.op .wg :is(.oui-td,.oui-tf):has(>.dy){padding:0 6px}
.op .wg .oui-foot{min-height:42px;font-weight:590;color:var(--ink)}
.op .wg .oui-group{border-bottom-color:var(--line)}
.op .wg .who{min-width:0;overflow:hidden;text-overflow:ellipsis;font-weight:510;color:var(--ink)}
.op .wg button.who:hover{color:var(--accent-ink);text-decoration:underline}
.op .wg .tag{flex:none;margin-left:7px;padding:0 6px;border-radius:var(--r-xs);font:510 11px/17px var(--font);background:var(--bad-bg);color:var(--bad-ink)}
.op .wg .tag.q{background:var(--sunken);color:var(--muted)}
.op .wg .dp{max-width:100%;overflow:hidden;text-overflow:ellipsis;padding:0 8px;border:1px solid var(--line2);border-radius:var(--r-pill);font:510 12px/20px var(--font);color:var(--ink2)}
.op .wg .dp:hover{border-color:var(--accent);color:var(--accent-ink)}
.op .wg .q{color:var(--muted);font-weight:400}
.op .wg .z{color:var(--faint);opacity:.8;font-weight:400}
.op .wg .gn{display:flex;align-items:center;min-width:0;color:var(--ink);cursor:pointer}
.op .wg .gn b{min-width:0;overflow:hidden;text-overflow:ellipsis;font-weight:590}
.op .wg .gn small{margin-left:5px;font-size:12px;color:var(--muted)}
.op .wg .cv{flex:none;margin:0 3px 0 -3px;color:var(--muted);transition:transform var(--d-1)}
.op .wg .cv.on{transform:rotate(90deg)}
.op .wg .t{display:block;width:100%;text-align:right;font-weight:inherit}
.op .wg button.t:hover{color:var(--accent-ink)}
.op .wg .sh{display:flex;gap:1px;height:4px;margin-top:4px;border-radius:var(--r-2xs);overflow:hidden;background:var(--line)}
.op .wg .sh i{flex:0 1 0}
.op .wg .sh .good{background:var(--ok-fill)}
.op .wg .sh .bad{background:var(--bad-fill)}
.op .wg .sh .rest{background:var(--bar)}
.op .wg .m{display:inline-flex;align-items:center;gap:4px;font-size:12.5px;color:var(--ink2)}
.op .wg .m svg{flex:none;color:var(--ok-fill)}
.op .wg .m.o,.op .wg .m.o svg{color:var(--faint)}
.op .wg .m.o{opacity:.8}
.op .wg .m.f{margin-right:-5px;padding:0 5px;border-radius:var(--r-s);font-weight:590;line-height:20px;background:var(--bad-bg);color:var(--bad-ink)}
.op .wg .m.f svg{color:var(--bad-fill)}
.op .wg .m.g{justify-content:center;width:20px;height:18px;border:1.5px dashed var(--warn-fill);border-radius:var(--r-s);font-weight:640;line-height:1;color:var(--warn-ink)}
.op .wg-key{display:flex;flex-wrap:wrap;align-items:center;gap:5px 18px;padding:9px 2px 0;font-size:12px;color:var(--muted)}
.op .wg-key>span{display:inline-flex;align-items:center;gap:7px}
.op .wg .wg-key .m{font-size:12px;margin:0}
.op .rl{font-size:12px;color:var(--ink2)}
.op .rl.owner{font-weight:640;color:var(--ink)}
.op .rl.read{color:var(--muted)}
.op .dy{flex:none;display:inline-block;width:15px;height:15px;border-radius:var(--r-xs);background:var(--line);vertical-align:-3px}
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
@container (max-width:760px){.op .bpans{grid-template-columns:minmax(0,1fr)}.op .runs{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:640px){.op .say{font-size:25px}.op .runs{grid-template-columns:1fr}.op .chg{grid-template-columns:minmax(0,1fr) auto}.op .chg .mut{grid-column:1/-1}.op .scope .fi{flex:1 1 100%;height:42px}.op .hb{grid-template-columns:minmax(0,120px) minmax(30px,1fr) auto}}
.op .lists{display:flex;flex-wrap:wrap;gap:6px;margin-left:auto}
.op .lists .chip b{font-weight:640;font-variant-numeric:tabular-nums}
@media (max-width:640px){.op .scope{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none}.op .scope>*,.op .scope .cuts>*{flex:none}.op .lists{flex-wrap:nowrap;margin:0}.op .scope .find-ic{display:inline-flex;border:1px solid var(--line2);border-radius:var(--r-m);background:var(--panel)}.op .scope .find-ic>svg{display:block}.op .scope .find-ic .fi{border:0;background:none}.op .scope .find-ic:focus-within{width:260px;padding-left:12px;border-color:var(--accent)}.op .scope .find-ic .fi:focus-within{outline:0;box-shadow:none}.op .scope :is(.chip,.bt){height:44px}.op .cuts button{min-width:24px}}
.phead:has(>.pacts>.cg-day-pick)>.pacts{flex-wrap:nowrap;gap:6px}
.phead:has(>.pacts>.cg-day-pick) .selbtn{padding-inline:9px}
.cg-day-pick{position:relative}
.cg-day-pick input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
.cg-day-pick:focus-within{box-shadow:var(--halo)}
.cg-cols{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:44px}
.cg-cols h2{margin:0 0 4px;font:400 var(--fs-3xl)/1.1 var(--display);color:var(--ink)}
.cg-cols h2 small{margin-left:10px;font:inherit;color:var(--muted)}
.cg-day h3{margin:18px 0 2px;font:var(--w-medium) var(--fs-xs)/1.4 var(--font);letter-spacing:var(--caps-track);text-transform:uppercase;color:var(--muted)}
.cg-list{list-style:none;margin:0;padding:0}
.cg-list li{display:grid;grid-template-columns:72px minmax(0,1fr) auto;gap:12px;align-items:baseline;padding:10px 0;border-top:1px solid var(--line);font-size:var(--fs-m);overflow-wrap:anywhere}
.cg-list time{font:400 var(--fs-xs)/1.4 var(--mono);color:var(--faint)}
.cg-list small{font-size:var(--fs-s);color:var(--muted)}
.cg-list li.bad small{color:var(--bad-ink)}
.cg-none{margin:12px 0;font-size:var(--fs-m);color:var(--muted)}
@media (max-width:900px){.cg-cols{grid-template-columns:1fr}}
@media (max-width:720px){.cg-list li{grid-template-columns:56px minmax(0,1fr);gap:4px 10px}.cg-list li>.cg-undo{grid-column:2;justify-self:start}}
`;
