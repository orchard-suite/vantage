/**
 * Orchestrate's map (the app's orchestrate-map.tsx and orchestrate-card.tsx,
 * VAN-3180): a box for each program with its name, a tile for each epic in
 * the color its lens gives it, and the card a press opens beside its tile,
 * which is a sheet at the foot of a phone. A tile's color is a token mixed
 * toward the page, so its words read on it in both themes.
 */
const tone = (name: string, group: string, part: number): string => `.oz :is(.otl,.kchip).${name}{background:color-mix(in srgb,var(--group-${group}) ${part}%,var(--sunken))}`;

export const ORCHESTRATE_MAP_CSS = `
.oz .tm{position:relative;margin:0 18px 18px}
.oz .pg{position:absolute;border-radius:var(--r-m);background:var(--sunken);border:1px solid var(--line);overflow:hidden}
.oz .pname{position:absolute;inset:0 0 auto 0;display:flex;height:24px;background:none;border:0;text-align:left;padding:0 8px;font:var(--w-strong) var(--fs-s)/24px var(--font);color:var(--ink);cursor:pointer;white-space:nowrap}
.oz .pname span{overflow:hidden;text-overflow:ellipsis}
.oz .pname:hover{background:var(--hover)}
.oz .pname i{font-style:normal;color:var(--muted);font-weight:400;margin-left:6px}
.oz .otl{position:absolute;border-radius:var(--r-xs);user-select:none;-webkit-touch-callout:none;touch-action:manipulation;border:1px solid var(--bg);background:color-mix(in srgb,var(--tile) 70%,var(--sunken));padding:6px 8px;overflow:hidden;cursor:pointer;font-size:var(--fs-s);line-height:1.3}
.oz .otl:hover{outline:1px solid var(--faint);outline-offset:-1px}
.oz .otl:is(.on,:focus-visible){outline:2px solid var(--accent);outline-offset:-2px;z-index:3}
.oz .otl[data-dim]{opacity:.4}
.oz .otl .n{overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;overflow:hidden;color:var(--ink);text-align:left}
.oz .otl small{display:block;font-size:var(--fs-xs);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:color-mix(in srgb,var(--muted) 70%,var(--ink));margin-top:2px}
.oz .otl .holds{color:var(--accent-ink)}
.oz .mkey{display:flex;flex-wrap:wrap;gap:4px 12px;margin:0;padding:9px 18px;list-style:none;background:var(--raise);border-top:1px solid var(--line2);font-size:var(--fs-s);line-height:16px;color:var(--ink2);white-space:nowrap}
.oz .mkey li{display:inline-flex;align-items:center;gap:5px}
.oz .wkb:has(>.tray) .mkey{display:none}
.oz .kchip{width:14px;height:14px;padding:0;border-radius:var(--r-xs);border:1px solid var(--line2);background:color-mix(in srgb,var(--tile) 70%,var(--sunken))}
.oz .bandh{position:absolute;display:flex;gap:7px;align-items:baseline;margin:0;padding:4px 2px 8px;font:var(--w-strong) var(--fs-m)/18px var(--font);white-space:nowrap;overflow:hidden}
.oz .bandh span{color:var(--muted);font-weight:400;font-size:var(--fs-s);overflow:hidden;text-overflow:ellipsis}
.oz .otl .bar{position:absolute;left:0;right:0;bottom:0;margin:0;border-radius:0;background:transparent;height:3px}
.oz .otl .ck{position:absolute;right:6px;top:4px;opacity:0;background:var(--raise)}
.oz .otl .ck.on{background:var(--accent)}
.oz .otl:is(:hover,:focus-within) .ck,.oz .otl .ck.on{opacity:1}
.oz .wlines{position:absolute;inset:0;z-index:4;width:100%;height:100%;overflow:visible;pointer-events:none}
.oz .wlines .on{--l:var(--group-waiting)}
.oz .wlines .by{--l:var(--accent)}
.oz .wlines .line{fill:none;stroke:var(--l);stroke-width:2.2}
.oz .wlines :is(circle,marker path){fill:var(--l)}
${tone('build', 'building', 17)}
${tone('calm', 'building', 11)}
${tone('rest', 'ready', 17)}
${tone('watch', 'ready', 17)}
${tone('bad', 'waiting', 22)}
.oz :is(.otl,.kchip).first{box-shadow:inset 0 0 0 2px var(--accent)}
.oz .kchip.first{border:0}
.oz :is(.otl,.kchip).first.full{background:var(--accent)}
.oz .otl.full :is(.n,small){color:var(--on-accent)}
.oz .crumb{display:inline-flex;gap:7px;align-items:center;color:var(--muted);margin-right:6px}
.oz .crumb button{background:none;border:0;color:var(--accent-ink);font:inherit;cursor:pointer;padding:4px 0}
.oz .crumb b{color:var(--ink);font-weight:var(--w-medium)}
.oz .card{position:absolute;z-index:8;width:344px;max-height:100%;overflow:auto;background:var(--raise);border:1px solid var(--line2);border-radius:var(--r-l);box-shadow:var(--shadow3);padding:14px;display:grid;gap:10px;cursor:default}
.oz .card h4{margin:0;font-weight:var(--w-strong);font-size:var(--fs-l);line-height:1.35;padding-right:34px;overflow-wrap:anywhere}
.oz .card .x{position:absolute;right:8px;top:8px;width:28px;height:28px;display:grid;place-items:center;border:0;background:none;color:var(--muted);cursor:pointer;border-radius:var(--r-s)}
.oz .card .x:hover{background:var(--hover);color:var(--ink)}
.oz .card dl{margin:0;display:grid;gap:4px;color:var(--ink2)}
.oz .card dl>div{display:flex;justify-content:space-between;gap:12px}
.oz .card dt{color:var(--faint);font-size:var(--fs-s)}
.oz .card dd{margin:0}
.oz .card dd.v{color:var(--muted);font-variant-numeric:tabular-nums}
.oz .card .pl{color:var(--accent-ink)}
.oz .card .pl:hover{text-decoration:underline;text-underline-offset:3px}
.oz .acts{display:grid;gap:1px;border-top:1px solid var(--line);margin:0 -14px -14px;padding:6px}
.oz .acts>:is(button,a){display:grid;background:none;border:0;text-align:left;font:inherit;color:var(--ink);padding:8px;border-radius:var(--r-s);cursor:pointer}
.oz .acts>:is(button,a):hover{background:var(--hover)}
.oz .acts>button:disabled{opacity:.5;cursor:default}
.oz .acts b{font-weight:550}
.oz .acts small{color:var(--muted);font-size:var(--fs-s)}
.oz .acts .sub{margin:0 0 4px 8px;padding-left:4px;border-left:1px solid var(--line2);max-height:220px;overflow:auto}
.oz .tms{padding:0 18px 30px}
.oz .tms h3{font:var(--w-medium) var(--fs-s)/1 var(--font);color:var(--faint);margin:0 0 6px}
.oz .tms>div{display:grid;grid-template-columns:minmax(0,220px) 120px minmax(0,1fr);gap:12px;padding:6px 0;border-top:1px solid var(--line);color:var(--muted)}
.oz .tms b{color:var(--ink);font-weight:var(--w-medium)}
@container main (max-width:700px){
.oz .tm{margin:0 12px 24px}
.oz .mkey{position:absolute;left:0;right:0;bottom:0;z-index:9;padding:9px 14px}
.oz .card.sheet{left:10px!important;right:10px;bottom:10px;top:auto!important;width:auto;max-height:78%;z-index:12}
.oz .acts>:is(button,a){min-height:44px;align-content:center}
.oz .oseg{overflow-x:auto;max-width:100%}
.oz .oseg button{min-height:36px}
.oz .tms>div{grid-template-columns:minmax(0,1fr) auto auto}
}
@media (hover:none){.oz .otl .ck{display:none}.oz .otl .ck.on{display:inline-grid}}
`;
