/**
 * The parts of a plan that more than one page draws (VAN-3211): the panel
 * that names what a row waits on (the app's plan-waits.tsx), a finished
 * plan's review (sprint-review.tsx), and a running plan as one line on
 * Today and a space's Overview (sprint-lines.tsx). Orchestrate around them
 * is look-orchestrate.ts. The narrow rules come last, so they win.
 */
export const PLAN_CSS = `
.pl-key{font-family:var(--mono);font-size:var(--fs-s);color:var(--muted);text-decoration:none}
.pl-key:hover{text-decoration:underline;text-underline-offset:3px}
.pl-w{display:flex;flex-direction:column;gap:8px;padding:10px 14px 12px 76px;background:var(--bg);border-bottom:1px solid var(--line);font-size:12.5px}
.pl-wr{display:grid;grid-template-columns:64px minmax(0,1fr) auto;gap:10px;align-items:start}
.pl-wt{font-weight:var(--w-medium);color:var(--ink)}
.pl-wy,.pl-wn{color:var(--muted)}
.pl-wo{color:var(--warn-ink)}
.pl-wa{display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end}
.pl-ws{align-self:flex-start;width:auto;max-width:100%;height:28px;font-size:12.5px}
.sz-right{font-weight:400;color:var(--faint);font-size:var(--fs-s)}
.sz-blk{padding:10px 12px;border-top:1px solid var(--line);display:grid;gap:8px}
.sz-blk h4{margin:0;font-size:12.5px;color:var(--muted);font-weight:var(--w-strong)}
.sz-time{display:flex;height:10px;border-radius:var(--r-xs);overflow:hidden;gap:2px}
.sz-time span{display:block}
.sz-lg{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:12.5px;color:var(--muted)}
.sz-lg>span{display:inline-flex;align-items:center;gap:5px}
.sc{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:20px 28px}
.sc.one{grid-template-columns:minmax(0,1fr)}
.sc section{display:grid;gap:8px;align-content:start;min-width:0}
.sc h4{margin:0;font-size:12.5px;color:var(--muted);font-weight:var(--w-strong)}
.sc p{margin:0;font-size:12.5px;color:var(--muted)}
.oz .sc .ch{display:flex;border:0;padding:0}
.oz .sc-fold{margin:0 var(--gap)}
.oz .sc-fold .sc{padding:2px 0 18px}
.sz-oc{font-size:var(--fs-s);margin-right:6px}
.wkg-dot{display:inline-block;width:8px;height:8px;border-radius:50%;flex:none;background:var(--c)}
.wkg-grp{border-top:1px solid var(--line);padding:8px 12px 10px}
.wkg-grp>h3{margin:0 0 6px;font-size:var(--fs-m);font-weight:var(--w-strong);display:flex;align-items:center;gap:7px;color:var(--c)}
.wkg-grp>h3 .kc{color:var(--muted);font-weight:var(--w-medium)}
.wkg-grp>h3 .sp{flex:1}
.wkg-none{color:var(--faint);font-size:12.5px}
.wkg-more{color:var(--accent-ink);font-size:12.5px;padding:4px 0 0;display:inline-block;background:none;border:0;cursor:pointer;font-family:inherit}
.wkg-il{display:grid;grid-template-columns:minmax(0,1fr);gap:2px 10px;padding:7px 0;border-top:1px solid var(--line)}
.wkg-il:first-of-type{border-top:0}
.wkg-il .nm{font-weight:var(--w-medium);overflow-wrap:anywhere;color:var(--ink);text-decoration:none}
.wkg-il a.nm:hover{text-decoration:underline;text-underline-offset:3px}
.wkg-il .m{font-size:12.5px;color:var(--muted)}
.spl-box{display:grid;gap:8px;min-width:0;scroll-margin-top:16px}
.spl{display:grid;gap:6px;margin:0}
.spl-l{display:flex;align-items:center;gap:8px 14px;flex-wrap:wrap;padding:9px 12px;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--raise);font-size:var(--fs-m);color:var(--ink2);text-decoration:none}
.spl-l:hover{border-color:var(--line);background:var(--hover)}
.spl-l .nm,.spl-l>b{color:var(--ink);font-weight:var(--w-strong)}
.spl-l .lead{color:var(--group-you)}
.spl-l .lead b{color:inherit;font-weight:var(--w-strong)}
.spl-l .go{margin-left:auto;color:var(--accent-ink)}
.spl-mini{display:flex;gap:2px;width:72px;height:6px;border-radius:var(--r-xs);overflow:hidden}
.spl-mini span{display:block}
.spl-more{font-size:var(--fs-s);color:var(--muted)}
@container main (max-width:700px){
.sc{grid-template-columns:minmax(0,1fr)}
.pl-wr{grid-template-columns:minmax(0,1fr)}
.pl-wa{justify-content:flex-start}
}
@media (max-width:720px){
.spl-l .go{margin-left:0}
}
`;
