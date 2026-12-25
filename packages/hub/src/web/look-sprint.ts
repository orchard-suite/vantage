/**
 * A sprint's zoom of Orchestrate (the app's sprint-*.tsx): its header
 * (`sz-sh`) with its forecast, the groups' bar, its goal and its acts, the
 * sheet that asks before a Stop or a Swap, and a closed sprint's review:
 * its five numbers, where its time went, and its work by how it ended.
 * The five groups' own parts are look-work-groups.ts.
 */
export const SPRINT_CSS = `
.sz{display:flex;flex-direction:column;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);overflow:hidden;container-type:inline-size}
.sz-sh{padding:12px;display:grid;gap:7px;background:var(--raise)}
.sz-sh .t{display:flex;align-items:baseline;gap:6px 12px;flex-wrap:wrap}
.sz-sh .t b{font-size:var(--fs-xl);color:var(--ink);font-weight:var(--w-strong)}
.sz-sh .t .meta{color:var(--muted);font-size:var(--fs-m)}
.sz-sh .fc{color:var(--ink2);font-size:var(--fs-m)}
.sz-sh .goal{color:var(--ink2);font-size:var(--fs-m)}
.sz-sh .acts{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.sz-nums{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px}
.sz-nums b{display:block;font:400 30px/1 var(--display);color:var(--ink)}
.sz-nums span{font-size:12.5px;color:var(--muted)}
.sz-warn{display:flex;align-items:center;gap:8px 10px;flex-wrap:wrap;padding:7px 10px;border:1px solid var(--warn-line);background:var(--warn-bg);color:var(--warn-ink);border-radius:var(--r-m);font-size:var(--fs-m)}
.sz-warn b{font-weight:var(--w-strong)}
.sz-warn>span:first-child{flex:1 1 360px;min-width:0}.sz-warn .sp{display:none}.sz-warn>.btn,.sz-warn>.sp+.sz-x{margin-left:auto}.sz-warn .btn,.sz-x{flex:none}
.sz-x{background:none;border:0;color:inherit;cursor:pointer;padding:2px 4px;font:inherit}
.sz-right{font-weight:400;color:var(--faint);font-size:var(--fs-s)}
.sz-ask{padding:12px;border-top:1px solid var(--line)}
.sz-blk{padding:10px 12px;border-top:1px solid var(--line);display:grid;gap:8px}
.sz-blk h4{margin:0;font-size:12.5px;color:var(--muted);font-weight:var(--w-strong)}
.sz-time{display:flex;height:10px;border-radius:var(--r-xs);overflow:hidden;gap:2px}
.sz-time span{display:block}
.sz-lg{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:12.5px;color:var(--muted)}
.sz-lg>span{display:inline-flex;align-items:center;gap:5px}
.sz-oc{font-size:var(--fs-s);margin-right:6px}
.sz-adds{display:grid;gap:0}
.sz-adds .a{display:grid;gap:3px;padding:10px 0;border-top:1px solid var(--line)}
.sz-adds .a:first-of-type{border-top:0}
.sz-adds .a b{font-weight:var(--w-medium);color:var(--ink)}
.sz-adds .a .k2{font:12px var(--mono);color:var(--faint)}
.sz-adds .a .btn{justify-self:start}
.sz-adds p{margin:0 0 6px;color:var(--muted);font-size:12.5px}
@container (max-width:560px){
 .sz-nums{grid-template-columns:repeat(3,minmax(0,1fr))}
 .sz-nums b{font-size:26px}
}
`;
