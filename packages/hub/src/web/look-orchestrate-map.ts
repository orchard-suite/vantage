/**
 * Orchestrate's map and List (the app's orchestrate-map.tsx,
 * orchestrate-list.tsx, and orchestrate-panel.tsx; VAN-3180, VAN-5044
 * point 4): the control row they share, the regions and tiles of the map
 * with its key, the List's headings and rows, and the panel beside them,
 * which is a sheet from the bottom on a phone. The five states take their
 * colors from the tokens (`--group-*`); the words of one are its color
 * mixed toward the ink, so they read on any tile. The narrow rules come
 * last, so they win.
 */
const said = (scope: string, you: number, building: number, waiting: number, ready: number): string =>
  [
    ['you', `var(--group-you) ${you}%`],
    ['building', `var(--group-building) ${building}%`],
    ['bad', `var(--group-waiting) ${waiting}%`],
    ['watch', `var(--group-ready) ${ready}%`],
  ]
    .map(([k, c]) => `${scope} .is-${k}{color:color-mix(in srgb,${c},var(--ink));font-weight:600}`)
    .join('\n');

export const ORCHESTRATE_MAP_CSS = `
.om-main{min-width:0}
.om-main>.oz-board,.om-wait{margin-top:14px}
.om-main>.oz-board:only-child{margin-top:0}
.om-wait,.om-none{margin:14px 0 0;font-size:13px;color:var(--muted)}
${said('.om-list', 72, 72, 76, 76)}
${said('.om-tray', 72, 72, 76, 76)}
${said('.om-map', 50, 55, 42, 76)}
.om-list .is-link{color:var(--accent-ink);font-weight:600}
.om-map .is-link{color:color-mix(in srgb,var(--accent-ink) 70%,var(--ink));font-weight:600}
.om-ctl{display:flex;align-items:center;gap:8px 14px;flex-wrap:wrap;margin:2px 0 10px;font-size:13px;color:var(--muted)}
.om-ctl .g{display:inline-flex;align-items:center;gap:8px}
.om-ctl .oz-seg :is(a,button){padding:4px 11px;min-height:28px;display:inline-flex;align-items:center;font-size:13px;box-sizing:border-box}
.om-ctl .sp{flex:1 1 0}
.om-ctl .ph{display:none}
.om-fil{display:inline-flex;align-items:center;gap:7px;height:30px;min-width:150px;padding:0 11px;border:1px solid var(--line2);border-radius:var(--r-s);background:none;color:var(--muted);font:400 13px/1 var(--font);cursor:pointer;box-sizing:border-box}
.om-fil:hover{color:var(--ink)}
.om-main>.work-bar{margin:0 0 10px}
.om-hid{display:flex;flex-wrap:wrap;gap:6px 8px;align-items:center;margin:0 0 10px;font-size:12.5px;color:var(--muted)}
.om-hid button{min-height:24px;padding:3px 10px;border:1px dashed var(--line2);border-radius:var(--r-pill);background:none;color:var(--ink2);font:inherit;cursor:pointer}
.om-hid i{font-style:normal;font-weight:600;color:color-mix(in srgb,var(--group-you) 72%,var(--ink))}
.om-hid button.on{border-style:solid;border-color:var(--accent);color:var(--accent-ink);background:var(--accent-soft)}
.om-map{position:relative;height:590px;overflow:hidden}
.om-map>.om-none{padding:14px}
.om-rl{position:absolute;height:25px;box-sizing:border-box;padding:1px 0 0 3px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-size:12px;line-height:23px;color:var(--muted)}
.om-rl :is(a,b){margin-right:7px;font:400 17px/20px var(--display);color:var(--ink)}
.om-rl a{padding:1px 0}
.om-rl a:hover{color:var(--accent-ink)}
.om-t{position:absolute;box-sizing:border-box;border:1.5px solid var(--bg);border-radius:var(--r-s);background:var(--tile);overflow:hidden;color:var(--ink)}
.om-t.loose{background-image:repeating-linear-gradient(135deg,var(--stripe) 0 4px,transparent 4px 9px)}
.om-t.pick{box-shadow:inset 0 0 0 2px var(--accent)}
.om-t[data-dim]{opacity:.4}
.om-t .go{position:absolute;inset:0;touch-action:manipulation;-webkit-touch-callout:none}
.om-t .go:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.om-t .in{position:relative;padding:6px 8px 0;box-sizing:border-box;overflow:hidden;pointer-events:none}
.om-t .n{display:block;font-weight:600;font-size:12.5px;line-height:1.2}
.om-t.xl .n{padding-right:44px;font-size:15px}
.om-t.s .in{padding:4px 5px 0}
.om-t:is(.s,[data-tight]) .n{font-weight:500;font-size:12px;line-height:1.12}
.om-t.pick .n{padding-right:28px}
.om-t .f{display:flex;flex-wrap:wrap;gap:1px 8px;margin-top:3px;font-size:12px;line-height:1.35;color:var(--ink2)}
.om-t.xl .f{margin-top:8px;font-size:12.5px}
.om-t .f.all{display:grid;grid-template-columns:auto 1fr;gap:2px 12px}
.om-t .f.all>span{display:grid;grid-template-columns:subgrid;grid-column:1/-1}
.om-t [hidden]{display:none!important}
.om-t .sb{position:absolute;left:0;right:0;bottom:0;height:5px;display:flex;gap:1px;pointer-events:none}
.om-t .sb .ready{opacity:.45}
.om-t .sb .aside{opacity:.3}
.om-t.fill :is(.n,.f,.f *){color:var(--on-fill)}
.om-t .ac{position:absolute;right:5px;top:5px;display:none;gap:3px}
.om-t:is(:hover,:focus-within,.pick) .ac{display:flex}
.om-t.pick:not(:hover,:focus-within) .ac button:last-child{display:none}
.om-t .ac button{display:grid;place-items:center;width:24px;height:24px;padding:0;border:1px solid var(--line2);border-radius:var(--r-s);background:var(--panel);color:var(--ink);cursor:pointer}
.om-t .ac button[aria-pressed=true]{border-color:transparent;background:var(--accent);color:var(--on-accent)}
.om-map>svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.om-map>svg .on{--l:var(--group-waiting)}
.om-map>svg .by{--l:var(--accent)}
.om-map>svg .line{fill:none;stroke:var(--l);stroke-width:2.2}
.om-map>svg :is(circle,marker path){fill:var(--l)}
.om-key{display:flex;flex-wrap:wrap;gap:4px 14px;padding:10px 2px 0;font-size:12.5px;color:var(--muted)}
.om-key i{display:inline-block;width:10px;height:10px;margin-right:6px;border-radius:var(--r-2xs);vertical-align:-1px}
.om-key .hold{display:none}
@media (hover:none){.om-key .hold{display:inline}}
.om-list{border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);overflow:hidden}
.om-list>.om-none{margin:0;padding:12px 14px}
.om-gu{display:flex;align-items:baseline;gap:9px;margin:0;padding:13px 14px 7px;border-top:1px solid var(--line);font:400 19px/1.1 var(--display);color:var(--ink)}
.om-gr:first-child>.om-gu,.om-gr:first-child>section:first-child>.om-gh{border-top:0}
.om-n{font:400 12px/1 var(--mono);color:var(--muted)}
.om-gh{display:flex;align-items:center;gap:9px;padding:9px 14px;border-top:1px solid var(--line);background:var(--sunken);font-size:13px;color:var(--muted)}
.om-gh b{font-weight:600;color:var(--ink)}
.om-gh b.you{color:color-mix(in srgb,var(--group-you) 72%,var(--ink))}
.om-gh .hn{min-width:0}
.om-gh .sp{flex:1}
.om-gh .btn{flex:none}
.om-list .go{flex:none;margin:-3px 0;padding:3px 0;border:0;background:none;color:var(--accent-ink);font:inherit;white-space:nowrap;cursor:pointer}
.om-list .go:hover{text-decoration:underline;text-underline-offset:3px}
.om-rv{margin:0;padding:9px 14px;border-top:1px solid var(--line);font-size:13px;color:var(--ink2)}
.om-ck{position:relative;flex:none;display:grid;place-items:center;width:15px;height:15px;padding:0;border:1.5px solid var(--line2);border-radius:var(--r-xs);background:none;box-sizing:border-box;cursor:pointer}
.om-ck::before{content:"";position:absolute;inset:-8px}
.om-ck.off{visibility:hidden}
.om-ck[aria-checked=true]{border-color:var(--accent);background:var(--accent);color:var(--on-accent)}
.om-ck[aria-checked=mixed]{border-color:var(--accent);background:linear-gradient(var(--accent),var(--accent)) center/7px 2px no-repeat}
.om-row{position:relative;display:grid;grid-template-columns:15px 9px minmax(0,1fr) auto 132px 26px;align-items:center;gap:0 11px;padding:8px 14px;border-top:1px solid var(--line);font-size:13.5px;line-height:1.38}
.om-row:hover{background:var(--hover)}
.om-row.pick{background:var(--accent-soft)}
.om-row .d{width:9px;height:9px;border-radius:50%}
.om-row .d.ready{opacity:.75}
.om-row .t{min-width:0;text-wrap:pretty}
.om-row .t .key{margin-right:8px;font:500 12px/1 var(--mono);color:var(--muted);white-space:nowrap}
.om-row .t a{color:var(--ink)}
.om-row .t a::after{content:"";position:absolute;inset:0}
.om-row .t a:focus-visible{outline:none}
.om-row:has(.t a:focus-visible){outline:2px solid var(--accent);outline-offset:-2px}
.om-row :is(.om-ck,a.ep){z-index:1}
.om-row a.ep{position:relative}
.om-row .fx{display:flex;gap:4px 10px;justify-content:flex-end;font-size:12.5px;color:var(--muted);white-space:nowrap}
.om-row .ep{font-size:12.5px;line-height:1.25;color:var(--muted)}
.om-row a.ep:hover{color:var(--accent-ink)}
.om-row .z{font:500 12px/1 var(--mono);color:var(--muted);text-align:right}
.om-more{display:block;width:100%;padding:9px 14px;border:0;border-top:1px solid var(--line);background:none;text-align:left;font:400 13px/1.38 var(--font);color:var(--muted);box-sizing:border-box;cursor:pointer}
.om-more:hover{background:var(--hover)}
.om-more b{font-weight:500;color:var(--accent-ink)}
.om-pf{display:flex;align-items:center;gap:12px;width:100%;padding:11px 14px;border:0;border-top:1px solid var(--line);background:none;font:400 13px/1.3 var(--font);color:var(--muted);text-align:left;box-sizing:border-box;cursor:pointer}
.om-pf:hover{background:var(--hover)}
.om-pf[aria-expanded=true]{background:var(--sunken)}
.om-pf .ch{flex:none;transform:rotate(-90deg)}
.om-pf[aria-expanded=true] .ch{transform:none}
.om-pf b{min-width:96px;font-size:14px;font-weight:600;color:var(--ink)}
.om-pf .c{display:flex;flex-wrap:wrap;gap:4px 12px}
.om-pf .c i{font-style:normal}
.om-sk{display:grid;gap:12px;padding:12px 14px;border-top:1px solid var(--line)}
.om-sk i{display:block;height:10px;border-radius:var(--r-pill);background:var(--raise)}
.om-sk i:first-child{width:70%}
.om-sk i:last-child{width:55%}
.om-tray{position:sticky;top:12px;min-width:0;max-height:calc(100vh - 90px);overflow:auto;padding:14px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);font-size:13px;color:var(--ink2);box-sizing:border-box}
.om-tray h3{margin:0 0 2px;font:400 21px/1.2 var(--display);color:var(--ink);overflow-wrap:anywhere}
.om-tray h3 .x{float:right;margin-left:10px;padding:0;border:0;background:none;font:400 13px/24px var(--font);color:var(--accent-ink);cursor:pointer}
.om-tray .sub{margin:0 0 12px;color:var(--muted)}
.om-tray .sub.rest{margin:10px 0 0}
.om-tray dl{display:grid;grid-template-columns:auto 1fr;gap:7px 12px;margin:0 0 14px}
.om-tray dt{color:var(--muted)}
.om-tray dd{margin:0}
.om-tray dd:not(.is-you){color:var(--ink)}
.om-tray .pr{display:flex;width:100%;height:38px;justify-content:center;align-items:center;border:0;border-radius:var(--r-m);background:var(--accent);color:var(--on-accent);font:600 14px/1 var(--font);cursor:pointer}
.om-tray .pr:disabled{background:var(--raise);color:var(--muted);cursor:default}
.om-tray .pr-anchor{position:static;margin-top:8px}
.om-tray .pr-pop{position:static;width:auto;max-width:none;margin:0}
.om-tray ol{margin:0;padding:0;list-style:none}
.om-li{display:grid;grid-template-columns:20px 1fr;gap:2px 8px;padding:9px 0;border-top:1px solid var(--line)}
.om-li i{width:18px;height:18px;border-radius:50%;background:var(--accent);color:var(--on-accent);font:600 11px/18px var(--font);text-align:center}
.om-li b{font-weight:500;color:var(--ink)}
.om-li span{grid-column:2;font-size:12.5px;color:var(--muted)}
.om-acts{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-top:8px}
.om-acts button{height:34px;border:1px solid var(--line2);border-radius:var(--r-m);background:none;color:var(--ink);font:500 13px/1 var(--font);cursor:pointer}
.om-acts button:hover{background:var(--hover)}
.om-acts button:disabled{color:var(--faint);cursor:default}
.om-acts button[aria-expanded=true]{border-color:var(--accent);background:var(--accent-soft)}
.om-acts button:last-child{grid-column:1/-1}
.om-form{display:grid;gap:8px;margin-top:8px;padding-top:10px;border-top:1px solid var(--line)}
.om-form>.btn,.om-form>.select{justify-self:start}
.om-form :is(p,label){margin:0;font-size:12.5px;color:var(--muted)}
.om-form label{display:grid;gap:4px}
.om-form .field{width:100%;box-sizing:border-box}
.om-form .to{display:flex;flex-wrap:wrap;gap:6px}
.om-form .wb-pop{padding:0}
.om-form .wb-grab{display:none}
.om-said{margin:8px 0 0;font-size:12.5px;color:var(--ink2);overflow-wrap:anywhere}
.oz.few :is(.om-ctl,.om-list){max-width:920px}
.oz.few .oz-cmd{grid-template-columns:minmax(0,1fr)}
.oz.few .om-row{grid-template-columns:15px 9px minmax(0,1fr) auto auto}
@media (max-width:1100px){
.om-tray{position:static;max-height:none}
.om-tray:not(.idle){position:sticky;top:auto;bottom:12px;z-index:5;max-height:60vh;box-shadow:var(--shadow3)}
.om-acts{grid-template-columns:repeat(4,1fr)}
.om-acts button:last-child{grid-column:auto}
}
@media (max-width:820px){
.om-ctl{gap:8px}
.om-ctl .g{display:none}
.om-ctl .ph{display:inline-flex;gap:8px}
.om-ctl .ph .selbtn{height:36px;min-height:36px;padding:0 12px;gap:6px;border-radius:var(--r-m);color:var(--muted);font-size:13px}
.om-ctl .ph .selbtn b{font-weight:500;color:var(--ink)}
.om-fil{flex:0 0 38px;min-width:0;height:36px;padding:0;justify-content:center}
.om-fil>span{display:none}
.om-fil.wide{flex:1;padding:0 12px;justify-content:flex-start}
.om-fil.wide>span{display:inline}
.om-map{height:520px}
.om-t .ac button{width:44px;height:44px}
.om-row{grid-template-columns:18px 9px minmax(0,1fr) auto;gap:4px 10px;padding:11px 12px}
.om-row .ep,.om-row .t .key{display:none}
.om-row .fx{grid-column:3;grid-row:2;justify-content:flex-start;flex-wrap:wrap}
.om-row .z{grid-column:4;grid-row:1}
.om-ck{width:18px;height:18px}
.om-ck::before{inset:-10px}
.om-gh{flex-wrap:wrap;padding:10px 12px}
.om-gh .hn{flex-basis:100%;order:5}
.oz.few .om-row{grid-template-columns:18px 9px minmax(0,1fr) auto}
.oz-cmd:has(>.om-tray){grid-template-columns:minmax(0,1fr)}
.om-tray.idle{display:none}
.om-tray:not(.idle){position:fixed;left:0;right:0;bottom:calc(61px + env(safe-area-inset-bottom));top:auto;z-index:40;max-height:62vh;padding:14px 16px;border-width:1px 0 0;border-radius:var(--r-xl) var(--r-xl) 0 0;background:var(--raise);box-shadow:var(--shadow3)}
.om-tray dl{gap:4px 12px;margin-bottom:12px}
.om-acts button{padding:0 2px;font-size:12px}
.oz:has(>.oz-cmd>.om-tray:not(.idle)){padding-bottom:46vh}
}
`;
