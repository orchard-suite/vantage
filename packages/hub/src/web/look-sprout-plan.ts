/** The look of Plan servers (VAN-5105): the reader's numbers in a row, the answer in large words, a small case for each server, and the cost as lines with their words beside them at one size. */
export const SPROUT_PLAN_CSS = `
.pl{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;padding:14px 0 6px}
.pl>:is(.pl-asks,div[aria-live],.pl-cases,.pl-chart,h3){margin-inline:14px}
.pl>.scn-note{margin-inline:14px}
.pl>.scn-note a{color:inherit;font-weight:var(--w-medium)}
.pl>h3{margin-block:12px 0;font:var(--w-strong) var(--fs-m)/1.45 var(--font)}
.pl-asks{display:flex;flex-wrap:wrap;gap:12px 18px;align-items:end}
.pl-asks .scn-num>.field{width:84px}
.pl-asks select.field{width:auto;max-width:100%}
.pl-buy{margin:8px 0 2px;font-size:var(--fs-2xl);font-weight:var(--w-strong);line-height:1.3;text-wrap:balance}
.pl-why{margin:0;color:var(--muted);font-size:var(--fs-m);line-height:1.5}
.pl-cases{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.pl-case{display:grid;gap:3px;padding:5px;border:1px solid var(--line2);border-radius:var(--r-s)}
.pl-case i{width:11px;height:11px;border:1px solid var(--line2);border-radius:var(--r-2xs)}
.pl-case i.on{border-color:var(--accent);background:var(--accent)}
.pl-case i.warm{border:1px dashed var(--accent)}
.scn .pl .scn-legend{padding-block:0 4px}
.pl-1{--k:var(--path-blue)}.pl-2{--k:var(--path-emerald)}.pl-3{--k:var(--path-amber)}.pl-4{--k:var(--path-violet)}.pl-5{--k:var(--path-teal)}
.pl .scn-legend i.line{width:14px;height:3px;background:var(--k)}
.pl-chart{display:grid;grid-template-columns:64px minmax(0,1fr);color:var(--muted);font-size:var(--fs-s);font-variant-numeric:tabular-nums}
.pl-up,.pl-along{position:relative}
.pl-up>span{position:absolute;right:8px;transform:translateY(-50%)}
.pl-plot{position:relative;height:220px;margin-right:12px}
.pl-plot>svg{display:block;width:100%;height:100%;overflow:visible}
.pl-plot :is(line,polyline){fill:none;vector-effect:non-scaling-stroke}
.pl-plot .grid{stroke:var(--line)}
.pl-plot .here{stroke:var(--muted);stroke-dasharray:3 3}
.pl-plot polyline{stroke:var(--k);stroke-width:2;stroke-linejoin:round}
.pl-hit{position:absolute;top:0;bottom:0}
.pl-hit:hover::before{content:"";position:absolute;top:0;bottom:0;left:var(--at);width:1px;background:var(--ink)}
.pl-along{grid-column:2;height:20px;margin:4px 12px 0 0}
.pl-along>span{position:absolute;transform:translateX(-50%)}
.pl-chart>p{grid-column:2;margin:0;text-align:center}
.pl .scn-scroll th{vertical-align:bottom;white-space:normal}
.pl-pick td{font-weight:var(--w-medium)}
.scn-tip{white-space:pre-line}
@container main (max-width:760px){.pl-asks{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.pl-asks>:is(:nth-child(3)){grid-column:1/-1}.pl-asks select.field{width:100%}.pl-chart{grid-template-columns:54px minmax(0,1fr)}}
`;
