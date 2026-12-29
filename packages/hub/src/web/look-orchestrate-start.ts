/**
 * Where to start, on Orchestrate (VAN-3180): the strip over Work, the
 * sheet that says what an epic still needs, and the line for builders with
 * nothing to do, which Today draws too. The narrow rules come last.
 */
export const ORCHESTRATE_START_CSS = `
.dia{display:inline-block;flex:none;width:8px;height:8px;margin:0 2px;background:var(--ok-ink);transform:rotate(45deg)}
.oz .wkb:has(>.strip){grid-template-rows:auto auto minmax(0,1fr) auto}
.oz .strip{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:center;margin:12px 18px 0;padding:12px 14px;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--raise)}
.oz .strip.thin{padding:8px 14px}
.oz .strip .x{flex:1;min-width:0}
.oz .strip .k{color:var(--ink2)}
.oz .strip a:hover{text-decoration:underline;text-underline-offset:3px}
.oz .st-k{color:var(--muted);font-size:var(--fs-s)}
.oz .st-t{display:block;font:400 18px/1.25 var(--display);margin:1px 0 3px;overflow-wrap:anywhere}
.oz .strip p{margin:0}
.oz .strip ul{list-style:none;margin:8px 0 0;padding:0}
.oz .strip li{padding:7px 0;border-bottom:1px solid var(--line)}
.oz .strip li>*{display:block}
.oz .st-acts{display:flex;gap:8px;margin-top:12px}
.oz .st-foot{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:12px;flex-wrap:wrap}
.oz .btn.st-fold[aria-expanded=true]:not(:hover){background:none}
.oz .st-fold[aria-expanded=true] svg{transform:rotate(180deg)}
.oz .strip:has(li)>:is(.dia,.st-fold){align-self:flex-start}
.oz .strip:has(li)>.dia{margin-top:6px}
.oz .st-ask{order:9;flex:1 1 100%}
.need{display:grid;gap:10px;padding:14px;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--raise)}
.need h4{margin:0;font:400 20px/1.2 var(--display);color:var(--ink);overflow-wrap:anywhere}
.need ul{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:5px 12px;margin:0;padding:0;list-style:none;color:var(--ink2)}
.need li{display:grid;grid-template-columns:subgrid;grid-column:1/-1}
.need .k{font:12px/1.6 var(--mono);color:var(--muted)}
.need .r{display:flex;gap:8px;flex-wrap:wrap}
.need p{margin:0;color:var(--muted);font-size:var(--fs-s)}
.oz .np.from{max-height:calc(100dvh - 130px);grid-template-rows:auto auto minmax(80px,1fr) auto}
.oz .np.from>.r{flex-wrap:nowrap}
.oz .np.from>.r>b{font:400 22px/1 var(--display)}
.oz .np.from>.r>.m{flex:1}
.oz .np.from>.r>.m.n{flex:none}
.oz .np.from .oz-find{flex:1;min-width:0}
.eps{overflow:auto;margin:0 -16px;min-height:0}
.eps h4{margin:0;padding:12px 16px 6px;font:var(--w-medium) var(--fs-m)/1.3 var(--font);color:var(--ink)}
.eps h4 i{font-style:normal;font-weight:400;color:var(--muted);margin-left:4px}
.eps .ep{display:flex;align-items:center;gap:10px;width:100%;padding:9px 16px;border:0;border-bottom:1px solid var(--line);background:none;color:var(--ink);font:inherit;text-align:left}
.eps button.ep{cursor:pointer}
.eps button.ep:hover{background:var(--hover)}
.eps .ep.on{background:var(--accent-soft)}
.eps .t{flex:1;min-width:0;overflow-wrap:anywhere}
.eps small{display:block;color:var(--muted);font-size:var(--fs-s);margin-top:2px}
.oz .np.from .need{margin:0 -16px -16px;border-width:1px 0 0;border-radius:0 0 var(--r-l) var(--r-l)}
.fbl{display:grid;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--raise);margin:0 0 12px;color:var(--ink)}
.fbl>div{display:flex;align-items:center;gap:12px;padding:12px 14px}
.fbl>div+div{border-top:1px solid var(--line)}
.fbl>div>span{flex:1;min-width:0}
.fbl b{display:block;font-weight:var(--w-medium)}
.fbl small{display:block;color:var(--muted);font-size:var(--fs-s);overflow-wrap:anywhere}
.fbl .dia.no{visibility:hidden}
.oz .fbl{margin:0 var(--gap) 14px}
.oz .side .fbl{display:none;margin:8px 0 0}
@container main (max-width:700px){
.oz .side .fbl{display:grid}
.oz .strip{margin:12px 12px 0;gap:8px 12px}
.oz .strip:not(.thin){display:grid;grid-template-columns:auto minmax(0,1fr) auto}
.oz .strip:not(.thin)>.x{grid-area:1/1/2/4}
.oz .strip:not(.thin)>.dia{grid-area:1/1;align-self:start;margin-top:6px;z-index:1}
.oz .strip:not(.thin)>.st-fold{grid-area:1/3;align-self:start;margin:-12px -10px 0 0;z-index:1}
.oz .strip:not(.thin)>.btn.p{grid-area:2/1/3/4;justify-self:start}
.oz .strip:not(.thin)>.st-ask{grid-column:1/-1}
.oz .strip:not(.thin) .st-k{padding-left:20px;color:var(--ok-ink);font-weight:var(--w-medium)}
.oz .strip:not(.thin) .st-t{font-size:19px;margin:7px 0 5px}
}
`;
