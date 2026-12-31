/**
 * Where to start, on Orchestrate (VAN-3180): the button in
 * Work's line of controls and what it opens, the sheet that says what an epic still needs, and the line for builders with
 * nothing to do, which Today draws too. The narrow rules come last.
 */
export const ORCHESTRATE_START_CSS = `
.dia{display:inline-block;flex:none;width:8px;height:8px;margin:0 2px;background:var(--ok-ink);transform:rotate(45deg)}
.wl-b.st-b{border-color:color-mix(in srgb,var(--ok-ink) 45%,transparent);background:none;color:var(--ok-ink)}
.wl-b.st-b:is(:hover,[aria-expanded=true]){background:var(--raise);color:var(--ok-ink)}
.st-b .n{min-width:18px;padding:3px 5px;border-radius:var(--r-pill);background:color-mix(in srgb,var(--ok-ink) 14%,transparent);font-size:var(--fs-xs);text-align:center;font-variant-numeric:tabular-nums}
.st-here .oz-pop.wide{width:min(440px,calc(100cqw - 32px))}
.st-here .strip{padding:14px;white-space:normal}
.st-here .strip :is(.oz-pop,.oz-pop.right){position:static;margin-top:8px;box-shadow:none;width:100%;max-width:none}
.oz .strip .k{color:var(--ink2)}
.oz .strip a:hover{text-decoration:underline;text-underline-offset:3px}
.oz .st-t{display:block;font:400 18px/1.25 var(--display);margin:1px 0 3px;overflow-wrap:anywhere}
.oz .strip p{margin:0}
.oz .strip ul{list-style:none;margin:8px 0 0;padding:0}
.oz .strip li{padding:7px 0;border-bottom:1px solid var(--line)}
.oz .strip li>*{display:block}
.oz .st-acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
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
.fbl.day{grid-template-columns:minmax(0,1fr)}
.fbl.day>div{padding:8px 14px}
.fbl.day>div>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fbl.day :is(b,small){display:inline}
.fbl.day b{margin-right:6px}
.oz .fbl{margin:0 var(--gap) 14px}
.oz .side .fbl{display:none;margin:8px 0 0}
@container main (max-width:700px){
.oz .side .fbl{display:grid}
}
@media (max-width:640px){
.fbl.day>div{padding:6px 12px}
.fbl.day :is(.dia,.fbl-w){display:none}
}
`;
