/** An order's own page (order-case.tsx): its sentence, its graph, its tiles, the flow of its items, and how to change its course. Each lane keeps one color everywhere it shows. */
export const ORDER_CASE_CSS = `
.order-case{max-width:1120px;gap:18px;--oc-done:var(--path-emerald);--oc-met:var(--path-emerald);--oc-yours:var(--accent);--oc-working:var(--path-violet);--oc-proof:var(--path-blue);--oc-others:var(--path-amber);--oc-left:var(--line2)}
.oc-head{display:flex;flex-direction:column;gap:8px;min-width:0}
.oc-who{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;margin:0;color:var(--muted);font-size:var(--fs-s)}
.oc-pin{margin-left:auto}
.oc-say{display:flex;align-items:flex-start;gap:14px;margin:2px 0 0}
.oc-say-i{flex:none;display:grid;place-items:center;width:44px;height:44px;border-radius:var(--r-l);background:color-mix(in srgb,var(--tone) 14%,var(--raise));color:var(--tone)}
.oc-say{--tone:var(--oc-proof)}
.oc-say[data-tone=done]{--tone:var(--oc-done)}.oc-say[data-tone=ok]{--tone:var(--oc-working)}.oc-say[data-tone=yours]{--tone:var(--accent)}.oc-say[data-tone=warn]{--tone:var(--warn-ink)}
.oc-say h2{margin:0;font:var(--w-medium) var(--fs-xl)/1.35 var(--font);color:var(--ink);text-wrap:balance}
.oc-say p{margin:2px 0 0;color:var(--muted);font-size:var(--fs-m);text-wrap:pretty}
.oc-card{border-radius:var(--r-2xl);background:var(--raise);box-shadow:var(--shadow)}
.oc-chart{padding:18px 22px 12px}
.oc-meta{display:flex;flex-wrap:wrap;gap:8px 34px;margin:0 0 4px}
.oc-meta dt{font-size:var(--fs-s);color:var(--muted)}
.oc-meta dd{margin:2px 0 0;font:var(--w-medium) var(--fs-l) var(--font);color:var(--ink)}
.oc-none{margin:14px 0 8px;padding:28px 0;border-top:1px dashed var(--line2);color:var(--muted);text-align:center}
.oc-graph{min-width:0}
.oc-graph svg{display:block;width:100%;height:auto}
.oc-fill-top{stop-color:var(--accent);stop-opacity:.26}.oc-fill-end{stop-color:var(--accent);stop-opacity:0}
.oc-rules line{stroke:var(--line)}
.oc-line{fill:none;stroke:var(--accent);stroke-width:2.5;stroke-linecap:round;stroke-linejoin:round}
.oc-next{stroke:var(--oc-proof);stroke-width:2;stroke-dasharray:5 6}
.oc-quiet rect{fill:color-mix(in srgb,var(--oc-proof) 14%,var(--raise))}
.oc-quiet text{fill:var(--oc-proof);font:var(--fs-s) var(--font)}
.oc-mark circle{fill:var(--raise);stroke:var(--oc-done);stroke-width:2.5}
.oc-mark text{fill:var(--ink);font:var(--fs-s) var(--font)}
.oc-now line{stroke:var(--faint);stroke-width:1.5}
.oc-now rect{fill:var(--sunken)}
.oc-now text{fill:var(--ink2);font:var(--fs-s) var(--font)}
.oc-axis text{fill:var(--faint);font:var(--fs-s) var(--font)}
.oc-tiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}
.oc-tile{padding:18px 20px}
.oc-lab{margin:0;font-size:var(--fs-s);color:var(--muted)}
.oc-num{margin:4px 0 12px;font:400 var(--fs-3xl)/1.1 var(--display);color:var(--ink)}
.oc-bar{display:flex;height:8px;border-radius:var(--r-pill);background:var(--sunken);overflow:hidden}
.oc-bar i{display:block;height:100%;background:var(--lane)}
.oc-legend{display:flex;flex-wrap:wrap;gap:4px 14px;margin:10px 0 0;padding:0;list-style:none;font-size:var(--fs-s);color:var(--muted)}
.oc-legend li:before{content:"";display:inline-block;width:7px;height:7px;margin-right:6px;border-radius:50%;background:var(--lane)}
[data-lane=done]{--lane:var(--oc-done)}[data-lane=met]{--lane:var(--oc-met)}[data-lane=yours]{--lane:var(--oc-yours)}[data-lane=working]{--lane:var(--oc-working)}[data-lane=proof]{--lane:var(--oc-proof)}[data-lane=others]{--lane:var(--oc-others)}[data-lane=left]{--lane:var(--oc-left)}
.oc-h{margin:12px 0 -4px;font:var(--w-medium) var(--fs-s) var(--font);color:var(--muted)}
.oc-flow{display:flex;flex-wrap:wrap;align-items:center;gap:18px 26px;padding:26px 22px}
.oc-end{flex:none;padding:9px 16px;border-radius:var(--r-pill);background:var(--sunken);color:var(--muted);font-size:var(--fs-s)}
.oc-goal{position:relative;flex:1 1 260px;min-width:0;display:flex;flex-direction:column;gap:6px;padding:16px 16px 14px;border-radius:var(--r-xl);background:color-mix(in srgb,var(--lane) 12%,var(--raise));color:var(--ink);text-decoration:none}
.oc-goal:hover{background:color-mix(in srgb,var(--lane) 18%,var(--raise))}
.oc-goal:before,.oc-end:last-child:before{content:"";position:absolute;left:-26px;top:50%;width:26px;border-top:2px solid var(--line2)}
.oc-end:last-child{position:relative}
.oc-n:empty{display:none}
.oc-n{position:absolute;top:-10px;left:14px;padding:4px 7px;border-radius:var(--r-pill);background:var(--lane);color:var(--on-accent);font:var(--w-strong) var(--fs-xs)/1 var(--font)}
.oc-gt{font-weight:var(--w-medium);line-height:1.35;overflow-wrap:anywhere}
.oc-gl{font-size:var(--fs-s);color:color-mix(in srgb,var(--lane) 50%,var(--ink))}
.oc-gk{font-size:var(--fs-xs);color:var(--muted)}
.oc-steer{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px 16px;padding:16px 20px}
.oc-steer-q{margin:0;color:var(--muted)}
.oc-steer-acts{display:flex;flex-wrap:wrap;gap:8px}
.oc-act{display:flex;flex-direction:column;align-items:flex-start;gap:1px;padding:9px 14px;border:0;border-radius:var(--r-l);background:var(--sunken);color:var(--ink);font:inherit;text-align:left;cursor:pointer}
.oc-act:hover{background:var(--hover)}
.oc-act b{font-weight:var(--w-medium)}
.oc-act small{font-size:var(--fs-s);color:var(--muted)}
.oc-ask{display:flex;flex-direction:column;gap:8px;width:100%}
.oc-ask-h{margin:0;font:var(--w-medium) var(--fs-l) var(--font)}
.oc-ask-l{margin:0;color:var(--muted)}
.oc-ask-acts{display:flex;flex-wrap:wrap;gap:8px}
.oc-log>summary{cursor:pointer;color:var(--muted);font-size:var(--fs-s)}
.oc-log[open]>summary{margin-bottom:12px}
@media (max-width:820px){.oc-tiles{grid-template-columns:minmax(0,1fr);gap:10px}.oc-tile{padding:14px 18px}.oc-num{margin:2px 0 10px;font-size:var(--fs-2xl)}.oc-flow{flex-direction:column;align-items:stretch}.oc-goal{flex:none}.oc-goal:before,.oc-end:last-child:before{display:none}.oc-end{align-self:flex-start}}
`;
