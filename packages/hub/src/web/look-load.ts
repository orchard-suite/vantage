/**
 * The Health room's look (VAN-3107, VAN-5048): its part tiles (`hl-`) and
 * rows, the hour bars stacked by area, the key, Needs a look ranked, the folds, the split of a work's time by part, and the
 * small day bars. Areas and parts take the path colors from the tokens.
 */
export const LOAD_CSS = `
.ld-bars{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:1px;align-items:end;height:170px;border-bottom:1px solid var(--line);padding-top:12px}
.ld-bars>div{display:flex;flex-direction:column-reverse;height:100%;min-width:0}
.ld-bars>div:hover{background:var(--hover)}
.ld-bars i{display:block;min-height:1px}
.ld-ends{display:flex;justify-content:space-between;color:var(--muted);font-size:var(--fs-xs);margin-top:4px}
.ld-key{display:flex;flex-wrap:wrap;gap:6px 18px;margin:10px 0 0;font-size:var(--fs-s);color:var(--ink2)}
.ld-key span{display:inline-flex;align-items:center;gap:6px}
.ld-key i{width:10px;height:10px;border-radius:var(--r-2xs);display:inline-block}
.ld-key small{color:var(--muted)}
.ld-a-people{background:var(--path-blue)}
.ld-a-agents{background:var(--path-violet)}
.ld-a-in{background:var(--path-teal)}
.ld-a-jobs{background:var(--path-amber)}
.ld-p-db{background:var(--path-blue)}
.ld-p-files{background:var(--path-pink)}
.ld-p-render{background:var(--path-violet)}
.ld-p-search{background:var(--path-teal)}
.ld-p-outbound{background:var(--path-amber)}
.ld-p-own{background:var(--path-slate)}
.ld-sigs{display:flex;flex-direction:column;gap:10px;padding:4px 16px 16px}
.ld-sig{border:1px solid var(--line);border-radius:var(--r-m);padding:12px 14px;background:var(--panel)}
.ld-sig.warn{border-color:var(--warn-line);background:var(--warn-bg)}
.ld-sig.bad{border-color:var(--bad-line);background:var(--bad-bg)}
.ld-sig header{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 10px}
.ld-sig header .sp{flex:1}
.ld-lvl{font-size:var(--fs-xs);font-weight:var(--w-strong);color:var(--muted);text-transform:uppercase;letter-spacing:.04em}
.ld-sig.warn .ld-lvl{color:var(--warn-ink)}
.ld-sig.bad .ld-lvl{color:var(--bad-ink)}
.ld-sub{color:var(--muted);font-size:var(--fs-s)}
.ld-val{font-variant-numeric:tabular-nums;font-weight:var(--w-strong)}
.ld-val small{color:var(--muted);font-weight:400}
.ld-sig dl{display:grid;grid-template-columns:130px minmax(0,1fr);gap:6px 14px;margin:10px 0 0;font-size:var(--fs-s);line-height:1.5}
.ld-sig dt{color:var(--muted)}
.ld-sig dd{margin:0}
.ld-sig ul{margin:0;padding-left:18px}
.ld-rank{display:inline-grid;place-items:center;min-width:22px;height:22px;border-radius:50%;background:var(--sunken);font:var(--w-strong) var(--fs-xs)/1 var(--font);color:var(--ink2);font-variant-numeric:tabular-nums}
.ld-sig.warn .ld-rank{background:var(--warn-line);color:var(--warn-ink)}
.ld-sig.bad .ld-rank{background:var(--bad-line);color:var(--bad-ink)}
.ld-more{display:flex;flex-direction:column;gap:10px}
.ld-more>summary{cursor:pointer;padding:6px 0;color:var(--ink2);font-size:var(--fs-s)}
.ld-more[open]>summary{margin-bottom:2px}
.hl-tiles{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:4px 0 6px}
.hl-tile{display:grid;grid-template-columns:auto minmax(0,1fr);gap:2px 8px;align-items:center;padding:12px 14px;border-radius:var(--r-l);background:var(--panel);box-shadow:var(--shadow);color:var(--ink);text-decoration:none}
.hl-tile:hover{background:var(--raise)}
.hl-tile.warn{box-shadow:inset 3px 0 0 var(--warn-ink),var(--shadow)}
.hl-tile.bad{box-shadow:inset 3px 0 0 var(--bad-ink),var(--shadow)}
.hl-tile small{grid-column:1/-1;font-size:var(--fs-s);color:var(--muted);line-height:1.4}
.hl-dot{width:8px;height:8px;border-radius:50%;background:var(--ok-ink)}
.hl-tile.warn .hl-dot{background:var(--warn-ink)}
.hl-tile.bad .hl-dot{background:var(--bad-ink)}
.hl-rows{list-style:none;margin:0;padding:0 16px 8px}
.hl-rows li{display:grid;grid-template-columns:minmax(120px,200px) minmax(0,1fr) auto;gap:4px 16px;align-items:baseline;padding:10px 0;border-top:1px solid var(--line);font-size:var(--fs-s);overflow-wrap:anywhere}
.hl-rows li.warn>b{color:var(--warn-ink)}
.hl-rows li.bad>b{color:var(--bad-ink)}
.hl-num{color:var(--muted);font-variant-numeric:tabular-nums;text-align:right}
.hl-said{font-family:var(--mono);font-size:var(--fs-xs);color:var(--ink2)}
.hl-pad{padding:0 16px 14px}
.ld-fold>summary{cursor:pointer;list-style:none}
.ld-fold>summary::-webkit-details-marker{display:none}
.ld-fold>summary h2::before{content:"";display:inline-block;width:0;height:0;border-left:5px solid var(--muted);border-top:4px solid transparent;border-bottom:4px solid transparent;margin-right:8px;vertical-align:middle}
.ld-fold[open]>summary h2::before{transform:rotate(90deg)}
.ld-in{padding:4px 16px 16px;display:flex;flex-direction:column;gap:10px;min-width:0}
.ld-scroll{overflow-x:auto}
.ld-tbl .st-tr{font-size:var(--fs-s);font-variant-numeric:tabular-nums;padding:8px 12px}
.ld-tbl .st-who small{color:var(--muted)}
.ld-mono{font-family:var(--mono);font-weight:500;font-size:var(--fs-s);overflow-wrap:anywhere}
.ld-none{padding:4px 0}
.ld-h3{margin:8px 0 0;font-size:var(--fs-s);font-weight:var(--w-strong);color:var(--ink2)}
.ld-split{display:flex;width:100%;height:10px;border-radius:var(--r-2xs);overflow:hidden;background:var(--sunken)}
.ld-split i{display:block;height:100%}
.ld-mem{display:grid;grid-template-columns:140px minmax(0,1fr) 180px;gap:12px;align-items:end;font-size:var(--fs-s)}
.ld-mem small{color:var(--muted)}
.ld-spark{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:2px;align-items:end;height:40px;border-bottom:1px solid var(--line)}
.ld-spark i{display:block;background:var(--accent);min-height:1px;border-radius:var(--r-2xs) var(--r-2xs) 0 0}
.ld-bk h3{margin:6px 0 8px;font-size:var(--fs-m);font-weight:var(--w-strong);display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline}
.ld-bk h3 small{color:var(--muted);font-weight:400;font-size:var(--fs-s)}
.ld-bk .field{width:100%}
.ld-new{background:var(--sunken)}
@media (max-width:900px){.hl-tiles{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:720px){.ld-sig dl{grid-template-columns:1fr}.ld-mem{grid-template-columns:1fr}.hl-rows li{grid-template-columns:1fr}.hl-num{text-align:left}}
`;
