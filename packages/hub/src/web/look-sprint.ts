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
.sz-blk{padding:10px 12px;border-top:1px solid var(--line);display:grid;gap:8px}
.sz-blk h4{margin:0;font-size:12.5px;color:var(--muted);font-weight:var(--w-strong)}
.sz-time{display:flex;height:10px;border-radius:var(--r-xs);overflow:hidden;gap:2px}
.sz-time span{display:block}
.sz-lg{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:12.5px;color:var(--muted)}
.sz-lg>span{display:inline-flex;align-items:center;gap:5px}
.sz-oc{font-size:var(--fs-s);margin-right:6px}
.sz-sheet{display:grid;gap:4px;padding:12px;border-top:1px solid var(--line)}
.sz-sheet h3{margin:0 0 4px;font-size:15px;color:var(--ink)}
.sz-sheet .sec{border-top:1px solid var(--line);padding:8px 0;display:grid;gap:4px;font-size:var(--fs-m)}
.sz-sheet .sec h4{margin:0;font-size:var(--fs-s);color:var(--muted);font-weight:var(--w-strong)}
.sz-sheet .sec .r{display:flex;gap:8px;align-items:baseline;color:var(--ink2);font-weight:400}
.sz-sheet .sec .r::before{content:"";width:6px;height:6px;border-radius:50%;background:var(--c,var(--line2));flex:none;transform:translateY(-1px)}
.sz-sheet .opt{display:grid;gap:4px}
.sz-sheet .opt label{display:flex;gap:8px;align-items:baseline;padding:6px 8px;border:1px solid var(--line2);border-radius:var(--r-m);font-size:var(--fs-m);color:var(--ink2);cursor:pointer}
.sz-sheet .opt label.on{border-color:var(--accent);background:var(--accent-soft);color:var(--ink)}
.sz-sheet .opt input{accent-color:var(--accent);margin:0;transform:translateY(1px)}
.sz-sheet .go{display:flex;gap:6px;flex-wrap:wrap;padding-top:8px;border-top:1px solid var(--line)}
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
