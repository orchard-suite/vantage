/**
 * The five groups as Orchestrate draws them (the app's work-groups.tsx):
 * a bar of each group's share and its counts, a group's section with its
 * colored name, and an item's line with its key, its size, its one act,
 * and its line under the title. A sprint, an epic, and a program use the
 * same parts. Each group's color is its token (`--group-*`). The narrow
 * rules come last, so they win.
 */
export const WORK_GROUPS_CSS = `
.spl{display:grid;gap:6px;margin:0 0 12px}
.spl-l{display:flex;align-items:center;gap:8px 14px;flex-wrap:wrap;padding:9px 12px;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--raise);font-size:var(--fs-m);color:var(--ink2);text-decoration:none}
.spl-l:hover{border-color:var(--line);background:var(--hover)}
.spl-l .nm,.spl-l>b{color:var(--ink);font-weight:var(--w-strong)}
.spl-l .lead{color:var(--group-you)}
.spl-l .lead b{color:inherit;font-weight:var(--w-strong)}
.spl-l .go{margin-left:auto;color:var(--accent-ink)}
.spl-mini{display:flex;gap:2px;width:72px;height:6px;border-radius:var(--r-xs);overflow:hidden}
.spl-mini span{display:block}
.spl-more{font-size:var(--fs-s);color:var(--muted)}
.wkg-stk{display:flex;gap:2px;height:8px;border-radius:var(--r-xs);overflow:hidden}
.wkg-stk span{display:block}
.wkg-gs{display:flex;flex-wrap:wrap;align-items:center;gap:4px 14px;font-size:var(--fs-m);color:var(--ink2)}
.wkg-gs>span{display:inline-flex;align-items:center;gap:5px}
.wkg-gs b{color:var(--ink);font-weight:var(--w-strong)}
.wkg-gs .lead{color:var(--group-you)}
.wkg-gs .tot{color:var(--faint)}
.wkg-dot{display:inline-block;width:8px;height:8px;border-radius:50%;flex:none;background:var(--c)}
.wkg-grp{border-top:1px solid var(--line);padding:8px 12px 10px}
.wkg-grp>h3{margin:0 0 6px;font-size:var(--fs-m);font-weight:var(--w-strong);display:flex;align-items:center;gap:7px;color:var(--c)}
.wkg-grp>h3 .kc{color:var(--muted);font-weight:var(--w-medium)}
.wkg-grp>h3 .sp{flex:1}
.wkg-grp>h3 .right{color:var(--faint);font-weight:400}
.wkg-none{color:var(--faint);font-size:12.5px}
.wkg-more{color:var(--accent-ink);font-size:12.5px;padding:4px 0 0;display:inline-block;background:none;border:0;cursor:pointer;font-family:inherit}
.wkg-il{display:grid;grid-template-columns:minmax(0,1fr) 34px 84px;gap:2px 10px;align-items:center;padding:7px 0;border-top:1px solid var(--line)}
.wkg-il:first-of-type{border-top:0}
.wkg-il>*{min-width:0}
.wkg-il .nm{font-weight:var(--w-medium);overflow-wrap:anywhere;color:var(--ink);text-decoration:none}
.wkg-il a.nm:hover{text-decoration:underline;text-underline-offset:3px}
.wkg-il .k2{font:12px var(--mono);color:var(--faint);margin-right:6px}
.wkg-il .num{display:inline-grid;place-items:center;min-width:18px;height:18px;padding:0 4px;margin-right:4px;border-radius:var(--r-pill);font-size:var(--fs-s);font-weight:var(--w-strong);color:var(--faint);box-shadow:inset 0 0 0 1px var(--line2);vertical-align:1px}
.wkg-il .tee{justify-self:start;font-size:var(--fs-s);color:var(--muted);border:1px solid var(--line2);border-radius:var(--r-xs);padding:0 5px}
.wkg-il>.btn,.wkg-il>.wkg-act{justify-self:end}
.wkg-il .m{grid-column:1;font-size:12.5px;color:var(--muted)}
.wkg-il .m .you{color:var(--group-you)}
.wkg-il .m .wait{color:var(--group-waiting)}
.wkg-il .m .link{background:none;border:0;padding:0;color:var(--accent-ink);font:inherit;cursor:pointer}
.wkg-il.drag{cursor:grab}
.wkg-il.wkg-before{box-shadow:inset 0 2px 0 var(--accent)}
.wkg-il.wkg-after{box-shadow:inset 0 -2px 0 var(--accent)}
.wkg-loose{display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:var(--fs-m);color:var(--ink2);padding:9px 12px;border-top:1px solid var(--line)}
.wkg-loose .chip{border:1px dashed var(--line2);border-radius:var(--r-s);padding:0 7px;color:var(--muted);font-size:var(--fs-s)}
.wkg-loose input{flex:1;min-width:0;background:transparent;border:0;color:var(--ink);font:inherit;outline:none}
.wkg-tag{font-size:var(--fs-s);padding:0 6px;border-radius:var(--r-xs);border:1px solid var(--line2);color:var(--ink2);white-space:nowrap}
.wkg-tag.run{border-color:var(--group-building);color:var(--group-building)}
@media (max-width:720px){
 .spl-l .go{margin-left:0}
 .wkg-il{grid-template-columns:minmax(0,1fr) auto auto}
 .wkg-il.no-act{grid-template-columns:minmax(0,1fr) auto}
 .wkg-il a.nm{display:inline-block;padding-block:4px}
 .wkg-loose input{min-height:28px}
}
`;
