/**
 * The one work list (the app's views/worklist/; VAN-5073), on Orchestrate
 * and on a space's own Work: the line on top, the views at the left, the
 * bar of filters, the rows as one grid, the menus, and what is picked at
 * the foot. Every name starts with `wl-`. The list measures its own room,
 * so a phone's look (`ph`) is a class it wears, wherever it is that narrow.
 */
export const WORKLIST_CSS = `
.main:has(>.wrap>.wl-page>.oz) .topbar:not(:has(.ctray-btn)){display:none}
.wl-page{position:relative;background:var(--panel);color:var(--ink);font-size:var(--fs-m);line-height:1.45}
.wl-page .oz{display:block;flex:none;background:none}
.wl-page .oz.st-here{display:inline-flex}
.wl-page>.alert{margin:12px 18px}
.wl-page>.none-here{margin:24px 18px}
.wl-line{display:flex;align-items:center;gap:12px;height:52px;flex:none;padding:0 18px;border-bottom:1px solid var(--line);background:var(--bg)}
.wl-line h1{margin:0;font:400 24px/1 var(--display);letter-spacing:0;color:var(--ink);white-space:nowrap}
.wl-line .q{color:var(--muted);font-size:var(--fs-s);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.wl-line .sp,.wl-tray .sp{flex:1}
.work-page>.wl-line{margin-inline:-24px}
.wrap>.work-page:first-child>.wl-line{margin-top:-24px}
.wl-looks{display:flex;gap:2px}
.wl-looks a{display:flex;align-items:center;gap:7px;height:32px;padding:0 11px;border-radius:var(--r-m);color:var(--muted);font:var(--w-medium) var(--fs-m)/1 var(--font);text-decoration:none}
.wl-looks a:hover{color:var(--ink)}
.wl-looks a[aria-current]{background:var(--raise);color:var(--ink)}

.wl{position:relative;flex:1;min-height:0;display:grid;grid-template:minmax(0,1fr)/248px minmax(0,1fr)}
.wl:is(.fold,.ph){grid-template-columns:minmax(0,1fr)}
.wl.open{grid-template-columns:248px minmax(0,1fr) 440px}
.wl.open:is(.fold,.ph){grid-template-columns:minmax(0,1fr) 440px}
.wl *,.wl ::before{box-sizing:border-box}
.wl-views{overflow:auto;padding:10px 10px 24px;background:var(--bg);border-right:1px solid var(--line)}
.wl-views h3{display:flex;align-items:center;gap:6px;margin:14px 8px 4px;font:var(--w-medium) var(--fs-s)/20px var(--font);letter-spacing:0;color:var(--muted)}
.wl-views h3:first-child{margin-top:2px}
.wl-views h3 .ib{margin-left:auto}
.wl-v{display:flex;align-items:baseline;gap:8px;width:100%;padding:6px 10px;border:1px solid transparent;border-radius:var(--r-m);background:none;color:var(--ink);font:var(--w-medium) var(--fs-m)/19px var(--font);text-align:left;cursor:pointer}
.wl-v i{margin-left:auto;font:400 var(--fs-s)/19px var(--font);color:var(--muted);font-variant-numeric:tabular-nums}
.wl-v:hover{background:var(--raise)}
.wl-v[aria-pressed=true]{background:var(--accent-soft);border-color:var(--accent)}
.wl-v.add{color:var(--muted)}
.wl-own{position:relative;display:block}
.wl-rm{position:absolute;right:4px;top:50%;translate:0 -50%;display:none;padding:5px;border:0;border-radius:var(--r-s);background:var(--raise);color:var(--muted);cursor:pointer}
.wl-rm:hover{color:var(--ink)}
.wl-own:is(:hover,:focus-within) .wl-rm{display:flex}

.wl-list{position:relative;min-width:0;min-height:0;display:flex;flex-direction:column;background:var(--panel)}
.wl-top{flex:none}
.wl-bar{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;padding:10px 14px;border-bottom:1px solid var(--line)}
.wl-says{flex:1 1 0;min-width:0;margin:0 4px 0 6px;color:var(--ink2);line-height:19px;text-wrap:pretty}
.wl.says .wl-says{order:9;flex:1 1 100%;margin:0 2px}
.wl .bad{color:var(--bad-ink)}
.wl-right{display:flex;gap:2px;margin-left:auto}
.wl-b,.wl-chip{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 10px;border:1px solid var(--line2);border-radius:var(--r-m);background:var(--raise);color:var(--ink);font:var(--w-medium) var(--fs-m)/1 var(--font);white-space:nowrap;cursor:pointer}
.wl-b svg,.wl-chip svg{flex:none}
.wl-b.g{border-color:transparent;background:none;color:var(--ink2)}
.wl-b.g:hover,.wl-b:is(.on,[aria-expanded=true]){background:var(--raise);color:var(--ink)}
.wl-chip{border-color:var(--accent);background:var(--accent-soft);color:var(--accent-ink)}
.wl-chip.has{gap:0;padding:0;overflow:hidden}
.wl-chip.has button{height:100%;border:0;background:none;color:inherit;font:inherit;cursor:pointer;padding:0 4px 0 10px}
.wl-chip.has .x{display:inline-flex;align-items:center;padding:0 9px 0 5px;opacity:.8}
.wl-chip.has .x:hover{opacity:1}

.wl-scroll{flex:1;min-height:0;overflow:auto;padding-bottom:70px}
.wl-grid{display:grid;align-content:start}
.wl-h,.wl-r,.wl-g,.wl-more,.wl-ask,.wl-empty{grid-column:1/-1}
.wl-h,.wl-r{display:grid;grid-template-columns:subgrid;align-items:center}
.wl-h{position:sticky;top:0;z-index:4;height:32px;background:var(--panel);border-bottom:1px solid var(--line);color:var(--muted);font:var(--w-medium) var(--fs-s)/1 var(--font)}
.wl-h>button,.wl-hs{display:flex;align-items:center;gap:4px;height:32px;padding:0 8px;border:0;background:none;color:inherit;font:inherit;white-space:nowrap}
.wl-h>button{cursor:pointer}
.wl-h>button:is(:hover,.on){color:var(--ink)}
.wl-g{position:sticky;top:32px;z-index:3;display:flex;align-items:center;gap:10px;min-height:40px;padding:0 14px;background:var(--sunken);border-bottom:1px solid var(--line);font-size:var(--fs-s);color:var(--muted)}
.wl-g .n{font:var(--w-medium) var(--fs-s)/1 var(--mono);color:var(--muted);white-space:nowrap}
.wl-g b{color:var(--ink);font:var(--w-strong) var(--fs-m)/1.4 var(--font)}
.wl-g .wl-day{flex:none}
.wl-g a{text-decoration:none}
.wl-g a:hover{color:var(--ink);text-decoration:underline}
.wl-g .ring{width:14px;height:14px;flex:none}
.wl-pill{display:inline-flex;align-items:center;gap:7px;height:24px;padding:0 10px;border:1px solid var(--line2);border-radius:var(--r-pill);font:var(--w-strong) var(--fs-s)/1 var(--font);color:var(--ink);white-space:nowrap}
.wl-pill:before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor}
.wl-pill.ready{background:var(--ok-bg);color:var(--ok-ink);border-color:var(--ok-line)}
.wl-pill.blocked{background:var(--warn-bg);color:var(--warn-ink);border-color:var(--warn-line)}
.wl-pill.moving{background:var(--accent-soft);color:var(--accent-ink);border-color:var(--accent)}
.wl-r{min-height:44px;padding:4px 0;border-bottom:1px solid var(--line);cursor:pointer}
.wl-r:hover{background:var(--raise)}
.wl-r.picked{background:color-mix(in srgb,var(--accent) 13%,transparent)}
.wl-r[aria-current]{background:var(--accent-soft);box-shadow:inset 2px 0 0 var(--accent)}
.wl-r:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.wl-r.before{box-shadow:inset 0 2px 0 var(--accent)}
.wl-r.after{box-shadow:inset 0 -2px 0 var(--accent)}
.wl-r>*{padding:0 8px;min-width:0}
.wl-r>.wl-box,.wl-h>.wl-box{display:flex;align-items:center;justify-content:center;width:42px;height:32px;padding:0 0 0 8px}
.wl-box button{width:100%;height:100%;display:flex;align-items:center;justify-content:center;padding:0;border:0;background:none;cursor:pointer}
.wl-box button:before{content:"";width:15px;height:15px;border:1.5px solid var(--muted);border-radius:var(--r-xs);opacity:.75}
.wl-box button[aria-checked=true]:before{background:var(--accent);border-color:var(--accent);opacity:1;box-shadow:inset 0 0 0 2px var(--panel)}
.wl-box button:disabled{cursor:default}
.wl-ring{display:flex;align-items:center}
.wl-grip{display:flex;align-items:center;gap:4px;color:var(--muted);font:var(--w-medium) var(--fs-s)/1 var(--mono)}
.wl-r[draggable=true] .wl-grip{cursor:grab}
.wl-k{color:var(--muted);font:400 var(--fs-s)/20px var(--mono);white-space:nowrap}
.wl-r .ls-ty{min-width:52px;font-family:var(--font);padding:0 6px;border-radius:var(--r-xs)}
.wl-r .wl-t{padding:5px 8px;color:var(--ink);line-height:19px;text-wrap:pretty;overflow-wrap:anywhere}
.wl-t a.t{color:inherit;text-decoration:none}
.wl-t small{display:block;color:var(--muted);font-size:var(--fs-s);line-height:17px}
.wl-t small .late{color:var(--bad-ink)}
.wl-c{color:var(--muted);font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wl-c.late{color:var(--bad-ink)}
.wl-c a{color:inherit}
.wl-c a:hover{color:var(--ink);text-decoration:underline}
.wl-r>.wl-e{display:flex;align-items:center;justify-content:flex-end;gap:10px;padding-right:14px;white-space:nowrap}
.wl-e .fr,.wl-after{color:var(--muted);font-size:var(--fs-s)}
.wl-r .ls-after{display:block;line-height:22px;max-width:170px;overflow:hidden;text-overflow:ellipsis}
.wl-after{max-width:140px;overflow:hidden;text-overflow:ellipsis}
/* Short of room, what a row waits on takes two lines, so its title keeps the width. */
.wl-grid.tight :is(.ls-after,.wl-after){max-width:112px;white-space:normal;line-height:17px}
.wl-grid.tight .ls-after{padding-block:2px;border-radius:var(--r-m);text-align:center}
.wl-grid.tight .ls-after a{display:inline;white-space:nowrap}
.wl-grid.tight .ls-after span{white-space:nowrap}
.wl-grid.loose .wl-r{min-height:56px}
.wl-ask{padding:12px 14px 12px 58px;border-bottom:1px solid var(--line);background:var(--raise);max-width:100%;min-width:0}
.wl-more{padding:10px 14px 12px 58px;border-bottom:1px solid var(--line)}
.wl-more button{padding:0;border:0;background:none;color:var(--accent-ink);font:inherit;cursor:pointer}
.wl-more button:hover,.wl-empty button:hover{text-decoration:underline}
.wl-empty{margin:0;padding:40px 24px;color:var(--muted);text-align:center}
.wl-empty button{padding:0;border:0;background:none;color:var(--accent-ink);font:inherit;cursor:pointer}
.wl-foot{display:grid;gap:8px;padding:12px 14px 12px 58px;line-height:1.5}
.wl-foot p{margin:0}
.wl-foot ul{margin:6px 0 0;padding-left:18px}

.wl-peek{min-width:0;min-height:0;overflow:auto;border-left:1px solid var(--line);background:var(--panel)}

.wl-pop{position:absolute;z-index:20;max-width:calc(100% - 16px);background:var(--panel);border:1px solid var(--line2);border-radius:var(--r-l);box-shadow:var(--shadow3);color:var(--ink);overflow:hidden}
.wl-pop:is(.wl-menu,.wl-disp){overflow:auto}
.wl-menu{width:240px;max-height:70vh;padding:6px 0}
.wl-menu.wl-views{padding:8px 10px;border:1px solid var(--line2);background:var(--panel)}
.wl-disp{width:330px;max-height:78vh;padding-bottom:8px}
.wl-opt{display:flex;align-items:center;gap:9px;width:100%;min-height:32px;padding:4px 12px;border:0;background:none;color:var(--ink);font:400 var(--fs-m)/18px var(--font);text-align:left;cursor:pointer}
.wl-opt:is(:hover,.on){background:var(--raise)}
.wl-opt:disabled{opacity:.5;cursor:default}
.wl-ow{min-width:0;overflow-wrap:anywhere}
.wl-ow small{display:block;color:var(--muted);font-size:var(--fs-s)}
.wl-opt>i{margin-left:auto;padding-left:12px;font-style:normal;color:var(--muted);font-size:var(--fs-s);white-space:nowrap}
.wl-opt .wl-go{margin-left:auto;color:var(--muted);flex:none}
.wl-opt.back{color:var(--ink2);font-weight:var(--w-medium)}
.wl-ck{display:flex;justify-content:center;width:14px;flex:none;color:var(--accent-ink)}
.wl-pop h4{margin:0;padding:10px 12px 4px;font:var(--w-medium) var(--fs-s)/18px var(--font);letter-spacing:0;color:var(--muted)}
.wl-pop hr{border:0;border-top:1px solid var(--line);margin:6px 0}
.wl-none{margin:0;padding:8px 12px;color:var(--muted);font-size:var(--fs-s)}
.wl-tx{padding:8px 12px}
.wl-tx p{margin:6px 0 0;font-size:var(--fs-s)}
.wl-tx.typed{display:flex;gap:6px}
.wl-tx.two{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.wl-tx label{display:grid;gap:4px;color:var(--muted);font-size:var(--fs-s)}
.wl-in{width:100%;min-width:0;height:34px;border:1px solid var(--line2);border-radius:var(--r-m);background:var(--bg);color:var(--ink);padding:0 10px;font:400 var(--fs-m)/1 var(--font)}
.wl-in::placeholder{color:var(--faint)}
.wl-filter{width:500px}
.wl-filter>.wl-tx{border-bottom:1px solid var(--line)}
.wl-two{display:grid;grid-template-columns:172px minmax(0,1fr);height:392px;max-height:calc(100dvh - 240px)}
.wl-two>div{overflow:auto;padding:6px 0}
.wl-two>div:first-child{border-right:1px solid var(--line)}
.wl-pills{display:flex;flex-wrap:wrap;gap:6px;padding:4px 12px 8px}
.wl-pills button{padding:5px 10px;border:1px solid var(--line2);border-radius:var(--r-pill);background:none;color:var(--muted);font:var(--w-medium) var(--fs-s)/16px var(--font);cursor:pointer}
.wl-pills button[aria-pressed=true]{background:var(--accent-soft);border-color:var(--accent);color:var(--accent-ink)}
.wl-seg{display:flex;gap:4px;padding:2px 12px 6px}
.wl-seg button{flex:1;height:30px;padding:0;border:1px solid var(--line);border-radius:var(--r-m);background:none;color:var(--ink2);font:400 var(--fs-m)/1 var(--font);cursor:pointer}
.wl-seg button[aria-pressed=true]{background:var(--raise);border-color:var(--line2);color:var(--ink)}

.wl-tray{position:absolute;left:14px;right:14px;bottom:14px;z-index:12;display:flex;align-items:center;gap:6px;padding:8px 8px 8px 14px;background:var(--raise);border:1px solid var(--line2);border-radius:var(--r-l);box-shadow:var(--shadow3);overflow:auto}
.wl-tray b{white-space:nowrap;margin-right:6px;color:var(--ink);font-weight:var(--w-strong)}
.wl-tray .btn{flex:none}
.wl-page:has(.wl-tray)>.oz-ts{bottom:76px}

.wl.over>.wl-peek{position:absolute;right:0;top:0;bottom:0;width:min(440px,100%);z-index:14;box-shadow:var(--shadow3)}

.ph .wl-bar{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;padding:8px 12px}
.ph .wl-bar>*{flex:none}
.ph :is(.wl-b,.wl-chip){height:44px}
.ph .wl-b.view{justify-content:space-between}
.ph .wl-b.view span{overflow:hidden;text-overflow:ellipsis}
.ph .wl-say{padding:8px 14px;border-bottom:1px solid var(--line);color:var(--ink2);line-height:19px}
.ph .wl-say p{margin:0}
.ph .wl-grid{grid-template-columns:auto auto minmax(0,1fr) auto}
.ph .wl-g{top:0;padding:4px 14px;flex-wrap:wrap}
.ph .wl-r{padding:9px 0}
.ph .wl-r>.wl-box{grid-column:1;grid-row:2;width:34px}
.ph .wl-grid:not(.picking) .wl-box{display:none}
.ph .wl-r>:is(.wl-ring,.wl-grip){grid-column:2;grid-row:2;padding:0 0 0 14px}
.ph .wl-r>.wl-k{grid-column:2/-1;grid-row:1;display:flex;align-items:center;gap:7px;padding-left:14px}
.ph .wl-k .ls-ty{flex:none}
.ph .wl-r>.wl-t{grid-column:3;grid-row:2;font-size:var(--fs-l);line-height:20px}
.ph .wl-r>.wl-e{grid-column:4;grid-row:2}
.ph .wl-r.under>.wl-e{grid-column:3;grid-row:3;justify-content:flex-start;padding-left:8px}
.ph .wl-r:is(.under,.noend)>.wl-t{grid-column:3/-1;padding-right:14px}
.ph .wl-e .btn{min-height:44px;padding:0 14px}
.ph .wl-e .fr{display:none}
.ph :is(.wl-more,.wl-foot,.wl-ask){padding-left:14px}
.ph.wl.open{grid-template-columns:minmax(0,1fr)}
.ph.open>.wl-list{display:none}
.ph .wl-peek{border:0}
.ph .wl-tray{left:8px;right:8px;bottom:8px}
.ph .wl-pop{top:auto;left:0;right:0;bottom:0;width:auto;max-width:none;max-height:72vh;overflow:auto;padding-bottom:12px;border-radius:var(--r-xl) var(--r-xl) 0 0}
.ph .wl-pop :is(.wl-opt,.wl-v){min-height:44px}
.ph .wl-pop .wl-v{align-items:center}
.ph .wl-two{grid-template-columns:132px minmax(0,1fr);height:52vh;max-height:none}
.ph .wl-pills button{padding:12px 14px}
.ph .wl-in{height:44px}
@media (max-width:700px){
.wl-page .oz.st-here,.st-here .oz-drop{position:static}
.st-here .oz-pop.wide{position:fixed;z-index:60;left:8px;right:8px;top:auto;bottom:calc(72px + env(safe-area-inset-bottom));width:auto}
.wl-line{padding:0 14px;gap:8px}
.wl-line .q,.wl-looks span{display:none}
.wl-looks a{min-width:44px;height:44px;justify-content:center}
.work-page>.wl-line{margin-inline:-16px}
.wrap>.work-page:first-child>.wl-line{margin-top:-20px}
.ph .wl-pop{position:fixed;z-index:60;padding-bottom:calc(12px + env(safe-area-inset-bottom))}
}
@media (max-width:640px){
.wl-page>.wl-line{position:absolute;z-index:38;top:-52px;left:52px;right:96px;padding:0;border:0;background:none;pointer-events:none}
.wl-line .wl-looks{pointer-events:auto}
.main:has(>.wrap>.wl-page>.wl-line) .crumb-ph b{visibility:hidden}
}
`;
