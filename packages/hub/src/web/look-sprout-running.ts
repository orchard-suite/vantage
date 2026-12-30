/**
 * The look of the Running now page (VANW-7614): each node a case of one
 * height with its boxes stacked at their own size, a pale slab for what a
 * box keeps and a stronger one for what it uses, a dashed line around what
 * nobody is in yet. Chats wear the leaf, builders the accent, jobs pink.
 */
export const SPROUT_RUNNING_CSS = `
.scn :is(.chat,.builder,.job){--k:var(--leaf)}
.scn .builder{--k:var(--accent)}
.scn .job{--k:var(--path-pink)}
.scn .system{--k:var(--muted)}
.scn-legend i:is(.chat,.builder,.job),.scn-meter i:is(.chat,.builder,.job),.rn-dot{background:var(--k)}
.scn-meter i.plain{background:var(--ink2)}
.scn-legend i.solid{background:var(--muted)}
.scn-legend i.pale{background:color-mix(in srgb,var(--muted) 26%,var(--panel))}
.scn-legend i.dash{border:1px dashed var(--muted);background:none}
.scn-legend i.line{height:2px;border-radius:0;background:var(--ink);vertical-align:3px}
.rn-racks,.rn-owns{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px;padding:6px 14px 12px}
.rn-rack{display:flex;flex-direction:column;min-width:0}
:is(.rn-rack,.rn-own)>header{display:flex;gap:8px;align-items:center;justify-content:space-between;min-height:24px;margin-bottom:6px}
:is(.rn-rack,.rn-own) h3{margin:0;overflow:hidden;font:var(--w-strong) var(--fs-m)/1.3 var(--font);text-overflow:ellipsis;white-space:nowrap}
:is(.rn-rack,.rn-own) .ys-pill{flex:none;white-space:nowrap}
.rn-rack>p{margin:8px 0 0;color:var(--ink2);font-size:var(--fs-s);line-height:1.45}
.rn-rack>p>b{color:var(--ink);font-weight:var(--w-strong)}
.rn-rack>p.rn-lead{height:40px;margin:0;line-height:20px}
.rn-gauge{display:grid;grid-template-columns:52px minmax(0,1fr) auto;gap:8px;align-items:center;color:var(--ink2);font-size:var(--fs-s);line-height:20px;font-variant-numeric:tabular-nums}
.rn-heads,.rn-axis{display:flex;justify-content:space-between;color:var(--muted);font-size:var(--fs-xs)}
.rn-heads{margin-top:8px}
.rn-case{position:relative;height:420px;margin-top:4px;overflow:hidden;border:1.5px solid var(--line2);border-radius:var(--r-s);background:var(--sunken)}
.rn-rack.ghost .rn-case{border-style:dashed;background:none}
:is(.rn-case,.rn-day)>svg{position:absolute;inset:0;display:block;width:100%;height:100%}
.rn-case .keep{fill:color-mix(in srgb,var(--k) 20%,var(--panel));stroke:var(--sunken);stroke-width:2;vector-effect:non-scaling-stroke}
.rn-case .use{fill:color-mix(in srgb,var(--k) 34%,transparent);pointer-events:none}
.rn-case .warm .keep{fill:color-mix(in srgb,var(--k) 5%,var(--panel));stroke:var(--k);stroke-width:1.25;stroke-dasharray:4 3}
.rn-case .lent{fill:color-mix(in srgb,var(--k) 14%,var(--panel))}
.rn-lb.lent{border-bottom:1.5px dashed var(--ink)}
.rn-lb.lent{background:repeating-linear-gradient(135deg,color-mix(in srgb,var(--k,var(--muted)) 45%,transparent) 0 2px,transparent 2px 7px)}
.scn-legend i.lent{background:repeating-linear-gradient(135deg,var(--muted) 0 1.5px,color-mix(in srgb,var(--muted) 14%,var(--panel)) 1.5px 3.5px)}
.rn-lb.lent :is(b,em){padding:0 4px;border-radius:var(--r-s);background:var(--panel)}
.rn-case .hot .keep{stroke:var(--ink)}
.rn-case .over{stroke:var(--ink2);stroke-width:1;stroke-dasharray:3 3;vector-effect:non-scaling-stroke;pointer-events:none}
.rn-lb{position:absolute;left:0;display:flex;gap:6px;align-items:center;justify-content:space-between;width:64%;padding:0 7px;overflow:hidden;color:var(--ink);font-size:var(--fs-xs);line-height:1.2;white-space:nowrap;pointer-events:none}
.rn-lb b{overflow:hidden;font-weight:var(--w-strong);text-overflow:ellipsis}
.rn-lb em{color:var(--ink2);font-style:normal;font-variant-numeric:tabular-nums}
.rn-lb.tall{flex-direction:column;gap:2px;align-items:flex-start;justify-content:center}
.rn-lb.tall>:is(b,em){max-width:100%}
.rn-lb.over{justify-content:flex-end;padding-bottom:9px}
.rn-lb.cpu{left:74%;justify-content:center;width:26%;padding:0 5px}
.rn-lb.cpu.tall{align-items:center}
.rn-lb.free{justify-content:center}
.rn-lb.free :is(b,em){color:var(--muted);font-weight:400}
.rn-none{position:absolute;inset:0;display:grid;place-items:center;color:var(--muted);font-size:var(--fs-s)}
.scn-h+.scn-scroll>.rn-boxes{margin-top:8px;border-top:1px solid var(--line)}
.rn-boxes th{padding-top:8px}
.rn-boxes td small{padding-left:15px}
.rn-boxes td:nth-child(2){white-space:nowrap}
.rn-boxes td:nth-child(4){width:150px}
.rn-boxes td:nth-child(4) small{padding:4px 0 0}
.rn-boxes tr.hot{background:var(--sunken)}
.rn-dot{display:inline-block;width:8px;height:8px;margin-right:7px;border-radius:50%}
.rn-use{display:grid;gap:4px}
.rn-use .scn-meter{margin-top:6px}
.rn-use>span:last-child{color:var(--ink2);font-size:var(--fs-s);font-variant-numeric:tabular-nums}
.rn-day{position:relative;height:170px;margin:26px 14px 0;border-bottom:1px solid var(--line2)}
.rn-day polygon{fill:color-mix(in srgb,var(--k) 55%,var(--panel));stroke:var(--panel);stroke-width:1.5;vector-effect:non-scaling-stroke}
.rn-day .spare{fill:color-mix(in srgb,var(--muted) 26%,var(--panel))}
.rn-day .room{fill:none;stroke:var(--ink);stroke-width:2;vector-effect:non-scaling-stroke}
.rn-day .most{stroke:var(--muted);stroke-width:1;stroke-dasharray:4 4;vector-effect:non-scaling-stroke}
.rn-day .hit{fill:transparent}
.rn-day .hit:hover{fill:color-mix(in srgb,var(--ink) 8%,transparent)}
.rn-most,.rn-mark{position:absolute;padding-bottom:3px;color:var(--ink2);font-size:var(--fs-xs);white-space:nowrap;transform:translateY(-100%)}
.rn-most{left:0;color:var(--muted)}
.rn-mark{padding-left:4px}
.rn-mark.end{padding:0 4px 3px 0}
.rn-axis{margin:4px 14px 0}
.rn-owns{gap:20px;padding-bottom:14px}
.rn-own{min-width:0}
.rn-own small{display:block;margin:2px 0 6px;color:var(--muted);font-size:var(--fs-s)}
.rn-own p{margin:6px 0;color:var(--ink2);font-size:var(--fs-s)}
@container main (max-width:560px){
.rn-tight{display:none}
.rn-racks{grid-template-columns:none;grid-auto-flow:column;grid-auto-columns:236px;overflow-x:auto;scroll-snap-type:x proximity;scroll-padding-left:14px}
.rn-rack{scroll-snap-align:start}
.rn-boxes thead{display:none}
.rn-boxes tbody tr{display:grid;grid-template-columns:minmax(0,1fr) auto;padding:9px 0;border-top:1px solid var(--line)}
.rn-boxes tbody tr:first-child{border-top:0}
.scn-scroll .rn-boxes td{width:auto;padding:1px 14px;border:0}
.rn-boxes td:nth-child(1){grid-row:1/3;grid-column:1}
.rn-boxes td:nth-child(2){grid-row:1;grid-column:2;text-align:right}
.rn-boxes td:nth-child(3){grid-row:2;grid-column:2}
.scn-scroll .rn-boxes td:nth-child(4){grid-row:3;grid-column:1/-1;padding-left:29px}
.scn-scroll .rn-boxes td:nth-child(5){grid-row:4;grid-column:1;padding-left:29px;text-align:left}
.rn-boxes td:nth-child(6){grid-row:4;grid-column:2}
.rn-boxes td:is(:nth-child(3),:nth-child(n+5)){color:var(--muted);font-size:var(--fs-s)}
.rn-boxes td:nth-child(5)::before{content:"Highest so far "}
.rn-boxes td:nth-child(6)::before{content:"CPU "}
}
`;
